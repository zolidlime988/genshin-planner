-- Preserve all foreign keys and legacy values without rebuilding users.
ALTER TABLE users RENAME COLUMN email TO account_key;
CREATE TABLE `brief_deliveries` (
	`user_id` text NOT NULL,
	`day` text NOT NULL,
	`retry_key` text NOT NULL,
	`status` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	`retry_at` integer,
	`message` text,
	PRIMARY KEY(`user_id`, `day`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `brief_retry` ON `brief_deliveries` (`retry_at`);--> statement-breakpoint
CREATE TABLE `line_accounts` (
	`subject` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`display_name` text NOT NULL,
	`friend` integer DEFAULT 0 NOT NULL,
	`friend_at` integer DEFAULT 0 NOT NULL,
	`enabled` integer DEFAULT 0 NOT NULL,
	`brief_time` text DEFAULT '08:00' NOT NULL,
	`next_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `line_accounts_user_id_unique` ON `line_accounts` (`user_id`);--> statement-breakpoint
CREATE INDEX `brief_due` ON `line_accounts` (`next_at`);--> statement-breakpoint
CREATE TABLE `login_flows` (
	`state` text PRIMARY KEY NOT NULL,
	`nonce` text NOT NULL,
	`verifier` text NOT NULL,
	`destination` text NOT NULL,
	`expires` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`hash` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`expires` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `session_expiry` ON `sessions` (`expires`);
-- Recompute in the new display zone on the next dispatch. Consent is never imported.
CREATE TRIGGER reschedule_brief AFTER UPDATE OF display_time_zone ON user_settings
WHEN OLD.display_time_zone != NEW.display_time_zone
BEGIN
  UPDATE line_accounts SET next_at=-unixepoch()*1000 WHERE user_id=NEW.user_id AND enabled=1;
END;
