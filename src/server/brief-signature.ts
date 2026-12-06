import { base64url } from "jose";
const utf8 = new TextEncoder();
const key = (secret: string) =>
  crypto.subtle.importKey("raw", utf8.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

export async function signBrief(secret: string, payload: string) {
  return base64url.encode(new Uint8Array(await crypto.subtle.sign("HMAC", await key(secret), utf8.encode(payload))));
}

export async function verifyBrief(secret: string, payload: string, signature: string) {
  if (!secret || !/^[\w-]{43}$/.test(signature)) return false;
  return crypto.subtle.verify(
    "HMAC",
    await key(secret),
    new Uint8Array(base64url.decode(signature)),
    utf8.encode(payload),
  );
}
