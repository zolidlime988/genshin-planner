import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { Account, BootstrapResponse } from "../shared/api";
import { flexMessage, morningBrief, type Brief } from "../shared/brief";
import { appOrigin, digest, subjectPattern, type AccountEnv } from "./auth";
import { publishIcon, publishPortrait } from "./brief-icons";
import { signBrief, verifyBrief } from "./brief-signature";
import { createD1Store } from "./db/store";

export type BriefEnv = AccountEnv & Pick<Env, "RESIN_ASSETS" | "IMAGES">;
const bind = (userId: string, subject: string, payload: string) =>
  JSON.stringify(["task-check", userId, subject, payload]);
const fingerprint = (row: Brief["rows"][number]) =>
  digest(JSON.stringify([row.id, row.runs, row.resin, row.discounted]));

export async function buildCard(
  env: BriefEnv, subject: string, state: BootstrapResponse, options: { feedback?: string; test?: boolean } = {},
) {
  const brief = morningBrief(state),
    secret = env.LINE_MESSAGING_CHANNEL_SECRET!,
    origin = appOrigin(env)!;
  const [actions, icons, portraits] = await Promise.all([
    options.test ? null : Promise.all(
      brief.rows.map(async (row) => {
        const payload = ["rr1", brief.date, state.revision, await fingerprint(row)].join(".");
        return payload + "." + (await signBrief(secret, bind(state.user.id, subject, payload)));
      }),
    ),
    Promise.all(brief.rows.map((row) => publishIcon(env.RESIN_ASSETS, row.icon, origin))),
    Promise.all(brief.groups.map((g) => publishPortrait(env.RESIN_ASSETS, env.IMAGES, g.portrait, origin, secret))),
  ]);
  return flexMessage(brief, origin, { actions, icons, portraits }, options.test ? "Test notification · Read-only" : options.feedback);
}

const checkEvent = z.object({
  type: z.literal("postback"),
  timestamp: z.number().int(),
  replyToken: z.string().min(1).max(512),
  source: z.object({ type: z.literal("user"), userId: z.string().regex(subjectPattern) }),
  postback: z.object({ data: z.string().regex(/^rr1\.\d{4}-\d\d-\d\d\.\d{1,16}\.[\w-]{43}\.[\w-]{43}$/) }),
});

// Called only after authenticating the exact webhook bytes. Never use a client-supplied account ID.
export async function handleTaskPostback(env: BriefEnv, raw: unknown) {
  const parsed = checkEvent.safeParse(raw);
  if (!parsed.success) return;
  const event = parsed.data,
    age = Date.now() - event.timestamp;
  if (age >= 20 * 60_000 || age < -60_000) return;
  const subject = event.source.userId;
  const account = await env.RESIN_DB.prepare(
    "SELECT user_id AS id, display_name AS displayName FROM line_accounts WHERE subject=? AND enabled=1 AND friend=1",
  )
    .bind(subject)
    .first<{ id: string; displayName: string }>();
  if (!account) return;
  const user: Account = { ...account, provider: "LINE", role: "user" };
  const data = event.postback.data;
  const [, day, revision, hash, signature] = data.split(".");
  if (
    !(await verifyBrief(
      env.LINE_MESSAGING_CHANNEL_SECRET!,
      bind(user.id, subject, data.slice(0, data.lastIndexOf("."))),
      signature!,
    ))
  )
    return;

  const store = createD1Store(env.RESIN_DB);
  const load = async () => (await store.bootstrap(user)) as BootstrapResponse;
  let state = await load();
  let feedback = "Schedule changed. Check the latest tasks below.";
  if (state.today.day === day && state.revision === Number(revision)) {
    for (const row of morningBrief(state).rows) {
      if ((await fingerprint(row)) !== hash) continue;
      try {
        // The same atomic revision guard and task rules as the Dashboard. Never toggle on replay.
        state = (await store.taskCheck(user, {
          day,
          id: row.id,
          checked: true,
          revision: state.revision,
        })) as BootstrapResponse;
        const name = state.queue.find((plan) => plan.id === row.planId)?.name ?? "Traveler";
        feedback = `Checked · ${name} · ${row.material} · ${row.runs}`;
      } catch (error) {
        if (!(error instanceof HTTPException && error.status === 409)) throw error;
        state = await load();
      }
      break;
    }
  }
  const card = await buildCard(env, subject, state, { feedback });
  const response = await fetch("https://api.line.me/v2/bot/message/reply", {
    method: "POST",
    headers: { Authorization: "Bearer " + env.LINE_MESSAGING_ACCESS_TOKEN, "Content-Type": "application/json" },
    body: JSON.stringify({ replyToken: event.replyToken, messages: [card] }),
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
  });
  if (response.status >= 500) throw new Error("LINE reply unavailable.");
  // A redelivery may contain a spent reply token. Never fall back to an unsolicited push.
  if (!response.ok) console.warn("LINE reply rejected", response.status);
}
