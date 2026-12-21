import { parseAssetKey } from "../../shared/assets";
import { weeklyMonsterIds } from "../providers/weekly-sources";

export type StoredAsset = Readonly<{
  body: ReadableStream | ArrayBuffer;
  contentType: string;
  etag: string | null;
  size: number;
}>;

export type AssetStore = Readonly<{
  listKeys(): Promise<Set<string>>;
  get(key: string): Promise<StoredAsset | null>;
  put(key: string, body: ArrayBuffer, contentType: string): Promise<void>;
}>;

export function r2AssetStore(bucket: R2Bucket): AssetStore {
  return {
    async listKeys() {
      const keys = new Set<string>();
      let cursor: string | undefined;
      for (;;) {
        const listed = await bucket.list({ ...(cursor ? { cursor } : {}), limit: 1000 });
        for (const object of listed.objects) keys.add(object.key);
        if (!listed.truncated || !listed.cursor) break;
        cursor = listed.cursor;
      }
      return keys;
    },
    async get(key) {
      const object = await bucket.get(key);
      if (!object) return null;
      return {
        body: object.body,
        contentType: object.httpMetadata?.contentType ?? "image/webp",
        etag: object.httpEtag ?? null,
        size: object.size,
      };
    },
    async put(key, body, contentType) {
      await bucket.put(key, body, {
        httpMetadata: {
          contentType,
          cacheControl: "private, max-age=31536000, immutable",
        },
      });
    },
  };
}

export function memoryAssetStore(initial: Readonly<Record<string, { body: ArrayBuffer; contentType: string }>> = {}): AssetStore {
  const entries = new Map<string, { body: ArrayBuffer; contentType: string; etag: string }>();
  for (const [key, value] of Object.entries(initial)) {
    entries.set(key, { ...value, etag: `"mem-${key}-${value.body.byteLength}"` });
  }
  return {
    listKeys: () => Promise.resolve(new Set(entries.keys())),
    get: (key) => {
      const found = entries.get(key);
      if (!found) return Promise.resolve(null);
      return Promise.resolve({
        body: found.body.slice(0),
        contentType: found.contentType,
        etag: found.etag,
        size: found.body.byteLength,
      });
    },
    put: (key, body, contentType) => {
      entries.set(key, { body: body.slice(0), contentType, etag: `"mem-${key}-${body.byteLength}"` });
      return Promise.resolve();
    },
  };
}

export async function serveAssetResponse(
  request: Request,
  store: AssetStore | undefined,
  category: string,
  rawName: string,
): Promise<Response> {
  const parsed = parseAssetKey(`${category}/${rawName}`);
  if (!parsed) {
    return Response.json({ error: { code: "INVALID_ASSET", message: "Invalid asset key." } }, { status: 400 });
  }
  const key = `${parsed.category}/${parsed.name}`;
  const asset = await store?.get(key);
  if (!asset) {
    // Newly deployed icons are available before the next scheduled R2 backfill.
    const monsterId = parsed.category === "monster" && weeklyMonsterIds.get(parsed.name);
    if (monsterId) {
      return new Response(null, { status: 302, headers: {
        Location: `/assets/weekly/${monsterId}.webp`, "Cache-Control": "no-store",
      } });
    }
    if (!store) {
      return Response.json({ error: { code: "ASSETS_UNAVAILABLE", message: "Asset storage is not configured." } }, { status: 503 });
    }
    return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  const headers = new Headers({
    "Content-Type": asset.contentType,
    "Cache-Control": "private, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
  });
  if (asset.etag) {
    headers.set("ETag", asset.etag);
    const ifNoneMatch = request.headers.get("if-none-match");
    if (ifNoneMatch && (ifNoneMatch === asset.etag || ifNoneMatch === `W/${asset.etag}`)) {
      return new Response(null, { status: 304, headers });
    }
  }
  return new Response(asset.body, { status: 200, headers });
}
