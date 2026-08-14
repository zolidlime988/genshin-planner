import { z } from "zod";

const costSchema = z.object({ id: z.union([z.string(), z.number()]).transform(String), name: z.string().min(1), count: z.number().finite().nonnegative() });
const characterSchema = z.object({ id: z.union([z.string(), z.number()]), name: z.string(), version: z.string().optional(), costs: z.record(z.string(), z.array(costSchema)).default({}), images: z.object({ filename_icon: z.string().optional() }).default({}) }).passthrough();
const materialSchema = z.object({
  id: z.union([z.string(), z.number()]), name: z.string().min(1),
  dropDomainName: z.string().optional(), daysOfWeek: z.array(z.string()).default([]),
}).passthrough();
export type GenshinDbCharacter = Readonly<{ id: string; name: string; version: string | null; icon: string | null; costs: Readonly<Record<string, readonly Readonly<{ id: string; name: string; count: number }>[]>> }>;
export type GenshinDbMaterial = Readonly<{ id: string; name: string; dropDomainName: string | null; weekdays: readonly number[] }>;

/** Injectable adapter for v5's `/characters?query=` payload; absent data is an explicit placeholder. */
export function normalizeGenshinDbCharacter(input: unknown): GenshinDbCharacter {
  const row = z.union([characterSchema, z.array(characterSchema).min(1).transform((rows) => rows[0]!)]).parse(input);
  return { id: String(row.id), name: row.name, version: row.version ?? null, icon: row.images.filename_icon ?? null, costs: row.costs };
}
export async function fetchGenshinDbCharacter(fetcher: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>, name: string, baseUrl = "https://genshin-db-api.vercel.app/api/v5"): Promise<GenshinDbCharacter> {
  const response = await fetcher(`${baseUrl}/characters?query=${encodeURIComponent(name)}`, { headers: { "user-agent": "ResinRunway/1.0 (+provider sync)" } });
  if (!response.ok) throw new Error(`genshin-db character request failed with ${response.status}`);
  return normalizeGenshinDbCharacter(await response.json());
}

const weekdayByName: Readonly<Record<string, number>> = { Sunday: 0, Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Friday: 5, Saturday: 6 };

export function normalizeGenshinDbMaterial(input: unknown): GenshinDbMaterial {
  const row = z.union([materialSchema, z.array(materialSchema).min(1).transform((rows) => rows[0]!)]).parse(input);
  return {
    id: String(row.id),
    name: row.name,
    dropDomainName: row.dropDomainName ?? null,
    weekdays: row.daysOfWeek.flatMap((day) => weekdayByName[day] === undefined ? [] : [weekdayByName[day]]),
  };
}

export async function fetchGenshinDbMaterial(fetcher: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>, name: string, baseUrl = "https://genshin-db-api.vercel.app/api/v5"): Promise<GenshinDbMaterial> {
  const response = await fetcher(`${baseUrl}/materials?query=${encodeURIComponent(name)}`, { headers: { "user-agent": "ResinRunway/1.0 (+provider sync)" } });
  if (!response.ok) throw new Error(`genshin-db material request failed with ${response.status}`);
  return normalizeGenshinDbMaterial(await response.json());
}
export const fallbackRequirementMetadata = (reason: string) => ({ placeholder: true, verification: `fallback: ${reason}` });
