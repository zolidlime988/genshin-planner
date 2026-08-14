export type AggregateRequirements = Readonly<Record<string, number>>;

export type PrereleaseVerification =
  | Readonly<{ status: "verified"; reconstructed: AggregateRequirements }>
  | Readonly<{ status: "unverified"; reconstructed: AggregateRequirements; blocker: string }>;

export function verifyPrereleaseAggregate(input: Readonly<{
  aggregate: AggregateRequirements;
  levels: readonly AggregateRequirements[];
}>): PrereleaseVerification {
  const reconstructed: Record<string, number> = {};
  for (const level of input.levels) {
    for (const [item, amount] of Object.entries(level)) reconstructed[item] = (reconstructed[item] ?? 0) + amount;
  }
  const fields = new Set([...Object.keys(input.aggregate), ...Object.keys(reconstructed)]);
  const mismatch = [...fields].sort().find((field) => (input.aggregate[field] ?? 0) !== (reconstructed[field] ?? 0));
  if (mismatch !== undefined) {
    return {
      status: "unverified",
      reconstructed,
      blocker: `Prerelease aggregate mismatch: ${mismatch} expected ${input.aggregate[mismatch] ?? 0}, reconstructed ${reconstructed[mismatch] ?? 0}`,
    };
  }
  return { status: "verified", reconstructed };
}
