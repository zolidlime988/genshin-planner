export const ASSET_ROUTE_PREFIX = "/api/assets";

export type AssetCategory = "avatar" | "splash" | "weapon" | "item";

const VALID_CATEGORIES = new Set<string>(["avatar", "splash", "weapon", "item"]);
const ASSET_NAME_PATTERN = /^[A-Za-z0-9_-]{1,120}$/;

/** The planner stores XP/Mora/Crown under virtual IDs; map them to canonical item icons. */
export const VIRTUAL_MATERIAL_ICONS: ReadonlyMap<string, string> = new Map([
  ["character-xp", "UI_ItemIcon_104003"],
  ["weapon-xp", "UI_ItemIcon_104013"],
  ["mora", "UI_ItemIcon_202"],
  ["crown", "UI_ItemIcon_104319"],
]);

export function parseAssetKey(key: string): Readonly<{ category: AssetCategory; name: string }> | null {
  const parts = key.split("/");
  if (parts.length !== 2) return null;
  const [category, rawName] = parts;
  if (!category || !rawName || !VALID_CATEGORIES.has(category)) return null;
  const name = rawName.replace(/\.(?:webp|png|jpe?g|avif)$/i, "");
  if (!ASSET_NAME_PATTERN.test(name)) return null;
  return { category: category as AssetCategory, name };
}

export function assetUrlForKey(key: string): string {
  return `${ASSET_ROUTE_PREFIX}/${key}`;
}

export function assetKeyFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  const localMatch = /^\/api\/assets\/(avatar|splash|weapon|item)\/([A-Za-z0-9_-]+)(?:\.(?:webp|png|jpe?g|avif))?(?:[?#].*)?$/i.exec(trimmed);
  if (localMatch) return `${localMatch[1]}/${localMatch[2]}`;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  const { hostname, pathname } = parsed;
  const filename = pathname.split("/").pop() ?? "";
  const stem = filename.replace(/\.(?:webp|png|jpe?g|avif)$/i, "");
  if (!ASSET_NAME_PATTERN.test(stem)) return null;

  if (hostname === "api.lunaris.moe") {
    if (pathname.startsWith("/data/assets/avataricon/")) return `avatar/${stem}`;
    if (pathname.startsWith("/data/assets/gachaimg/")) return `splash/${stem}`;
    if (pathname.startsWith("/data/assets/weaponicon/")) return `weapon/${stem}`;
    if (pathname.startsWith("/data/assets/items/")) return `item/${stem}`;
  }
  if (hostname === "enka.network" && pathname.startsWith("/ui/")) {
    return `item/${stem}`;
  }
  if (hostname === "static.nanoka.cc" && pathname.startsWith("/assets/gi/")) {
    return `item/${stem}`;
  }
  return null;
}

/**
 * Converts any synced provider asset URL into a same-origin `/api/assets/...` path.
 * Never returns a third-party URL to the browser.
 */
export function toLocalAssetUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  const key = assetKeyFromUrl(trimmed);
  if (key) return assetUrlForKey(key);
  // Preserve explicit local paths (such as bundled static assets or test paths).
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;
  return null;
}

export function materialLocalAssetUrl(src: string | null | undefined, materialId: string): string | null {
  const fromSrc = toLocalAssetUrl(src);
  if (fromSrc) return fromSrc;
  const virtualIcon = VIRTUAL_MATERIAL_ICONS.get(materialId);
  if (virtualIcon) return assetUrlForKey(`item/${virtualIcon}`);
  if (/^\d{1,12}$/.test(materialId)) return assetUrlForKey(`item/UI_ItemIcon_${materialId}`);
  return null;
}

/**
 * Server-side-only upstream download candidates for syncing a canonical asset key into R2.
 */
export function remoteCandidatesForAsset(key: string, primaryUrl?: string | null): string[] {
  const parsed = parseAssetKey(key);
  if (!parsed) return [];
  const { category, name } = parsed;
  const defaults: string[] = category === "avatar"
    ? [`https://api.lunaris.moe/data/assets/avataricon/${name}.webp`]
    : category === "splash"
      ? [`https://api.lunaris.moe/data/assets/gachaimg/${name}.webp`]
      : category === "weapon"
        ? [`https://api.lunaris.moe/data/assets/weaponicon/${name}.webp`]
        : [
          `https://api.lunaris.moe/data/assets/items/${name}.webp`,
          `https://enka.network/ui/${name}.png`,
          `https://static.nanoka.cc/assets/gi/${name}.webp`,
        ];

  const ordered = [
    ...(primaryUrl && /^https:\/\//.test(primaryUrl) ? [primaryUrl] : []),
    ...defaults,
  ];
  return [...new Set(ordered)];
}
