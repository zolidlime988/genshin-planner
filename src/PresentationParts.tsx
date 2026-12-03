import type { ReactNode } from "react";

const materialAssetFallback = (src: string | null): string | null => {
  const icon = src?.match(/\/(UI_ItemIcon_[A-Za-z0-9_]+)\.(?:png|webp)(?:\?.*)?$/)?.[1];
  return icon ? `https://static.nanoka.cc/assets/gi/${icon}.webp` : null;
};
export function MaterialAssetImage({ src }: { src: string | null }) {
  const fallback = materialAssetFallback(src);
  return <img src={src ?? undefined} alt="" onError={(event) => {
    if (fallback === null || event.currentTarget.src === fallback) return;
    event.currentTarget.src = fallback;
  }} />;
}
export function PageHeader({ eyebrow, title, children }: { eyebrow: string; title: string; children?: ReactNode }) { return <div className="page-header"><div><span>{eyebrow}</span><h1>{title}</h1></div>{children}</div>; }
