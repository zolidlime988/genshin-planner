import { base64url } from "jose";
import type { Account } from "../shared/api";
import { parseAppOrigin } from "./app-origin";

export type AuthenticatedUser = Account;
export interface LineConfig {
  APP_ORIGIN?: string;
  LINE_LOGIN_CHANNEL_ID?: string;
  LINE_LOGIN_CHANNEL_SECRET?: string;
  LINE_MESSAGING_CHANNEL_SECRET?: string;
  LINE_MESSAGING_ACCESS_TOKEN?: string;
  ADMIN_ACCOUNT_IDENTIFIER?: string;
  ADMIN_ACCOUNT_ID?: string;
}
export type AccountEnv = Pick<Env, "RESIN_DB" | "APP_ENV" | "DEV_USER_EMAIL"> & LineConfig;
export const subjectPattern = /^U[0-9a-f]{32}$/;
const sessionName = "__Host-rr";
const flowName = "__Host-rr-flow";
const sessionAge = 30 * 86400;
const token = () => base64url.encode(crypto.getRandomValues(new Uint8Array(32)));
export const digest = async (value: string) =>
  base64url.encode(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
const cookie = (name: string, value: string, seconds: number) =>
  `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${seconds}`;
const readCookie = (req: Request, name: string) =>
  req.headers
    .get("Cookie")
    ?.split(";")
    .map((v) => v.trim())
    .find((v) => v.startsWith(name + "="))
    ?.slice(name.length + 1);
const privateHeaders = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

export function errorResponse(status: number, message: string, code = "ACCOUNT_ERROR") {
  return Response.json({ error: { code, message } }, { status, headers: privateHeaders });
}
export function appOrigin(env: LineConfig) {
  return parseAppOrigin(env.APP_ORIGIN)?.origin ?? null;
}
export function isAdmin(env: LineConfig, subject: string) {
  return env.ADMIN_ACCOUNT_IDENTIFIER === "LINE" && subjectPattern.test(subject) && env.ADMIN_ACCOUNT_ID === subject;
}
export function localDev(req: Request, env: AccountEnv) {
  return (
    env.APP_ENV === "development" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(req.url).hostname) &&
    !!env.DEV_USER_EMAIL.trim()
  );
}
export async function resolveIdentity(req: Request, env: AccountEnv): Promise<Account> {
  const session = readCookie(req, sessionName);
  if (session && appOrigin(env) === new URL(req.url).origin) {
    const row = await env.RESIN_DB.prepare(
      `SELECT a.user_id, subject, display_name FROM sessions s
      JOIN line_accounts a ON a.user_id=s.user_id WHERE hash=? AND expires>?`,
    )
      .bind(await digest(session), Date.now())
      .first<{ user_id: string; subject: string; display_name: string }>();
    if (row)
      return {
        id: row.user_id,
        displayName: row.display_name,
        provider: "LINE",
        role: isAdmin(env, row.subject) ? "admin" : "user",
      };
  }
  if (!session && localDev(req, env) && !readCookie(req, "rr-local-out")) {
    const email = env.DEV_USER_EMAIL.trim().toLowerCase();
    const id = "dev:" + email;
    if (!(await env.RESIN_DB.prepare("SELECT 1 FROM line_accounts WHERE user_id=?").bind(id).first()))
      return { id, displayName: "Local account", provider: "DEV", role: "user" };
  }
  throw errorResponse(401, "Sign in to continue.", "UNAUTHENTICATED");
}
function redirect(to: string, ...cookies: string[]) {
  const headers = new Headers({ Location: to, ...privateHeaders });
  for (const value of cookies) headers.append("Set-Cookie", value);
  return new Response(null, { status: 303, headers });
}
export function destination(path: string | null) {
  return path && /^\/(?:settings|inventory|domains|bosses|characters(?:\/[\w-]+)?|planner(?:\/[\w-]+)?)?$/.test(path)
    ? path
    : "/";
}
async function postLine(path: string, params: Record<string, string>): Promise<Record<string, unknown>> {
  const response = await fetch("https://api.line.me/oauth2/v2.1/" + path, {
    method: "POST",
    body: new URLSearchParams(params),
    // Workers reject "error". Keep redirects unfollowed and reject 3xx below.
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("LINE verification failed");
  return await response.json<Record<string, unknown>>();
}
export async function authRoute(req: Request, env: AccountEnv): Promise<Response> {
  const { pathname, searchParams, origin } = new URL(req.url);
  const db = env.RESIN_DB;
  const session = readCookie(req, sessionName);
  const previousHash = session ? await digest(session) : "";
  if (pathname === "/api/auth/logout" && req.method === "POST") {
    if (req.headers.get("Origin") !== origin) return errorResponse(403, "Invalid origin.");
    if (session) {
      const current = await resolveIdentity(req, env).catch(() => null);
      if (current && req.headers.get("X-Account") !== encodeURIComponent(current.id))
        return errorResponse(401, "Account changed. Reload the page.");
    }
    await db.prepare("DELETE FROM sessions WHERE hash=?").bind(previousHash).run();
    const headers = new Headers(privateHeaders);
    headers.append("Set-Cookie", cookie(sessionName, "", 0));
    headers.append("Set-Cookie", cookie(flowName, "", 0));
    if (localDev(req, env)) headers.append("Set-Cookie", "rr-local-out=1; Path=/; HttpOnly; SameSite=Lax");
    return Response.json({ ok: true }, { headers });
  }
  if (req.method !== "GET") return errorResponse(405, "Method not allowed.");
  const client = env.LINE_LOGIN_CHANNEL_ID;
  const ready = !!client && !!env.LINE_LOGIN_CHANNEL_SECRET && appOrigin(env) === origin;
  if (pathname === "/api/auth/options")
    return Response.json({ line: ready, local: localDev(req, env) }, { headers: privateHeaders });
  if (pathname === "/api/auth/local" && localDev(req, env))
    return redirect(destination(searchParams.get("returnTo")), "rr-local-out=; Path=/; HttpOnly; Max-Age=0");
  if (!ready) return errorResponse(503, "LINE Login is not configured for this address.");
  const callback = origin + "/api/auth/callback";
  if (pathname === "/api/auth/login") {
    const state = crypto.randomUUID().replaceAll("-", "");
    const nonce = token(),
      verifier = token();
    await db.batch([
      db.prepare("DELETE FROM login_flows WHERE expires<=?").bind(Date.now()),
      db
        .prepare("INSERT INTO login_flows VALUES(?,?,?,?,?)")
        .bind(await digest(state), nonce, verifier, destination(searchParams.get("returnTo")), Date.now() + 600000),
    ]);
    const params = new URLSearchParams({
      response_type: "code",
      client_id: client,
      redirect_uri: callback,
      scope: "openid profile",
      state,
      nonce,
      code_challenge: await digest(verifier),
      code_challenge_method: "S256",
    });
    if (env.LINE_MESSAGING_ACCESS_TOKEN)
      params.set("bot_prompt", searchParams.has("connect") ? "aggressive" : "normal");
    return redirect("https://access.line.me/oauth2/v2.1/authorize?" + params.toString(), cookie(flowName, state, 600));
  }
  if (pathname !== "/api/auth/callback") return errorResponse(404, "Unknown login route.");
  const state = searchParams.get("state"),
    code = searchParams.get("code");
  if (!state || state !== readCookie(req, flowName)) return redirect("/?login=failed");
  const flow = await db
    .prepare("DELETE FROM login_flows WHERE state=? AND expires>? RETURNING *")
    .bind(await digest(state), Date.now())
    .first<{ nonce: string; verifier: string; destination: string }>();
  const clear = cookie(flowName, "", 0);
  const failed = () => redirect((flow?.destination ?? "/") + "?login=failed", clear);
  if (!flow || !code || searchParams.has("error")) return failed();
  try {
    const result = await postLine("token", {
      grant_type: "authorization_code",
      code,
      client_id: client,
      client_secret: env.LINE_LOGIN_CHANNEL_SECRET!,
      redirect_uri: callback,
      code_verifier: flow.verifier,
    });
    if (typeof result.id_token !== "string") return failed();
    const claims = await postLine("verify", { id_token: result.id_token, client_id: client, nonce: flow.nonce });
    const subject = claims.sub;
    if (
      claims.nonce !== flow.nonce ||
      claims.aud !== client ||
      claims.iss !== "https://access.line.me" ||
      typeof claims.exp !== "number" ||
      claims.exp * 1000 <= Date.now() ||
      typeof subject !== "string" ||
      !subjectPattern.test(subject)
    )
      return failed();
    const name = typeof claims.name === "string" && claims.name.trim() ? claims.name.slice(0, 100) : "Traveler";
    const when = Date.now();
    let friend: number | null = null;
    if (env.LINE_MESSAGING_ACCESS_TOKEN && typeof result.access_token === "string") {
      try {
        const response = await fetch("https://api.line.me/friendship/v1/status", {
          headers: { Authorization: "Bearer " + result.access_token },
          redirect: "manual",
          signal: AbortSignal.timeout(5000),
        });
        const flag = response.ok ? (await response.json<{ friendFlag?: boolean }>()).friendFlag : null;
        if (typeof flag === "boolean") friend = Number(flag);
      } catch {
        /* Messaging availability must not prevent sign-in. */
      }
    }
    const id = "line:" + (await digest(subject));
    const key = token(),
      timestamp = new Date(when).toISOString();
    await db.batch([
      db.prepare("INSERT INTO users VALUES(?,?,?,?) ON CONFLICT(id) DO NOTHING").bind(id, id, timestamp, timestamp),
      db
        .prepare(
          `INSERT INTO line_accounts(subject,user_id,display_name) VALUES(?,?,?)
        ON CONFLICT(subject) DO UPDATE SET display_name=excluded.display_name`,
        )
        .bind(subject, id, name),
      db
        .prepare(
          `INSERT OR IGNORE INTO user_settings(user_id,created_at,updated_at)
        SELECT user_id,?,? FROM line_accounts WHERE subject=?`,
        )
        .bind(timestamp, timestamp, subject),
      db
        .prepare("INSERT OR IGNORE INTO queues(user_id,updated_at) SELECT user_id,? FROM line_accounts WHERE subject=?")
        .bind(timestamp, subject),
      ...(friend === null ? [] : [friendship(db, subject, friend, when)]),
      db.prepare("DELETE FROM sessions WHERE hash=? OR expires<=?").bind(previousHash, when),
      db
        .prepare("INSERT INTO sessions SELECT ?,user_id,? FROM line_accounts WHERE subject=?")
        .bind(await digest(key), when + 1000 * sessionAge, subject),
    ]);
    return redirect(flow.destination, clear, cookie(sessionName, key, sessionAge));
  } catch {
    return failed();
  }
}

export function friendship(db: D1Database, subject: string, friend: number, at: number) {
  return db
    .prepare(
      `UPDATE line_accounts SET friend=?1, friend_at=?2,
    enabled=CASE WHEN ?1 THEN enabled ELSE 0 END, next_at=CASE WHEN ?1 THEN next_at ELSE NULL END
    WHERE subject=?3 AND friend_at<?2`,
    )
    .bind(friend, at, subject);
}
