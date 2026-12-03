// The provider stores a drop ID as sourceId. Group the verified Lv. 70+ challenge
// rewards from https://genshin-db-api.vercel.app/api/v5/materials?query=Molten%20Moment
// (sources[0], checked by material ID in the 7.2 catalog) for one claim per boss.
const rewards = [
  ["Stormterror", 113003, 113004, 113005],
  ["Wolf of the North", 113006, 113007, 113008],
  ["Childe", 113013, 113014, 113015],
  ["Azhdaha", 113017, 113018, 113019],
  ["Signora", 113025, 113026, 113027],
  ["Guardian of Eternity", 113032, 113033, 113034],
  ["Shouki no Kami", 113041, 113042, 113043],
  ["Guardian of Apep's Oasis", 113046, 113047, 113048],
  ["All-Devouring Narwhal", 113054, 113055, 113056],
  ["The Knave", 113060, 113061, 113062],
  ["Lord of Eroded Primal Fire", 113068, 113069, 113070],
  ["The Game Before the Gate", 113073, 113074, 113075],
  ["The Doctor", 113081, 113082, 113083],
  ["Il Dottore", 113087, 113088, 113089],
] as const;

const sources = new Map<string, string>(rewards.flatMap(([boss, ...ids]) => ids.map((id) => [String(id), boss] as const)));
export const weeklySource = (id: string) => sources.get(id) ?? id;
