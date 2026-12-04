import { useState, type ReactNode } from "react";
import { Package } from "@phosphor-icons/react";

// The planner stores XP as points. Use the icon of the corresponding XP item.
const virtualMaterialIcons = new Map([["character-xp", "104003"], ["weapon-xp", "104013"], ["mora", "202"], ["crown", "104319"]]);

export function MaterialAssetImage({ src, materialId }: { src: string | null; materialId: string }) {
  const [failedUrls, setFailedUrls] = useState<readonly string[]>([]);
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const iconId = virtualMaterialIcons.get(materialId) ?? (/^\d+$/.test(materialId) ? materialId : undefined);
  const icon = src?.match(/\/(UI_ItemIcon_[A-Za-z0-9_]+)\.(?:png|webp)(?:[?#].*)?$/)?.[1]
    ?? (iconId ? `UI_ItemIcon_${iconId}` : null);
  const candidates = [src, ...(icon ? [
    `https://enka.network/ui/${icon}.png`,
    `https://static.nanoka.cc/assets/gi/${icon}.webp`,
    `https://api.lunaris.moe/data/assets/items/${icon}.webp`,
  ] : [])];
  const imageUrl = candidates.find((candidate) => candidate && !failedUrls.includes(candidate));
  if (!imageUrl) {
    return (
      <span className="material-art material-art-placeholder" role="img" aria-label="Artwork unavailable">
        <Package aria-hidden="true" weight="light" />
      </span>
    );
  }
  const loaded = loadedUrl === imageUrl;
  return (
    <img
      key={imageUrl}
      className={`material-art rr-media-img${loaded ? " is-loaded" : ""}`}
      src={imageUrl}
      alt=""
      loading="lazy"
      decoding="async"
      onLoad={() => setLoadedUrl(imageUrl)}
      onError={() => setFailedUrls((urls) => [...urls, imageUrl])}
    />
  );
}

export function PageHeader({ eyebrow, title, children }: { eyebrow: string; title: string; children?: ReactNode }) {
  return (
    <div className="page-header">
      <div>
        <span>{eyebrow}</span>
        <h1>{title}</h1>
      </div>
      {children}
    </div>
  );
}
