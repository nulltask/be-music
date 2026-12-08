CREATE TABLE `chart_identities` (
	`sha256` text PRIMARY KEY NOT NULL,
	`md5` text NOT NULL,
	`chart_fingerprint` text NOT NULL,
	`format` text NOT NULL,
	`title` text NOT NULL,
	`artist` text,
	`identified_by_account_sub` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `chart_identities_md5_idx` ON `chart_identities` (`md5`);