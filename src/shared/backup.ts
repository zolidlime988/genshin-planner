export const backupLimit = 8 * 1024 * 1024;
export type BackupCounts = { plans: number; inventory: number; weapons: number; checks: number; imports: number };
export type BackupReview = {
  accountId: string;
  revision: number;
  digest: string;
  current: BackupCounts;
  incoming: BackupCounts;
};
