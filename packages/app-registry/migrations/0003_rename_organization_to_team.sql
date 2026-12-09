PRAGMA defer_foreign_keys = true;--> statement-breakpoint
CREATE TABLE `__old_publishers` AS SELECT * FROM `publishers`;--> statement-breakpoint
DROP TABLE `publishers`;--> statement-breakpoint
CREATE TABLE `publishers` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`slug` text NOT NULL,
	`display_name` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "publishers_kind_check" CHECK("publishers"."kind" in ('artist', 'team')),
	CONSTRAINT "publishers_status_check" CHECK("publishers"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
INSERT INTO `publishers`(`id`, `kind`, `slug`, `display_name`, `status`, `created_at`, `updated_at`) SELECT `id`, CASE `kind` WHEN 'organization' THEN 'team' ELSE `kind` END, `slug`, `display_name`, `status`, `created_at`, `updated_at` FROM `__old_publishers`;--> statement-breakpoint
DROP TABLE `__old_publishers`;--> statement-breakpoint
CREATE UNIQUE INDEX `publishers_kind_slug_unique` ON `publishers` (`kind`,`slug`);--> statement-breakpoint
CREATE TABLE `teams` (
	`publisher_id` text PRIMARY KEY NOT NULL,
	`created_by_account_sub` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`publisher_id`) REFERENCES `publishers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `teams`(`publisher_id`, `created_by_account_sub`, `created_at`) SELECT `publisher_id`, `created_by_account_sub`, `created_at` FROM `organizations`;--> statement-breakpoint
CREATE TABLE `team_members` (
	`team_id` text NOT NULL,
	`account_sub` text NOT NULL,
	`role` text NOT NULL,
	`joined_at` integer NOT NULL,
	PRIMARY KEY(`team_id`, `account_sub`),
	FOREIGN KEY (`team_id`) REFERENCES `teams`(`publisher_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "team_members_role_check" CHECK("team_members"."role" in ('owner', 'admin', 'editor'))
);
--> statement-breakpoint
INSERT INTO `team_members`(`team_id`, `account_sub`, `role`, `joined_at`) SELECT `organization_id`, `account_sub`, `role`, `joined_at` FROM `organization_members`;--> statement-breakpoint
CREATE TABLE `team_invitations` (
	`id` text PRIMARY KEY NOT NULL,
	`team_id` text NOT NULL,
	`invitee_account_sub` text NOT NULL,
	`role` text NOT NULL,
	`token_hash` text NOT NULL,
	`invited_by_account_sub` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	FOREIGN KEY (`team_id`) REFERENCES `teams`(`publisher_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "team_invitations_role_check" CHECK("team_invitations"."role" in ('owner', 'admin', 'editor')),
	CONSTRAINT "team_invitations_status_check" CHECK("team_invitations"."status" in ('pending', 'accepted', 'revoked'))
);
--> statement-breakpoint
INSERT INTO `team_invitations`(`id`, `team_id`, `invitee_account_sub`, `role`, `token_hash`, `invited_by_account_sub`, `created_at`, `expires_at`, `status`) SELECT `id`, `organization_id`, `invitee_account_sub`, `role`, `token_hash`, `invited_by_account_sub`, `created_at`, `expires_at`, `status` FROM `organization_invitations`;--> statement-breakpoint
DROP TABLE `organization_invitations`;--> statement-breakpoint
DROP TABLE `organization_members`;--> statement-breakpoint
DROP TABLE `organizations`;--> statement-breakpoint
CREATE INDEX `team_members_account_sub_idx` ON `team_members` (`account_sub`);--> statement-breakpoint
CREATE INDEX `team_invitations_team_idx` ON `team_invitations` (`team_id`,`status`);--> statement-breakpoint
CREATE INDEX `team_invitations_invitee_idx` ON `team_invitations` (`invitee_account_sub`,`status`);--> statement-breakpoint
CREATE TABLE `__new_catalog_generations` (
	`target_kind` text NOT NULL,
	`target_id` text NOT NULL,
	`generation` integer NOT NULL,
	`snapshot_key` text,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`target_kind`, `target_id`),
	CONSTRAINT "catalog_generations_kind_check" CHECK("__new_catalog_generations"."target_kind" in ('artist', 'team', 'track', 'bemuse', 'bemuse-artist', 'bemuse-team', 'compilation', 'bemuse-compilation'))
);
--> statement-breakpoint
INSERT INTO `__new_catalog_generations`(`target_kind`, `target_id`, `generation`, `snapshot_key`, `updated_at`) SELECT CASE `target_kind` WHEN 'organization' THEN 'team' WHEN 'bemuse-organization' THEN 'bemuse-team' ELSE `target_kind` END, `target_id`, `generation` + 1, NULL, `updated_at` FROM `catalog_generations`;--> statement-breakpoint
DROP TABLE `catalog_generations`;--> statement-breakpoint
ALTER TABLE `__new_catalog_generations` RENAME TO `catalog_generations`;--> statement-breakpoint
CREATE TABLE `__new_subscriptions` (
	`account_sub` text NOT NULL,
	`target_kind` text NOT NULL,
	`target_id` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`account_sub`, `target_kind`, `target_id`),
	CONSTRAINT "subscriptions_kind_check" CHECK("__new_subscriptions"."target_kind" in ('artist', 'team', 'compilation', 'track'))
);
--> statement-breakpoint
INSERT INTO `__new_subscriptions`(`account_sub`, `target_kind`, `target_id`, `created_at`) SELECT `account_sub`, CASE `target_kind` WHEN 'organization' THEN 'team' ELSE `target_kind` END, `target_id`, `created_at` FROM `subscriptions`;--> statement-breakpoint
DROP TABLE `subscriptions`;--> statement-breakpoint
ALTER TABLE `__new_subscriptions` RENAME TO `subscriptions`;
