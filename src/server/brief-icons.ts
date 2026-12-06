import { assetKeyFromUrl } from "../shared/assets";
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
          redirect: "error",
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
