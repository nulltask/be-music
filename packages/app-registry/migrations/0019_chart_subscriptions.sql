PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_catalog_generations` (
	`target_kind` text NOT NULL,
	`target_id` text NOT NULL,
	`generation` integer NOT NULL,
	`snapshot_key` text,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`target_kind`, `target_id`),
	CONSTRAINT "catalog_generations_kind_check" CHECK("__new_catalog_generations"."target_kind" in ('artist', 'team', 'track', 'bemuse', 'bemuse-artist', 'bemuse-team', 'package', 'bemuse-package', 'chart'))
);
--> statement-breakpoint
INSERT INTO `__new_catalog_generations`("target_kind", "target_id", "generation", "snapshot_key", "updated_at") SELECT "target_kind", "target_id", "generation", "snapshot_key", "updated_at" FROM `catalog_generations`;--> statement-breakpoint
DROP TABLE `catalog_generations`;--> statement-breakpoint
ALTER TABLE `__new_catalog_generations` RENAME TO `catalog_generations`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE TABLE `__new_subscriptions` (
	`account_sub` text NOT NULL,
	`target_kind` text NOT NULL,
	`target_id` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`account_sub`, `target_kind`, `target_id`),
	CONSTRAINT "subscriptions_kind_check" CHECK("__new_subscriptions"."target_kind" in ('artist', 'team', 'package', 'track', 'chart'))
);
--> statement-breakpoint
INSERT INTO `__new_subscriptions`("account_sub", "target_kind", "target_id", "created_at") SELECT "account_sub", "target_kind", "target_id", "created_at" FROM `subscriptions`;--> statement-breakpoint
DROP TABLE `subscriptions`;--> statement-breakpoint
ALTER TABLE `__new_subscriptions` RENAME TO `subscriptions`;