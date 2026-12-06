import { assetKeyFromUrl } from "../shared/assets";
import { signBrief, verifyBrief } from "./brief-signature";
import { digest } from "./auth";

// Only published copies are reachable anonymously. Never expose arbitrary bucket keys.
const prefix = "brief-icons/";
const png = (buffer: ArrayBuffer) =>
  buffer.byteLength >= 33 &&
  buffer.byteLength <= 1024 * 1024 &&
  [16, 20].every((offset) => {
    const pixels = new DataView(buffer).getUint32(offset);
    return pixels > 0 && pixels <= 1024;
  }) &&
  [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => new Uint8Array(buffer)[index] === byte);

export async function publishIcon(bucket: R2Bucket, path: string | null, origin: string) {
  const key = assetKeyFromUrl(path);
  if (!key?.startsWith("item/")) return null;
  try {
    const source = await bucket.head(key);
    if (!source) return null;
    const file = (await digest(key + ":" + source.etag)) + ".png";
    if (!(await bucket.head(prefix + file))) {
      // Lunaris usually supplies WebP. Use the same catalog icon from the existing PNG feed.
      let data: ArrayBuffer;
      if (source.httpMetadata?.contentType === "image/png") {
        const object = await bucket.get(key);
        if (!object) return null;
        data = await object.arrayBuffer();
      } else {
        const response = await fetch("https://enka.network/ui/" + key.slice(5) + ".png", {
          redirect: "manual",
          signal: AbortSignal.timeout(4000),
        });
        if (!response.ok || Number(response.headers.get("content-length")) > 1024 * 1024) return null;
        data = await response.arrayBuffer();
      }
      if (!png(data)) return null;
      await bucket.put(prefix + file, data, { httpMetadata: { contentType: "image/png" } });
    }
    return origin + "/api/line/icons/" + file;
  } catch {
    return null;
  }
}

export async function serveBriefIcon(bucket: R2Bucket, name: string) {
  const item = /^[\w-]{43}\.png$/.test(name) ? await bucket.get(prefix + name) : null;
  return item
    ? new Response(item.body, {
        headers: {
          "Content-Type": "image/png",
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "public,max-age=31536000,immutable",
        },
      })
    : new Response(null, { status: 404 });
}

const portraitPrefix = "brief-portraits/";
const portraitTTL = 48 * 60 * 60 * 1000;
const portraitPayload = (file: string, expires: number) => "portrait:" + file + ":" + expires;

export async function publishPortrait(
  bucket: R2Bucket,
  images: ImagesBinding | undefined,
  path: string | null,
  origin: string,
  secret: string,
) {
  const key = assetKeyFromUrl(path);
  if (!secret || !key?.startsWith("avatar/")) return null;
  try {
    const source = await bucket.head(key);
    if (!source) return null;
    const file = (await digest(key + ":" + source.etag)) + ".png";
    if (!(await bucket.head(portraitPrefix + file))) {
      const original = await bucket.get(key);
      if (!original) return null;
      let data: ArrayBuffer;
      if (original.httpMetadata?.contentType === "image/png") data = await original.arrayBuffer();
      else if (images) {
        const result = await images
          .input(original.body as ReadableStream<Uint8Array>)
          .transform({ width: 96, height: 96, fit: "contain" })
          .output({ format: "image/png" });
        data = await result.response().arrayBuffer();
      } else return null;
      if (!png(data)) return null;
      await bucket.put(portraitPrefix + file, data, { httpMetadata: { contentType: "image/png" } });
    }
    const expires = Date.now() + portraitTTL;
    const signature = await signBrief(secret, portraitPayload(file, expires));
    return origin + "/api/line/portraits/" + file + "?expires=" + expires + "&sig=" + signature;
  } catch {
    return null;
  }
}

export async function servePortrait(req: Request, bucket: R2Bucket, name: string, secret: string) {
  const params = new URL(req.url).searchParams;
  const expires = Number(params.get("expires"));
  const valid =
    /^[\w-]{43}\.png$/.test(name) &&
    Number.isSafeInteger(expires) &&
    expires > Date.now() &&
    (await verifyBrief(secret, portraitPayload(name, expires), params.get("sig") ?? ""));
  const copy = valid ? await bucket.get(portraitPrefix + name) : null;
  return new Response(copy?.body ?? null, {
    status: copy ? 200 : 404,
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
