CREATE TABLE `subscription_revisions` (
	`account_sub` text NOT NULL,
	`target_kind` text NOT NULL,
	`target_id` text NOT NULL,
	`revision` integer NOT NULL,
	PRIMARY KEY(`account_sub`, `target_kind`, `target_id`)
);
