import { useState, type ReactNode } from "react";
import { Package } from "@phosphor-icons/react";
import { materialLocalAssetUrl, toLocalAssetUrl } from "./shared/assets";
import { Skeleton } from "./ui/Loading";

export function CharacterSplash({ artUrl, pending = false, lazy = false }: {
  artUrl: string | null | undefined;
  pending?: boolean;
  lazy?: boolean;
}) {
  const src = toLocalAssetUrl(artUrl);
  const [result, setResult] = useState<{ src: string; loaded: boolean } | null>(null);
  const resolved = result?.src === src;
  const loading = src ? !resolved : pending;
  return (
    <>
      {loading && <Skeleton tone="dark" className="splash-skeleton" radius={0} />}
      {src && (!resolved || result.loaded) && (
        <img
          key={src}
          className={`rr-media-img ${loading ? "is-loading" : "is-loaded"}`}
          src={src}
          alt=""
          loading={lazy ? "lazy" : "eager"}
          decoding="async"
          onLoad={() => setResult({ src, loaded: true })}
          onError={() => setResult({ src, loaded: false })}
        />
      )}
    </>
  );
}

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
