import { createRemoteJWKSet, jwtVerify } from "jose";

export type AuthenticatedUser = Readonly<{ id: string; email: string }>;

type AccessEnvironment = Readonly<{
  APP_ENV: string;
  DEV_USER_EMAIL: string;
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  ACCESS_ALLOWED_EMAIL?: string;
}>;

const normalizeEmail = (value: string): string => value.trim().toLowerCase();

export async function resolveIdentity(request: Request, env: AccessEnvironment): Promise<AuthenticatedUser> {
  if (env.APP_ENV === "development" && env.DEV_USER_EMAIL.trim() !== "") {
    const email = normalizeEmail(env.DEV_USER_EMAIL);
    return { id: `dev:${email}`, email };
  }

  const teamDomain = env.ACCESS_TEAM_DOMAIN?.trim() ?? "";
  const audience = env.ACCESS_AUD?.trim() ?? "";
  const allowedEmail = env.ACCESS_ALLOWED_EMAIL?.trim() ?? "";
  if (teamDomain === "" || audience === "" || allowedEmail === "") {
    throw new Response(JSON.stringify({ error: { code: "AUTH_CONFIGURATION_ERROR", message: "Cloudflare Access is not configured" } }), { status: 503, headers: { "content-type": "application/json" } });
  }
  const token = request.headers.get("cf-access-jwt-assertion");
  if (token === null || token.trim() === "") {
    throw new Response(JSON.stringify({ error: { code: "UNAUTHENTICATED", message: "Missing Cloudflare Access assertion" } }), { status: 401, headers: { "content-type": "application/json" } });
  }
  try {
    const { payload } = await jwtVerify(token, createRemoteJWKSet(new URL(`${teamDomain.replace(/\/$/, "")}/cdn-cgi/access/certs`)), {
      audience,
      issuer: teamDomain.replace(/\/$/, ""),
    });
    const email = typeof payload.email === "string" ? normalizeEmail(payload.email) : "";
    if (email === "" || email !== normalizeEmail(allowedEmail)) {
      throw new Response(JSON.stringify({ error: { code: "FORBIDDEN", message: "Authenticated email is not allowed" } }), { status: 403, headers: { "content-type": "application/json" } });
    }
    const subject = typeof payload.sub === "string" && payload.sub !== "" ? payload.sub : email;
    return { id: `access:${subject}`, email };
  } catch (error) {
    if (error instanceof Response) throw error;
    throw new Response(JSON.stringify({ error: { code: "UNAUTHENTICATED", message: "Invalid Cloudflare Access assertion" } }), { status: 401, headers: { "content-type": "application/json" } });
  }
}
