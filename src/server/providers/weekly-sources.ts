// The provider stores a drop ID as sourceId. Group the verified Lv. 70+ challenge
// rewards from https://genshin-db-api.vercel.app/api/v5/materials?query=Molten%20Moment
// (sources[0], checked by material ID in the 7.2 catalog) for one claim per boss.
const rewards = [
  ["stormterror", "Stormterror", 113003, 113004, 113005],
  ["boreas", "Wolf of the North", 113006, 113007, 113008],
  ["childe", "Childe", 113013, 113014, 113015],
  ["azhdaha", "Azhdaha", 113017, 113018, 113019],
  ["signora", "Signora", 113025, 113026, 113027],
  ["eternity", "Guardian of Eternity", 113032, 113033, 113034],
  ["shouki", "Shouki no Kami", 113041, 113042, 113043],
  ["apep", "Guardian of Apep's Oasis", 113046, 113047, 113048],
  ["narwhal", "All-Devouring Narwhal", 113054, 113055, 113056],
  ["knave", "The Knave", 113060, 113061, 113062],
  ["primal-fire", "Lord of Eroded Primal Fire", 113068, 113069, 113070],
  ["gate", "The Game Before the Gate", 113073, 113074, 113075],
  ["doctor", "The Doctor", 113081, 113082, 113083],
  ["dottore", "Il Dottore", 113087, 113088, 113089],
  // 7.3 challenge rewards, HoYoWiki entries 13935, 13936 and 13937.
  ["matrix", "Matrix of Eternally Transcendent Algorithms", 113094, 113095, 113096],
] as const;

const sources = new Map<string, string>(rewards.flatMap(([, boss, ...ids]) => ids.map((id) => [String(id), boss] as const)));
const artwork = new Map<string, string>(rewards.map(([slug, boss]) => [boss, `/assets/weekly/${slug}.webp`]));

// Old task receipts can contain the original drop ID or a provider alias.
export const weeklySource = (id: string, materialId: string) =>
  sources.get(materialId) ?? sources.get(id) ?? (materialId === "weekly-shogun" ? "Signora" : id);
export const weeklyArtwork = (sourceId: string) => artwork.get(sourceId) ?? null;
