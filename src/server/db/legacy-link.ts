// A single conditional UPDATE avoids both partial moves and a race with the dry run.
export function legacyLink(source: string, subject: string, apply: boolean) {
  if (!/^(dev|access):[a-zA-Z0-9@+._:-]+$/.test(source) || !/^U[0-9a-f]{32}$/.test(subject))
    throw new Error("Expected an explicit dev: or access: account and LINE User ID.");
  const where = `subject='${subject}' AND user_id LIKE 'line:%' AND enabled=0 AND brief_time='08:00'
    AND EXISTS(SELECT 1 FROM users WHERE id='${source}')
    AND NOT EXISTS(SELECT 1 FROM line_accounts WHERE user_id='${source}')
    AND NOT EXISTS(SELECT 1 FROM queues WHERE user_id=line_accounts.user_id AND (item_ids!='[]' OR mode!='automatic'))
    AND NOT EXISTS(SELECT 1 FROM user_settings WHERE user_id=line_accounts.user_id AND
      (created_at!=updated_at OR world_level!=8 OR adventure_rank!=60 OR server_region!='Asia'
      OR server_time_zone!='Asia/Bangkok' OR display_time_zone!='Asia/Bangkok' OR resin_per_day!=180
      OR resin_cap!=200 OR weekly_discounted_claims!=3 OR remaining_discounted_claims!=3 OR enka_uid IS NOT NULL OR preferences!='{}'))
    ${[
      "character_plans",
      "owned_weapon_instances",
      "inventory",
      "daily_task_checks",
      "enka_previews",
      "brief_deliveries",
    ]
      .map((table) => `AND NOT EXISTS(SELECT 1 FROM ${table} WHERE user_id=line_accounts.user_id)`)
      .join(" ")}`;
  return apply
    ? `UPDATE line_accounts SET user_id='${source}' WHERE ${where} RETURNING 1 AS linked`
    : `SELECT (SELECT count(*) FROM character_plans WHERE user_id='${source}') AS plans,
         (SELECT count(*) FROM inventory WHERE user_id='${source}') AS inventory FROM line_accounts WHERE ${where}`;
}
