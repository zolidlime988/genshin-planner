const quote = (value: string): string => `'${value.replaceAll("'", "''")}'`;

/**
 * A staging snapshot is only authoritative for records it actually verified.
 * Keeping older active requirements for a fetched-but-unverified character
 * would silently estimate from stale provider data, so deactivate them in the
 * same activation transaction.
 */
export const deactivateUnverifiedRequirementsSql = (
  entityKind: "character" | "weapon",
  fetchedStableCharacterIds: readonly string[],
  verifiedCharacterIds: readonly string[],
  timestamp: string,
): string => {
  if (fetchedStableCharacterIds.length === 0) return "";
  const fetched = fetchedStableCharacterIds.map(quote).join(",");
  const verified = verifiedCharacterIds.length === 0 ? "NULL" : verifiedCharacterIds.map(quote).join(",");
  return `UPDATE requirement_sets SET active=0,updated_at=${quote(timestamp)} WHERE entity_kind='${entityKind}' AND active=1 AND entity_id IN (${fetched}) AND entity_id NOT IN (${verified});`;
};

export const deactivateUnverifiedCharacterRequirementsSql = (
  fetchedStableCharacterIds: readonly string[],
  verifiedCharacterIds: readonly string[],
  timestamp: string,
): string => deactivateUnverifiedRequirementsSql("character", fetchedStableCharacterIds, verifiedCharacterIds, timestamp);
