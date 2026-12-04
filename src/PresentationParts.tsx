import { useState, type ReactNode } from "react";
import { Package } from "@phosphor-icons/react";
import { materialLocalAssetUrl } from "./shared/assets";

export function MaterialAssetImage({ src, materialId }: { src: string | null; materialId: string }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const imageUrl = materialLocalAssetUrl(src, materialId);

  if (!imageUrl || failedUrl === imageUrl) {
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
      onError={() => setFailedUrl(imageUrl)}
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
