-- Compilations become Packages (docs/registry-spec.md section 3.4): their tables, columns, indexes and every stored
-- value that names them. Catalog snapshots of Packages are cleared, so the next read builds them under their new key.
PRAGMA defer_foreign_keys = true;--> statement-breakpoint
CREATE TABLE `packages` (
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
	CONSTRAINT "packages_visibility_check" CHECK("packages"."visibility" in ('public', 'unlisted')),
	CONSTRAINT "packages_state_check" CHECK("packages"."state" in ('draft', 'published', 'yanked'))
);
--> statement-breakpoint
INSERT INTO `packages`(`id`, `owner_publisher_id`, `slug`, `title`, `description`, `visibility`, `state`, `current_edition_id`, `next_revision`, `search_text`, `created_at`, `updated_at`) SELECT `id`, `owner_publisher_id`, `slug`, `title`, `description`, `visibility`, `state`, `current_edition_id`, `next_revision`, `search_text`, `created_at`, `updated_at` FROM `compilations`;--> statement-breakpoint
CREATE TABLE `package_editions` (
	`id` text PRIMARY KEY NOT NULL,
	`package_id` text NOT NULL,
	`revision` integer NOT NULL,
	`title` text NOT NULL,
	`digest` text NOT NULL,
	`published_by_account_sub` text NOT NULL,
	`published_at` integer NOT NULL,
	FOREIGN KEY (`package_id`) REFERENCES `packages`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `package_editions`(`id`, `package_id`, `revision`, `title`, `digest`, `published_by_account_sub`, `published_at`) SELECT `id`, `compilation_id`, `revision`, `title`, `digest`, `published_by_account_sub`, `published_at` FROM `compilation_editions`;--> statement-breakpoint
CREATE TABLE `package_entries` (
	`edition_id` text NOT NULL,
	`position` integer NOT NULL,
	`release_id` text NOT NULL,
	`selected_chart_ids_json` text,
	PRIMARY KEY(`edition_id`, `position`),
	FOREIGN KEY (`edition_id`) REFERENCES `package_editions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`release_id`) REFERENCES `releases`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `package_entries`(`edition_id`, `position`, `release_id`, `selected_chart_ids_json`) SELECT `edition_id`, `position`, `release_id`, `selected_chart_ids_json` FROM `compilation_entries`;--> statement-breakpoint
CREATE TABLE `package_drafts` (
	`package_id` text PRIMARY KEY NOT NULL,
	`generation` integer NOT NULL,
	`metadata_json` text NOT NULL,
	`updated_by_account_sub` text NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`package_id`) REFERENCES `packages`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `package_drafts`(`package_id`, `generation`, `metadata_json`, `updated_by_account_sub`, `updated_at`) SELECT `compilation_id`, `generation`, `metadata_json`, `updated_by_account_sub`, `updated_at` FROM `compilation_drafts`;--> statement-breakpoint
CREATE TABLE `package_draft_entries` (
	`package_id` text NOT NULL,
	`position` integer NOT NULL,
	`release_id` text NOT NULL,
	`selected_chart_ids_json` text,
	PRIMARY KEY(`package_id`, `position`),
	FOREIGN KEY (`package_id`) REFERENCES `packages`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`release_id`) REFERENCES `releases`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `package_draft_entries`(`package_id`, `position`, `release_id`, `selected_chart_ids_json`) SELECT `compilation_id`, `position`, `release_id`, `selected_chart_ids_json` FROM `compilation_draft_entries`;--> statement-breakpoint
CREATE TABLE `release_package_grants` (
	`release_id` text NOT NULL,
	`scope` text NOT NULL,
	`package_id` text NOT NULL,
	`granted_by_account_sub` text NOT NULL,
	`created_at` integer NOT NULL,
	`revoked_at` integer,
	PRIMARY KEY(`release_id`, `scope`, `package_id`),
	FOREIGN KEY (`release_id`) REFERENCES `releases`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "release_package_grants_scope_check" CHECK("release_package_grants"."scope" in ('public_packages', 'specific_package')),
	CONSTRAINT "release_package_grants_target_check" CHECK(("release_package_grants"."scope" = 'public_packages') = ("release_package_grants"."package_id" = ''))
);
--> statement-breakpoint
INSERT INTO `release_package_grants`(`release_id`, `scope`, `package_id`, `granted_by_account_sub`, `created_at`, `revoked_at`) SELECT `release_id`, CASE `scope` WHEN 'public_compilations' THEN 'public_packages' WHEN 'specific_compilation' THEN 'specific_package' ELSE `scope` END, `compilation_id`, `granted_by_account_sub`, `created_at`, `revoked_at` FROM `release_compilation_grants`;--> statement-breakpoint
-- The drafts are copied aside and back into a table of the same name, as 0003 does with the publishers: the rows
-- that refer to a draft (jobs, releases, ...) find it again by its name, so the deferred foreign keys hold at commit.
CREATE TABLE `__old_drafts` AS SELECT * FROM `drafts`;--> statement-breakpoint
DROP TABLE `drafts`;--> statement-breakpoint
CREATE TABLE `drafts` (
	`id` text PRIMARY KEY NOT NULL,
	`publisher_id` text NOT NULL,
	`distribution_id` text,
	`package_id` text,
	`add_on_release_id` text,
	`add_on_review_generation` integer,
	`add_on_review` text,
	`created_by_account_sub` text NOT NULL,
	`generation` integer DEFAULT 1 NOT NULL,
	`state` text DEFAULT 'DRAFT' NOT NULL,
	`config_json` text DEFAULT '{}' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`publisher_id`) REFERENCES `publishers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`package_id`) REFERENCES `packages`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "drafts_state_check" CHECK("drafts"."state" in ('DRAFT', 'UPLOADING', 'UPLOADED', 'SCANNING', 'NEEDS_FIX', 'SCANNED', 'PREPARING', 'READY', 'FAILED', 'CANCELLED', 'PUBLISHED', 'YANKED')),
	CONSTRAINT "drafts_generation_check" CHECK("drafts"."generation" >= 1)
);
--> statement-breakpoint
INSERT INTO `drafts`(`id`, `publisher_id`, `distribution_id`, `package_id`, `add_on_release_id`, `add_on_review_generation`, `add_on_review`, `created_by_account_sub`, `generation`, `state`, `config_json`, `created_at`, `updated_at`) SELECT `id`, `publisher_id`, `distribution_id`, `compilation_id`, `add_on_release_id`, `add_on_review_generation`, `add_on_review`, `created_by_account_sub`, `generation`, `state`, `config_json`, `created_at`, `updated_at` FROM `__old_drafts`;--> statement-breakpoint
DROP TABLE `__old_drafts`;--> statement-breakpoint
CREATE INDEX `drafts_publisher_idx` ON `drafts` (`publisher_id`,`updated_at`);--> statement-breakpoint
CREATE INDEX `drafts_creator_idx` ON `drafts` (`created_by_account_sub`,`created_at`);--> statement-breakpoint
CREATE INDEX `drafts_package_idx` ON `drafts` (`package_id`);--> statement-breakpoint
CREATE INDEX `drafts_add_on_release_idx` ON `drafts` (`add_on_release_id`);--> statement-breakpoint
DROP TABLE `compilation_draft_entries`;--> statement-breakpoint
DROP TABLE `compilation_drafts`;--> statement-breakpoint
DROP TABLE `compilation_entries`;--> statement-breakpoint
DROP TABLE `compilation_editions`;--> statement-breakpoint
DROP TABLE `release_compilation_grants`;--> statement-breakpoint
DROP TABLE `compilations`;--> statement-breakpoint
CREATE UNIQUE INDEX `packages_slug_unique` ON `packages` (`slug`);--> statement-breakpoint
CREATE INDEX `packages_owner_idx` ON `packages` (`owner_publisher_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `package_editions_revision_idx` ON `package_editions` (`package_id`,`revision`);--> statement-breakpoint
CREATE UNIQUE INDEX `package_entries_release_unique` ON `package_entries` (`edition_id`,`release_id`);--> statement-breakpoint
CREATE INDEX `package_entries_release_idx` ON `package_entries` (`release_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `package_draft_entries_release_unique` ON `package_draft_entries` (`package_id`,`release_id`);--> statement-breakpoint
CREATE TABLE `__new_subscriptions` (
	`account_sub` text NOT NULL,
	`target_kind` text NOT NULL,
	`target_id` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`account_sub`, `target_kind`, `target_id`),
	CONSTRAINT "subscriptions_kind_check" CHECK("__new_subscriptions"."target_kind" in ('artist', 'team', 'package', 'track'))
);
--> statement-breakpoint
INSERT INTO `__new_subscriptions`(`account_sub`, `target_kind`, `target_id`, `created_at`) SELECT `account_sub`, CASE `target_kind` WHEN 'compilation' THEN 'package' ELSE `target_kind` END, `target_id`, `created_at` FROM `subscriptions`;--> statement-breakpoint
DROP TABLE `subscriptions`;--> statement-breakpoint
ALTER TABLE `__new_subscriptions` RENAME TO `subscriptions`;--> statement-breakpoint
CREATE TABLE `__new_catalog_generations` (
	`target_kind` text NOT NULL,
	`target_id` text NOT NULL,
	`generation` integer NOT NULL,
	`snapshot_key` text,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`target_kind`, `target_id`),
	CONSTRAINT "catalog_generations_kind_check" CHECK("__new_catalog_generations"."target_kind" in ('artist', 'team', 'track', 'bemuse', 'bemuse-artist', 'bemuse-team', 'package', 'bemuse-package'))
);
--> statement-breakpoint
INSERT INTO `__new_catalog_generations`(`target_kind`, `target_id`, `generation`, `snapshot_key`, `updated_at`) SELECT CASE `target_kind` WHEN 'compilation' THEN 'package' WHEN 'bemuse-compilation' THEN 'bemuse-package' ELSE `target_kind` END, `target_id`, `generation`, CASE WHEN `target_kind` IN ('compilation', 'bemuse-compilation') THEN NULL ELSE `snapshot_key` END, `updated_at` FROM `catalog_generations`;--> statement-breakpoint
DROP TABLE `catalog_generations`;--> statement-breakpoint
ALTER TABLE `__new_catalog_generations` RENAME TO `catalog_generations`;--> statement-breakpoint
UPDATE `outbox` SET `event_type` = 'package.' || substr(`event_type`, length('compilation.') + 1) WHERE `event_type` LIKE 'compilation.%';--> statement-breakpoint
UPDATE `outbox` SET `payload_json` = replace(`payload_json`, '"compilationId"', '"packageId"') WHERE `payload_json` LIKE '%"compilationId"%';--> statement-breakpoint
UPDATE `audit_events` SET `action` = replace(`action`, 'compilation', 'package') WHERE `action` LIKE '%compilation%';--> statement-breakpoint
UPDATE `audit_events` SET `detail_json` = replace(replace(replace(`detail_json`, '"compilationId"', '"packageId"'), '"public_compilations"', '"public_packages"'), '"specific_compilation"', '"specific_package"') WHERE `detail_json` LIKE '%compilation%';
