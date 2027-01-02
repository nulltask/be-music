CREATE TABLE `draft_quotas` (
	`account_sub` text PRIMARY KEY NOT NULL,
	`daily_limit` integer,
	`updated_at` integer NOT NULL,
	`updated_by_sub` text NOT NULL
);
