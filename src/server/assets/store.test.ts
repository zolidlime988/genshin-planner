import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { assetKeyFromUrl, materialLocalAssetUrl, remoteCandidatesForAsset, toLocalAssetUrl } from "../../shared/assets";
import { lunarisFeed, syncTestDB } from "../../test/master-sync-fixtures";
import { claimRun, syncHistory } from "../master-sync/runs";
import { runMasterSync } from "../master-sync/runner";
import { weeklyArtwork, weeklyMonsterIds, weeklySource } from "../providers/weekly-sources";
import { memoryAssetStore, serveAssetResponse } from "./store";

describe("same-origin asset mapping and serving", () => {
  it("normalizes provider image URLs to canonical same-origin /api/assets paths and never leaks external URLs", () => {
    expect(assetKeyFromUrl("https://api.lunaris.moe/data/assets/avataricon/UI_AvatarIcon_Shenhe.webp")).toBe("avatar/UI_AvatarIcon_Shenhe");
    expect(assetKeyFromUrl("https://api.lunaris.moe/data/assets/gachaimg/UI_Gacha_AvatarImg_Anastasya.webp")).toBe("splash/UI_Gacha_AvatarImg_Anastasya");
    expect(assetKeyFromUrl("https://api.lunaris.moe/data/assets/weaponicon/UI_EquipIcon_Pole_Santika.webp")).toBe("weapon/UI_EquipIcon_Pole_Santika");
    expect(assetKeyFromUrl("https://enka.network/ui/UI_ItemIcon_202.png")).toBe("item/UI_ItemIcon_202");
    expect(assetKeyFromUrl("https://api.lunaris.moe/data/assets/items/UI_ItemIcon_202.webp")).toBe("item/UI_ItemIcon_202");
    expect(assetKeyFromUrl("https://static.nanoka.cc/assets/gi/UI_ItemIcon_104003.webp")).toBe("item/UI_ItemIcon_104003");

    expect(toLocalAssetUrl("https://api.lunaris.moe/data/assets/avataricon/UI_AvatarIcon_Shenhe.webp")).toBe("/api/assets/avatar/UI_AvatarIcon_Shenhe");
    expect(toLocalAssetUrl("https://unknown.example.com/image.png")).toBeNull();
    expect(toLocalAssetUrl("/assets/resin-runway-mark.webp")).toBe("/assets/resin-runway-mark.webp");

    expect(materialLocalAssetUrl(null, "character-xp")).toBe("/api/assets/item/UI_ItemIcon_104003");
    expect(materialLocalAssetUrl("https://enka.network/ui/UI_ItemIcon_113075.png", "113075")).toBe("/api/assets/item/UI_ItemIcon_113075");
  });

  it("provides server-side fallback candidates for item icons in priority order", () => {
    expect(remoteCandidatesForAsset("item/UI_ItemIcon_202")).toEqual([
      "https://api.lunaris.moe/data/assets/items/UI_ItemIcon_202.webp",
      "https://enka.network/ui/UI_ItemIcon_202.png",
      "https://static.nanoka.cc/assets/gi/UI_ItemIcon_202.webp",
    ]);
  });

  it("pairs weekly rewards with the correct Lunaris monster, keeping the two Doctors distinct", () => {
    expect(weeklyArtwork(weeklySource("113095", "113095"))).toBe("/api/assets/monster/UI_MonsterIcon_Metatron");
    expect(weeklyArtwork(weeklySource("113082", "113082"))).toBe("/api/assets/monster/UI_MonsterIcon_Dotorre_Moon");
    expect(weeklyArtwork(weeklySource("113088", "113088"))).toBe("/api/assets/monster/UI_MonsterIcon_DrData");
    expect(weeklyMonsterIds.get("UI_MonsterIcon_Ptahur_Devourer")).toBe(29090101);
    expect(weeklyArtwork("Unknown")).toBeNull();
  });

  it("serves the bundled game icons before the first sync and uses R2 once populated", async () => {
    const store = memoryAssetStore();
    expect(weeklyMonsterIds.size).toBe(15);
    for (const [icon, id] of weeklyMonsterIds) {
      const key = `monster/${icon}`;
      const upstream = `https://api.lunaris.moe/data/assets/monstericon/${icon}.webp`;
      expect(remoteCandidatesForAsset(key)).toEqual([upstream]);
      expect(assetKeyFromUrl(upstream)).toBe(key);
      expect(toLocalAssetUrl(upstream)).toBe(`/api/assets/${key}`);
      const request = new Request(`https://app.test/api/assets/${key}`);
      const response = await serveAssetResponse(request, store, "monster", icon);
      expect(response.status).toBe(302);
      expect(response.headers.get("location")).toBe(`/assets/weekly/${id}.webp`);
      const file = readFileSync(`public/assets/weekly/${id}.webp`);
      expect(String.fromCharCode(...file.subarray(8, 12))).toBe("WEBP");
      await store.put(key, Uint8Array.from(file).buffer, "image/webp");
      const synced = await serveAssetResponse(request, store, "monster", icon);
      expect(synced.status).toBe(200);
      expect(synced.headers.get("content-type")).toBe("image/webp");
    }
    const missing = await serveAssetResponse(new Request("https://app.test"), store, "monster", "Unknown");
    expect(missing.status).toBe(404);
  });

  it("serves stored assets with immutable cache headers, ETag revalidation, and strict key validation", async () => {
    const bytes = new Uint8Array([0x52, 0x49, 0x46, 0x46]).buffer;
    const store = memoryAssetStore({ "avatar/UI_AvatarIcon_Shenhe": { body: bytes, contentType: "image/webp" } });

    const ok = await serveAssetResponse(new Request("https://app.test/api/assets/avatar/UI_AvatarIcon_Shenhe"), store, "avatar", "UI_AvatarIcon_Shenhe");
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("image/webp");
    expect(ok.headers.get("cache-control")).toContain("immutable");
    const etag = ok.headers.get("etag");
    expect(etag).toBeTruthy();

    const notModified = await serveAssetResponse(
      new Request("https://app.test/api/assets/avatar/UI_AvatarIcon_Shenhe", { headers: { "if-none-match": etag! } }),
      store,
      "avatar",
      "UI_AvatarIcon_Shenhe",
    );
    expect(notModified.status).toBe(304);

    const missing = await serveAssetResponse(new Request("https://app.test/api/assets/avatar/Missing"), store, "avatar", "Missing");
    expect(missing.status).toBe(404);

    const invalid = await serveAssetResponse(new Request("https://app.test/api/assets/bad/.."), store, "bad", "..");
    expect(invalid.status).toBe(400);
  });
});

describe("master sync artwork mirroring", () => {
  it("syncs catalog, splash, weapon, material, and virtual artwork into AssetStore and backfills missing assets when manifest is unchanged", async () => {
    const { db, sqlite } = syncTestDB();
    const feed = lunarisFeed();
    const assets = memoryAssetStore();
    const imageRequests: string[] = [];
    const sampleWebp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x01, 0x02, 0x03, 0x04]).buffer;

    const fetcher: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (/\.(?:webp|png)(?:[?#]|$)/i.test(url)) {
        imageRequests.push(url);
        // Simulate Lunaris 404 on Mora icon so server-side fallback to Enka PNG is verified.
        if (url === "https://api.lunaris.moe/data/assets/items/UI_ItemIcon_202.webp") {
          return new Response(null, { status: 404 });
        }
        return new Response(sampleWebp, {
          status: 200,
          headers: { "content-type": url.endsWith(".png") ? "image/png" : "image/webp" },
        });
      }
      const upstream = await feed.fetcher(url, init);
      if (!upstream.ok || !url.includes("api.lunaris.moe")) return upstream;
      const body = await upstream.json<Record<string, unknown>>();
      if (url.endsWith("charlist.json") && body["10000001"] && typeof body["10000001"] === "object") {
        (body["10000001"] as Record<string, unknown>).icon = "UI_AvatarIcon_Stable";
        return Response.json(body);
      }
      if (url.endsWith("weaponlist.json") && body["11001"] && typeof body["11001"] === "object") {
        (body["11001"] as Record<string, unknown>).icon = "UI_EquipIcon_Sword_Stable";
        return Response.json(body);
      }
      if (url.includes("/char/10000001.json")) {
        body.icons = { forward: "UI_AvatarIcon_Stable" };
        return Response.json(body);
      }
      return Response.json(body, { headers: upstream.headers });
    };

    const run = async () => {
      const { run: claimed } = await claimRun(db, "manual", "settings");
      await runMasterSync(db, claimed.id, { fetcher, assets });
      return (await syncHistory(db)).runs.find((entry) => entry.id === claimed.id)!;
    };

    const first = await run();
    expect(first.status).toBe("succeeded");
    expect(first.result).toBe("updated");
    expect(first.summary).toContainEqual(expect.objectContaining({ category: "Assets", action: "added" }));

    const storedKeys = await assets.listKeys();
    expect(storedKeys.has("avatar/UI_AvatarIcon_Stable")).toBe(true);
    expect(storedKeys.has("splash/UI_Gacha_AvatarImg_Stable")).toBe(true);
    expect(storedKeys.has("weapon/UI_EquipIcon_Sword_Stable")).toBe(true);
    expect([...storedKeys].filter((key) => key.startsWith("monster/"))).toHaveLength(15);
    expect(storedKeys.has("monster/UI_MonsterIcon_Metatron")).toBe(true);
    expect(storedKeys.has("item/UI_ItemIcon_202")).toBe(true);
    expect(storedKeys.has("item/UI_ItemIcon_104003")).toBe(true);
    expect((await assets.get("item/UI_ItemIcon_202"))?.contentType).toBe("image/png");

    // Re-running with unchanged manifest and complete R2 does zero image downloads.
    imageRequests.length = 0;
    const second = await run();
    expect(second.result).toBe("unchanged");
    expect(imageRequests).toHaveLength(0);

    // If an image is missing in R2 while the manifest is unchanged, sync backfills it cleanly.
    const partialAssets = memoryAssetStore();
    for (const key of storedKeys) {
      if (key === "splash/UI_Gacha_AvatarImg_Stable") continue;
      const existing = await assets.get(key);
      if (existing) await partialAssets.put(key, existing.body as ArrayBuffer, existing.contentType);
    }
    imageRequests.length = 0;
    const { run: backfillClaim } = await claimRun(db, "manual", "settings");
    await runMasterSync(db, backfillClaim.id, { fetcher, assets: partialAssets });
    const backfill = (await syncHistory(db)).runs.find((entry) => entry.id === backfillClaim.id)!;
    expect(backfill.result).toBe("updated");
    expect(backfill.summary).toEqual([
      { category: "Assets", action: "added", count: 1, examples: ["splash/UI_Gacha_AvatarImg_Stable"] },
    ]);
    expect((await partialAssets.listKeys()).has("splash/UI_Gacha_AvatarImg_Stable")).toBe(true);
    expect(imageRequests).toEqual(["https://api.lunaris.moe/data/assets/gachaimg/UI_Gacha_AvatarImg_Stable.webp"]);

    sqlite.close();
  });
});
