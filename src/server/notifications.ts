import { z } from "zod";
import { appOrigin, errorResponse, subjectPattern, type AccountEnv } from "./auth";
import type { Account, BootstrapResponse, NotificationSettings, OfficialAccount } from "../shared/api";
import { briefTimes, localDay, nextBrief } from "../shared/brief";
import { buildCard, handleBriefPostback, type BriefEnv } from "./brief-card";
import { createD1Store } from "./db/store";

export const briefCron = "*/5 * * * *";
type Recipient = {
  user_id: string;
  subject: string;
  friend: number;
  enabled: number;
  next_at: number | null;
  display_name: string;
  brief_time: string;
  zone: string;
};
const recipients =
  "SELECT a.*,s.display_time_zone AS zone FROM line_accounts a JOIN user_settings s ON s.user_id=a.user_id";
const ready = (env: AccountEnv) =>
  !!(appOrigin(env) && env.LINE_MESSAGING_ACCESS_TOKEN && env.LINE_MESSAGING_CHANNEL_SECRET);
const settingsSchema = z.strictObject({ enabled: z.boolean(), time: z.string().refine((v) => briefTimes.includes(v)) });

export async function notifications(req: Request, env: AccountEnv, user: Account) {
  const db = env.RESIN_DB;
  const read = () =>
    db
      .prepare(recipients + " WHERE a.user_id=?")
      .bind(user.id)
      .first<Recipient>();
  let row = await read();
  const configured = !!row && ready(env);
  const last = await db
    .prepare("SELECT day,status FROM brief_deliveries WHERE user_id=? ORDER BY updated_at DESC LIMIT 1")
    .bind(user.id)
    .first<{ day: string; status: string }>();
  if (req.method === "PUT") {
    const input = settingsSchema.safeParse(await req.json().catch(() => null));
    if (!input.success) return errorResponse(422, "Choose a time in 30-minute increments.");
    const { enabled, time } = input.data;
    if (!row || (enabled && (!configured || !row.friend)))
      return errorResponse(409, "Connect the LINE Official Account first.");
    const today = localDay(Date.now(), row.zone);
    const reserved = await db
      .prepare("SELECT 1 FROM brief_deliveries WHERE user_id=? AND day=?")
      .bind(user.id, today)
      .first();
    const next = enabled ? nextBrief(Date.now(), row.zone, time, reserved ? today : undefined) : null;
    await db
      .prepare(
        `UPDATE line_accounts SET enabled=?1,brief_time=?2,next_at=?3
      WHERE user_id=?4 AND (friend=1 OR ?1=0)
      AND EXISTS(SELECT 1 FROM user_settings WHERE user_id=?4 AND display_time_zone=?5)`,
      )
      .bind(Number(enabled), time, next, user.id, row.zone)
      .run();
    row = await read();
  }
  return Response.json({
    configured,
    friend: !!row?.friend,
    enabled: !!row?.enabled,
    time: row?.brief_time ?? "08:00",
    nextAt:
      configured && row?.enabled
        ? row.next_at! > 0
          ? row.next_at
          : nextBrief(-(row.next_at ?? -Date.now()), row.zone, row.brief_time, last?.day)
        : null,
    last,
  } satisfies NotificationSettings);
}

const eventSchema = z.object({
  type: z.enum(["follow", "unfollow"]),
  timestamp: z.number().int().positive(),
  source: z.object({ type: z.literal("user"), userId: z.string().regex(subjectPattern) }),
});

export async function webhook(req: Request, env: BriefEnv) {
  const secret = env.LINE_MESSAGING_CHANNEL_SECRET;
  const signature = req.headers.get("x-line-signature");
  if (!secret || !signature || !/^[a-zA-Z0-9+/]{43}=$/.test(signature)) return errorResponse(403, "Invalid signature.");
  const bytes = await req.arrayBuffer();
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  if (
    !(await crypto.subtle.verify(
      "HMAC",
      key,
      Uint8Array.from(atob(signature), (v) => v.charCodeAt(0)),
      bytes,
    ))
  )
    return errorResponse(403, "Invalid signature.");
  const input = z
    .object({ events: z.array(z.unknown()) })
    .safeParse(await new Response(bytes).json().catch(() => null));
  if (!input.success) return errorResponse(400, "Invalid events.");
  const updates = input.data.events.flatMap((raw) => {
    const event = eventSchema.safeParse(raw);
    if (!event.success) return [];
    const { source, timestamp, type } = event.data;
    // A Login subject and a Messaging API user ID match within the same provider.
    // Only signed events for this bot may update friendship. Following never opts in.
    return [env.RESIN_DB.prepare(`UPDATE line_accounts SET friend=?1, friend_at=?2,
      enabled=CASE WHEN ?1 THEN enabled ELSE 0 END, next_at=CASE WHEN ?1 THEN next_at ELSE NULL END
      WHERE subject=?3 AND friend_at<?2`).bind(Number(type === "follow"), timestamp, source.userId)];
  });
  if (updates.length) await env.RESIN_DB.batch(updates);
  if (ready(env)) await Promise.all(input.data.events.map((event) => handleBriefPostback(env, event)));
  return Response.json({ ok: true });
}

// Reserve the local date and advance the clock atomically. A failed invocation
// leaves a durable outbox row for the next cron tick.
async function schedule(db: D1Database, row: Recipient, now: number) {
  const day = localDay(now, row.zone);
  const slot = row.next_at! < 0 ? nextBrief(-row.next_at!, row.zone, row.brief_time) : row.next_at!;
  const due =
    slot <= now &&
    (localDay(slot, row.zone) === day || localDay(nextBrief(now, row.zone, row.brief_time), row.zone) !== day);
  const exists = await db
    .prepare("SELECT 1 FROM brief_deliveries WHERE user_id=? AND day=?")
    .bind(row.user_id, day)
    .first();
  const next = nextBrief(now, row.zone, row.brief_time, due || exists ? day : undefined);
  const guard = "WHERE user_id=? AND next_at=? AND enabled=1 AND friend=1";
  await db.batch([
    ...(due
      ? [
          db
            .prepare(
              `INSERT OR IGNORE INTO brief_deliveries(user_id,day,retry_key,status,updated_at,retry_at)
      SELECT user_id,?,?,'pending',?,? FROM line_accounts ` + guard,
            )
            .bind(day, crypto.randomUUID(), now, now, row.user_id, row.next_at),
        ]
      : []),
    db.prepare("UPDATE line_accounts SET next_at=? " + guard).bind(next, row.user_id, row.next_at),
  ]);
}

export function pushStatus(status: number) {
  if ((status >= 200 && status < 300) || status === 409) return "accepted";
  if (status === 429) return "limited";
  return status >= 500 ? "retry" : "failed";
}

function push(env: BriefEnv, body: string, retryKey: string) {
  return fetch("https://api.line.me/v2/bot/message/push", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + env.LINE_MESSAGING_ACCESS_TOKEN,
      "Content-Type": "application/json",
      "X-Line-Retry-Key": retryKey,
    },
    body,
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
  });
}

const actionSchema = z.strictObject({ action: z.enum(["connect", "test-connection", "send-test"]) });

function botGet(env: AccountEnv, path: string) {
  return fetch("https://api.line.me/v2/bot/" + path, {
    headers: { Authorization: "Bearer " + env.LINE_MESSAGING_ACCESS_TOKEN },
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
  });
}

async function officialAccount(env: AccountEnv) {
  try {
    const [bot, hook] = await Promise.all([botGet(env, "info"), botGet(env, "channel/webhook/endpoint")]);
    if (!bot.ok) return lineTestError(bot.status);
    if (!hook.ok && hook.status !== 404) return lineTestError(hook.status);
    const { displayName, basicId } = z.object({
      displayName: z.string().min(1), basicId: z.string().regex(/^@[a-zA-Z0-9._-]+$/),
    }).parse(await bot.json());
    const config = hook.ok ? z.object({ active: z.boolean(), endpoint: z.string() }).parse(await hook.json()) : null;
    const webhook = config?.endpoint !== appOrigin(env) + "/api/line/webhook" ? "wrong-url"
      : config.active ? "active" : "off";
    return Response.json({ displayName, basicId, webhook } satisfies OfficialAccount);
  } catch {
    return errorResponse(502, "Could not check the LINE Official Account. Try again later.");
  }
}

function lineTestError(status: number) {
  if (status === 401 || status === 403)
    return errorResponse(502, "LINE rejected the messaging credentials. Ask the administrator to check the channel token.");
  if (status === 429) return errorResponse(429, "LINE quota or rate limit reached. Try again later.");
  if (status >= 500) return errorResponse(502, "LINE is temporarily unavailable. Try again later.");
  return errorResponse(502, `LINE rejected the request (HTTP ${status}).`);
}

export async function notificationAction(req: Request, env: BriefEnv & Pick<Env, "LINE_TEST_LIMIT">, user: Account) {
  if (user.provider !== "LINE") return errorResponse(403, "Sign in with LINE to manage notifications.");
  if (!ready(env)) return errorResponse(503, "LINE messaging is unavailable.");
  const input = actionSchema.safeParse(await req.json().catch(() => null));
  if (!input.success) return errorResponse(422, "Choose a notification action.");
  const db = env.RESIN_DB;
  const read = () => db.prepare("SELECT subject, friend FROM line_accounts WHERE user_id=?")
    .bind(user.id).first<Pick<Recipient, "subject" | "friend">>();
  const row = await read();
  if (!row || !subjectPattern.test(row.subject)) return errorResponse(409, "Reconnect your LINE account.");

  if (input.data.action === "connect") return officialAccount(env);
  if (input.data.action === "test-connection") {
    try {
      const response = await botGet(env, "profile/" + row.subject);
      if (response.status === 404)
        return errorResponse(409, "LINE could not access your profile. Add or unblock the Official Account and reconnect.");
      if (!response.ok) return lineTestError(response.status);
      const profile = await response.json<{ userId?: string }>();
      if (profile?.userId !== row.subject) return errorResponse(502, "LINE could not verify your profile.");
      // Profile access alone does not prove friendship or change consent.
      return Response.json({ message: "LINE verified your profile. No message was sent." });
    } catch {
      return errorResponse(502, "Could not verify the LINE connection. Try again later.");
    }
  }

  if (!row.friend) return errorResponse(409, "Connect the LINE Official Account first.");
  const limit = await env.LINE_TEST_LIMIT.limit({ key: "resin-runway:test:" + user.id });
  if (!limit.success) return errorResponse(429, "Wait a minute before sending another test notification.");
  const data = (await createD1Store(db).bootstrap(user)) as BootstrapResponse;
  const card = await buildCard(env, row.subject, data, { test: true });
  const fresh = await read();
  if (!fresh?.friend || fresh.subject !== row.subject) return errorResponse(409, "Reconnect your LINE account.");
  try {
    const response = await push(env, JSON.stringify({ to: row.subject, messages: [card] }), crypto.randomUUID());
    if (pushStatus(response.status) !== "accepted") return lineTestError(response.status);
    return Response.json({ message: "LINE accepted the test notification. Check your chat with the Official Account." });
  } catch {
    return errorResponse(502, "Could not confirm the send. Check your LINE chat before trying again.");
  }
}

type Delivery = { user_id: string; day: string; retry_key: string; attempts: number; message: string | null };
async function send(env: BriefEnv, job: Delivery, now: number) {
  const db = env.RESIN_DB;
  const leased = await db
    .prepare(
      `UPDATE brief_deliveries SET attempts=attempts+1,retry_at=?
    WHERE user_id=? AND day=? AND retry_at<=? AND attempts=? RETURNING retry_key`,
    )
    .bind(now + 300000, job.user_id, job.day, now, job.attempts)
    .first();
  if (!leased) return;
  const read = () =>
    db
      .prepare(recipients + " WHERE a.user_id=? AND enabled=1 AND friend=1")
      .bind(job.user_id)
      .first<Recipient>();
  let status = "cancelled";
  try {
    const row = await read();
    if (row && localDay(now, row.zone) === job.day && job.attempts < 4) {
      let body = job.message;
      if (!body) {
        const data = (await createD1Store(db).bootstrap({
          id: job.user_id,
          displayName: row.display_name,
          provider: "LINE",
          role: "user",
        })) as BootstrapResponse;
        const card = await buildCard(env, row.subject, data);
        body = JSON.stringify({ to: row.subject, messages: [card] });
        await db
          .prepare("UPDATE brief_deliveries SET message=? WHERE user_id=? AND day=? AND attempts=?")
          .bind(body, job.user_id, job.day, job.attempts + 1)
          .run();
      }
      const fresh = await read();
      if (fresh && fresh.subject === row.subject && fresh.zone === row.zone && fresh.brief_time === row.brief_time) {
        const response = await push(env, body, job.retry_key);
        status = pushStatus(response.status);
      }
    }
  } catch {
    status = "retry";
  }
  if (status === "retry" && job.attempts >= 3) status = "failed";
  const retry = status === "retry" ? now + 300000 * 2 ** job.attempts : null;
  await db
    .prepare(
      `UPDATE brief_deliveries SET status=?,updated_at=?,retry_at=?,
    message=CASE WHEN ? IS NULL THEN NULL ELSE message END WHERE user_id=? AND day=? AND attempts=?`,
    )
    .bind(status, now, retry, retry, job.user_id, job.day, job.attempts + 1)
    .run();
}

export async function dispatchBriefs(env: BriefEnv, now = Date.now()) {
  if (!ready(env)) return;
  const db = env.RESIN_DB;
  const due = await db
    .prepare(recipients + " WHERE next_at<=? AND enabled=1 AND friend=1 ORDER BY next_at LIMIT 50")
    .bind(now)
    .all<Recipient>();
  for (const row of due.results) {
    try {
      await schedule(db, row, now);
    } catch {
      console.error("Unable to schedule a Morning Brief.");
    }
  }
  const jobs = await db
    .prepare("SELECT * FROM brief_deliveries WHERE retry_at<=? ORDER BY retry_at LIMIT 20")
    .bind(now)
    .all<Delivery>();
  for (const job of jobs.results) await send(env, job, now);
}
