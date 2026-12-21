import { assetUrlForKey } from "../../shared/assets";

// Offline baseline for existing saves only. Master sync discovers new bosses from
// live monster rewards without adding rows here. IDs and icons were verified with
// https://api.lunaris.moe/data/7.3.0/monsterlist.json.
// Keep the existing boss keys for claims. One icon and one claim cover three drops.
// The local WebPs are exact copies of /data/assets/monstericon/{icon}.webp on api.lunaris.moe.
// 29090201 is another Narwhal record with the same icon and no separate rewards.
const rewards = [
  [29010101, "UI_MonsterIcon_Dvalin", "Stormterror", 113003, 113004, 113005],
  [29020101, "UI_MonsterIcon_LupiBoreas", "Wolf of the North", 113006, 113007, 113008],
  [29030101, "UI_MonsterIcon_Tartaglia", "Childe", 113013, 113014, 113015],
  [29040101, "UI_MonsterIcon_Dahaka", "Azhdaha", 113017, 113018, 113019],
  [29050101, "UI_MonsterIcon_LaSignora", "Signora", 113025, 113026, 113027],
  [29060201, "UI_MonsterIcon_Shougun_Mitakenarukami", "Guardian of Eternity", 113032, 113033, 113034],
  [29070101, "UI_MonsterIcon_Nada", "Shouki no Kami", 113041, 113042, 113043],
  [29080101, "UI_MonsterIcon_Apep", "Guardian of Apep's Oasis", 113046, 113047, 113048],
  [29090101, "UI_MonsterIcon_Ptahur_Devourer", "All-Devouring Narwhal", 113054, 113055, 113056],
  [29100101, "UI_MonsterIcon_Nihil", "The Knave", 113060, 113061, 113062],
  [29110101, "UI_MonsterIcon_TheAbyssXiuhcoatl", "Lord of Eroded Primal Fire", 113068, 113069, 113070],
  [29122000, "UI_MonsterIcon_GiantChess", "The Game Before the Gate", 113073, 113074, 113075],
  [29130201, "UI_MonsterIcon_Dotorre_Moon", "The Doctor", 113081, 113082, 113083],
  [29150101, "UI_MonsterIcon_DrData", "Il Dottore", 113087, 113088, 113089],
  [29170101, "UI_MonsterIcon_Metatron", "Matrix of Eternally Transcendent Algorithms", 113094, 113095, 113096],
] as const;

export const weeklyMonsterIds = new Map<string, number>(rewards.map(([id, icon]) => [icon, id]));
const sources = new Map<string, string>(rewards.flatMap(([, , boss, ...ids]) => ids.map((id) => [String(id), boss] as const)));
const legacyNames = new Map<string, string>(rewards.map(([id, , boss]) => [`monster:${id}`, boss]));
const artwork = new Map<string, string>(rewards.map(([, icon, boss]) => [boss, assetUrlForKey(`monster/${icon}`)]));

// Old task receipts can contain the original drop ID or a provider alias.
export function weeklySource(id: string, materialId: string) {
  if (id.startsWith("monster:")) return legacyNames.get(id) ?? id;
  return sources.get(materialId) ?? sources.get(id) ?? (materialId === "weekly-shogun" ? "Signora" : id);
}
export const weeklyArtwork = (sourceId: string, icon?: string) =>
  icon ? assetUrlForKey(`monster/${icon}`) : artwork.get(sourceId) ?? null;
