import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft, ArrowSquareOut, ArrowUpRight, ArrowsClockwise, BookOpenText, Coins,
  Crosshair, Diamond, Drop, Fire, Info, Leaf, Lightning, MagicWand, Mountains, Package,
  Snowflake, Star, StarFour, Sword, Wind, type Icon,
} from "@phosphor-icons/react";

import type { Api } from "./App";
import { MaterialAssetImage } from "./PresentationParts";
import { formatNumber, type CatalogCharacter } from "./presentation";
import { toLocalAssetUrl } from "./shared/assets";
import type { CharacterMaterialGuide, GuideItem } from "./shared/material-guide";
import { MaterialGuideSkeleton, Skeleton } from "./ui/Loading";
import "./material-guide.css";

const elements: Record<string, Icon> = { anemo: Wind, cryo: Snowflake, dendro: Leaf, electro: Lightning, geo: Mountains, hydro: Drop, pyro: Fire };
const weapons: Record<string, Icon> = { bow: Crosshair, catalyst: MagicWand, polearm: ArrowUpRight };
const groups = [
  { key: "ascension", title: "Ascension", scope: "Character Lv. 1–90", icon: StarFour },
  { key: "talents", title: "Talents", scope: "All three talents · Lv. 1–10", icon: BookOpenText },
  { key: "common", title: "EXP & Mora", scope: "Leveling resources", icon: Coins },
] as const;

function Stars({ count }: { count: number }) {
  return (
    <span className="mg-stars" role="img" aria-label={`${count}-star rarity`}>
      {Array.from({ length: Math.min(5, Math.max(0, count)) }, (_, i) => (
        <Star key={i} size={12} aria-hidden="true" weight="fill" />
      ))}
    </span>
  );
}

function MaterialTile({ item }: { item: GuideItem }) {
  return (
    <li className="mg-item">
      <div className={`mg-item-art grade-${item.rarity ?? "unknown"}`}>
        <MaterialAssetImage src={item.imageUrl} materialId={item.id} />
        {item.rarity !== null && item.rarity > 0 && <Stars count={item.rarity} />}
      </div>
      <strong className={`mg-amount${item.quantity >= 1_000_000 ? " large" : ""}`}>{formatNumber(item.quantity)}</strong>
      <span className="mg-item-name">{item.name}</span>
    </li>
  );
}

function ItemGroup({ group, guide }: { group: typeof groups[number]; guide: CharacterMaterialGuide }) {
  const items = guide[group.key];
  const Emblem = group.icon;
  if (!items.length) return null;
  return (
    <section className={"mg-group mg-" + group.key} aria-labelledby={"mg-" + group.key}>
      <header>
        <Emblem weight="duotone" aria-hidden="true" />
        <h2 id={"mg-" + group.key}>{group.title}</h2>
        <span>{group.scope}</span>
      </header>
      <ul>
        {items.map((item) => (
          <MaterialTile key={item.id} item={item} />
        ))}
      </ul>
    </section>
  );
}

function CharacterArt({ artUrl, portraitUrl, catalogPortrait }: { artUrl?: string | null; portraitUrl?: string | null; catalogPortrait: string | null }) {
  const [failed, setFailed] = useState<string[]>([]);
  const localArt = toLocalAssetUrl(artUrl);
  const localPortrait = toLocalAssetUrl(portraitUrl);
  const localCatalog = toLocalAssetUrl(catalogPortrait);
  const src = [localArt, localPortrait, localCatalog].find((url) => url && !failed.includes(url));
  return src ? (
    <img
      className={`mg-character-art${src === localArt ? " splash" : " portrait"}`}
      src={src}
      alt=""
      decoding="async"
      onError={() => setFailed((previous) => [...previous, src])}
    />
  ) : null;
}

export function MaterialGuide({ character, client, onBack, planAction }: { character: CatalogCharacter; client: Api; onBack: () => void; planAction: ReactNode }) {
  const [guide, setGuide] = useState<CharacterMaterialGuide | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    title.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    let alive = true;
    client
      .get<CharacterMaterialGuide>(`/api/catalog/characters/${encodeURIComponent(character.id)}/material-guide`)
      .then((data) => {
        if (alive) setGuide(data);
      })
      .catch(() => {
        if (alive) setError(true);
      });
    return () => {
      alive = false;
    };
  }, [character.id, client, attempt]);

  const retry = () => {
    setError(false);
    setAttempt((n) => n + 1);
  };
  const name = guide?.name || character.name;
  const preview = (guide?.state ?? character.releaseState) === "prerelease";
  const betaNote = preview && guide?.note && /^prerelease\b.*\bmay change\b/i.test(guide.note) ? guide.note : null;
  const detailNote = guide?.note && guide.note !== betaNote ? guide.note : guide?.status === "partial" ? "Some material details are still unavailable." : null;
  const element = guide?.element?.toLowerCase() ?? "";
  const Element = elements[element] ?? Diamond;
  const Weapon = weapons[guide?.weapon?.toLowerCase() ?? ""] ?? Sword;
  const release = guide?.version || character.version;
  const hasItems = guide && groups.some(({ key }) => guide[key].length > 0);
  const isLoading = !guide && !error;

  return (
    <article
      className="material-guide"
      data-element={element}
      aria-labelledby="mg-name"
      aria-busy={isLoading || undefined}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) {
          event.stopPropagation();
          onBack();
        }
      }}
    >
      <div className="mg-nav">
        <button type="button" className="mg-back" onClick={onBack}>
          <ArrowLeft aria-hidden="true" weight="bold" />
          Back to characters
        </button>
        {planAction}
      </div>
      <div className="mg-sheet">
        <header className="mg-hero">
          <CharacterArt artUrl={guide?.artUrl ?? null} portraitUrl={guide?.portraitUrl ?? null} catalogPortrait={character.assetUrl} />
          <div className="mg-edition">
            <StarFour weight="fill" aria-hidden="true" />
            <span>{release ? `Version ${release} · ` : ""}Material guide</span>
            <StarFour weight="fill" aria-hidden="true" />
          </div>
          <div className="mg-hero-label">
            <h1 id="mg-name" tabIndex={-1} ref={title}>
              {name}
            </h1>
            <div className="mg-tags">
              {isLoading ? (
                <>
                  <Skeleton width={68} height={26} radius={999} tone="dark" />
                  <Skeleton width={62} height={26} radius={999} tone="dark" />
                  <Skeleton width={82} height={26} radius={999} tone="dark" />
                </>
              ) : (
                <>
                  {guide?.element && (
                    <span>
                      <Element aria-hidden="true" />
                      {guide.element}
                    </span>
                  )}
                  {guide?.weapon && (
                    <span>
                      <Weapon aria-hidden="true" />
                      {guide.weapon}
                    </span>
                  )}
                  {guide?.rarity && guide.rarity > 0 ? (
                    <span className="mg-rarity">
                      <Stars count={guide.rarity} />
                    </span>
                  ) : null}
                </>
              )}
              {preview && <span className="mg-beta">Prerelease</span>}
            </div>
          </div>
        </header>
        <div className="mg-body">
          <div className="mg-overview">
            <div className="mg-ornament" aria-hidden="true">
              <StarFour weight="fill" />
            </div>
            <h2>Ascension &amp; Talent Materials</h2>
            <p>Totals for Lv. 90 and talents 10/10/10</p>
          </div>
          {isLoading && <MaterialGuideSkeleton />}
          {error && (
            <div className="mg-state" role="alert">
              <Info aria-hidden="true" />
              <strong>Couldn’t load this guide</strong>
              <span>Check your connection and try again.</span>
              <button type="button" onClick={retry}>
                <ArrowsClockwise aria-hidden="true" />
                Retry
              </button>
            </div>
          )}
          {guide && (
            <div className="mg-loaded-content">
              {(preview || detailNote) && (
                <div className="mg-notes" role="note">
                  <Info size={17} aria-hidden="true" />
                  <div>
                    {preview && <strong>{betaNote ?? "Prerelease data may change before release."}</strong>}
                    {detailNote && <p>{detailNote}</p>}
                  </div>
                </div>
              )}
              {hasItems ? (
                <div className="mg-groups">
                  {groups.map((group) => (
                    <ItemGroup key={group.key} group={group} guide={guide} />
                  ))}
                </div>
              ) : (
                <div className="mg-state">
                  <Package weight="duotone" aria-hidden="true" />
                  <strong>Materials are not available yet</strong>
                  <span>Check again after the next catalog update.</span>
                </div>
              )}
              {guide.sourceUrl && (
                <footer className="mg-footer">
                  <a href={guide.sourceUrl} target="_blank" rel="noreferrer">
                    Lunaris source <ArrowSquareOut size={13} aria-hidden="true" />
                  </a>
                </footer>
              )}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
