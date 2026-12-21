import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { Account, BootstrapResponse } from "../shared/api";
import { flexMessage, morningBrief, taskRow, type Brief } from "../shared/brief";
import { appOrigin, digest, subjectPattern, type AccountEnv } from "./auth";
import { publishIcon, publishPortrait } from "./brief-icons";
import { signBrief, verifyBrief } from "./brief-signature";
import { createD1Store } from "./db/store";

export type BriefEnv = AccountEnv & Pick<Env, "RESIN_ASSETS" | "IMAGES">;
const bind = (userId: string, subject: string, payload: string) =>
  JSON.stringify(["task-check", userId, subject, payload]);
// Keep existing rr1 checks valid. Undo and Resin actions always sign an explicit direction.
const taskAction = async (row: Brief["rows"][number]) =>
  (row.checked ? "undo-" : "") + await digest(JSON.stringify([row.id, row.runs, row.resin, row.discounted]));

export async function buildCard(
  env: BriefEnv, subject: string, state: BootstrapResponse,
  options: { feedback?: string; test?: boolean; recentTask?: string } = {},
) {
  const brief = morningBrief(state, options.recentTask),
    secret = env.LINE_MESSAGING_CHANNEL_SECRET!,
    origin = appOrigin(env)!;
  const sign = async (action: string) => {
    const payload = [options.test ? "rr1t" : "rr1", brief.date, state.revision, action].join(".");
    return payload + "." + (await signBrief(secret, bind(state.user.id, subject, payload)));
  };
  const [actions, resinAction, icons, portraits] = await Promise.all([
    Promise.all(brief.rows.map(async (row) => sign(await taskAction(row)))),
    brief.resinButton ? sign(state.today.resinEmpty ? "restore" : "empty") : null,
    Promise.all(brief.rows.map((row) => publishIcon(env.RESIN_ASSETS, row.icon, origin))),
    Promise.all(brief.groups.map((g) => publishPortrait(env.RESIN_ASSETS, env.IMAGES, g.portrait, origin, secret))),
  ]);
  const feedback = options.test
    ? ["Test notification · Buttons update your Dashboard.", options.feedback].filter(Boolean).join("\n")
    : options.feedback;
  return flexMessage(brief, origin, { actions, resinAction, icons, portraits }, feedback);
}

const briefEvent = z.object({
  type: z.literal("postback"),
  timestamp: z.number().int(),
  replyToken: z.string().min(1).max(512),
  source: z.object({ type: z.literal("user"), userId: z.string().regex(subjectPattern) }),
  postback: z.object({ data: z.string().regex(/^rr1t?\.\d{4}-\d\d-\d\d\.\d{1,16}\.(?:(?:undo-)?[\w-]{43}|empty|restore)\.[\w-]{43}$/) }),
});

async function showChatLoading(env: BriefEnv, chatId: string) {
  try {
    const response = await fetch("https://api.line.me/v2/bot/chat/loading/start", {
      method: "POST",
      headers: { Authorization: "Bearer " + env.LINE_MESSAGING_ACCESS_TOKEN, "Content-Type": "application/json" },
      body: JSON.stringify({ chatId, loadingSeconds: 20 }),
      redirect: "manual",
      signal: AbortSignal.timeout(2000),
    });
    if (!response.ok) console.warn("LINE loading animation rejected", response.status);
  } catch {
    // The feedback is optional. A timeout must never prevent the action or its reply.
    console.warn("LINE loading animation unavailable");
  }
}

// Called only after authenticating the exact webhook bytes. Never use a client-supplied account ID.
export async function handleBriefPostback(env: BriefEnv, raw: unknown) {
  const parsed = briefEvent.safeParse(raw);
  if (!parsed.success) return;
  const event = parsed.data,
    age = Date.now() - event.timestamp;
  if (age >= 20 * 60_000 || age < -60_000) return;
  const subject = event.source.userId;
  const account = await env.RESIN_DB.prepare(
    "SELECT user_id AS id, display_name AS displayName, enabled FROM line_accounts WHERE subject=? AND friend=1",
  )
    .bind(subject)
    .first<{ id: string; displayName: string; enabled: number }>();
  if (!account) return;
  const user: Account = { id: account.id, displayName: account.displayName, provider: "LINE", role: "user" };
  const data = event.postback.data;
  const [mode, day, revision, action, signature] = data.split(".");
  const test = mode === "rr1t";
  if (!test && !account.enabled) return;
  if (
    !(await verifyBrief(
      env.LINE_MESSAGING_CHANNEL_SECRET!,
      bind(user.id, subject, data.slice(0, data.lastIndexOf("."))),
      signature!,
    ))
  )
    return;

  // Start feedback as soon as the tap is authenticated, in parallel with the planner work.
  const loading = showChatLoading(env, subject);
  const store = createD1Store(env.RESIN_DB);
  const load = async () => (await store.bootstrap(user)) as BootstrapResponse;
  let state = await load();
  let feedback = "Schedule changed. Check the latest tasks below.";
  let recentTask: string | undefined;
  if (state.today.day === day && state.revision === Number(revision)) {
    try {
      const guard = { day, revision: state.revision };
      if (action === "empty" || action === "restore") {
        const empty = action === "empty";
        state = (await store.setDailyResin(user, { ...guard, empty })) as BootstrapResponse;
        feedback = empty ? "Resin marked empty for today." : "Today’s remaining Resin restored.";
      } else {
        for (const [index, task] of state.today.tasks.entries()) {
          const row = taskRow(task, index);
          if (await taskAction(row) !== action) continue;
          const checked = !row.checked;
          const name = state.queue.find((plan) => plan.id === row.planId)?.name
            ?? task.characterName ?? "Traveler";
          state = (await store.taskCheck(user, { ...guard, id: row.id, checked })) as BootstrapResponse;
          recentTask = row.id;
          feedback = `${checked ? "Checked" : "Unchecked"} · ${name} · ${row.material} · ${row.runs}`;
          if (task.kind === "weeklyBoss") {
            if (checked) feedback += " · Add drops in Weekly Bosses.";
            else if (task.drops) feedback += " · Drops removed from Inventory.";
          }
          break;
        }
      }
    } catch (error) {
      if (!(error instanceof HTTPException && error.status === 409)) throw error;
      feedback = error.message;
      state = await load();
    }
  }
  const card = test && state.today.day !== day
    ? { type: "text", text: "This test expired at the game day reset. Send a new test from Settings." }
    : await buildCard(env, subject, state, { feedback, test, ...(recentTask ? { recentTask } : {}) });
  // LINE dismisses the animation when our reply appears. Keep these requests in order.
  await loading;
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
