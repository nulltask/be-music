CREATE TABLE `compilation_draft_entries` (
	`compilation_id` text NOT NULL,
	`position` integer NOT NULL,
	`release_id` text NOT NULL,
	`selected_chart_ids_json` text,
	PRIMARY KEY(`compilation_id`, `position`),
	FOREIGN KEY (`compilation_id`) REFERENCES `compilations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`release_id`) REFERENCES `releases`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `compilation_draft_entries_release_unique` ON `compilation_draft_entries` (`compilation_id`,`release_id`);--> statement-breakpoint
CREATE TABLE `compilation_drafts` (
	`compilation_id` text PRIMARY KEY NOT NULL,
	`generation` integer NOT NULL,
	`metadata_json` text NOT NULL,
	`updated_by_account_sub` text NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`compilation_id`) REFERENCES `compilations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `compilation_editions` (
	`id` text PRIMARY KEY NOT NULL,
	`compilation_id` text NOT NULL,
	`revision` integer NOT NULL,
	`title` text NOT NULL,
	`digest` text NOT NULL,
	`published_by_account_sub` text NOT NULL,
	`published_at` integer NOT NULL,
	FOREIGN KEY (`compilation_id`) REFERENCES `compilations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `compilation_editions_revision_idx` ON `compilation_editions` (`compilation_id`,`revision`);--> statement-breakpoint
CREATE TABLE `compilation_entries` (
	`edition_id` text NOT NULL,
	`position` integer NOT NULL,
	`release_id` text NOT NULL,
	`selected_chart_ids_json` text,
	PRIMARY KEY(`edition_id`, `position`),
	FOREIGN KEY (`edition_id`) REFERENCES `compilation_editions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`release_id`) REFERENCES `releases`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `compilation_entries_release_unique` ON `compilation_entries` (`edition_id`,`release_id`);--> statement-breakpoint
CREATE INDEX `compilation_entries_release_idx` ON `compilation_entries` (`release_id`);--> statement-breakpoint
CREATE TABLE `compilations` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_publisher_id` text NOT NULL,
	`slug` text NOT NULL,
	`title` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`visibility` text NOT NULL,
	`state` text DEFAULT 'draft' NOT NULL,
	`current_edition_id` text,
	`next_revision` integer DEFAULT 1 NOT NULL,
	`search_text` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`owner_publisher_id`) REFERENCES `publishers`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "compilations_visibility_check" CHECK("compilations"."visibility" in ('public', 'unlisted')),
	CONSTRAINT "compilations_state_check" CHECK("compilations"."state" in ('draft', 'published', 'yanked'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `compilations_slug_unique` ON `compilations` (`slug`);--> statement-breakpoint
CREATE INDEX `compilations_owner_idx` ON `compilations` (`owner_publisher_id`);--> statement-breakpoint
CREATE TABLE `release_compilation_grants` (
	`release_id` text NOT NULL,
	`scope` text NOT NULL,
	`compilation_id` text NOT NULL,
	`granted_by_account_sub` text NOT NULL,
	`created_at` integer NOT NULL,
	`revoked_at` integer,
	PRIMARY KEY(`release_id`, `scope`, `compilation_id`),
	FOREIGN KEY (`release_id`) REFERENCES `releases`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "release_compilation_grants_scope_check" CHECK("release_compilation_grants"."scope" in ('public_compilations', 'specific_compilation')),
	CONSTRAINT "release_compilation_grants_target_check" CHECK(("release_compilation_grants"."scope" = 'public_compilations') = ("release_compilation_grants"."compilation_id" = ''))
);
--> statement-breakpoint
CREATE TABLE `subscriptions` (
	`account_sub` text NOT NULL,
	`target_kind` text NOT NULL,
	`target_id` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`account_sub`, `target_kind`, `target_id`),
	CONSTRAINT "subscriptions_kind_check" CHECK("subscriptions"."target_kind" in ('artist', 'organization', 'compilation', 'track'))
);
--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_catalog_generations` (
	`target_kind` text NOT NULL,
	`target_id` text NOT NULL,
	`generation` integer NOT NULL,
	`snapshot_key` text,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`target_kind`, `target_id`),
	CONSTRAINT "catalog_generations_kind_check" CHECK("__new_catalog_generations"."target_kind" in ('artist', 'organization', 'track', 'bemuse', 'bemuse-artist', 'bemuse-organization', 'compilation', 'bemuse-compilation'))
);
--> statement-breakpoint
INSERT INTO `__new_catalog_generations`("target_kind", "target_id", "generation", "snapshot_key", "updated_at") SELECT "target_kind", "target_id", "generation", "snapshot_key", "updated_at" FROM `catalog_generations`;--> statement-breakpoint
DROP TABLE `catalog_generations`;--> statement-breakpoint
ALTER TABLE `__new_catalog_generations` RENAME TO `catalog_generations`;--> statement-breakpoint
PRAGMA foreign_keys=ON;