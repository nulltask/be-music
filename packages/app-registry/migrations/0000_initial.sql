CREATE TABLE `artists` (
	`publisher_id` text PRIMARY KEY NOT NULL,
	`account_sub` text NOT NULL,
	`bio` text DEFAULT '' NOT NULL,
	`links_json` text DEFAULT '[]' NOT NULL,
	FOREIGN KEY (`publisher_id`) REFERENCES `publishers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `artists_account_sub_unique` ON `artists` (`account_sub`);--> statement-breakpoint
CREATE TABLE `audit_events` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_sub` text NOT NULL,
	`publisher_id` text,
	`action` text NOT NULL,
	`target_id` text NOT NULL,
	`request_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`detail_json` text DEFAULT '{}' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `audit_events_target_idx` ON `audit_events` (`target_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `idempotency_keys` (
	`actor_sub` text NOT NULL,
	`operation` text NOT NULL,
	`key` text NOT NULL,
	`request_digest` text NOT NULL,
	`status` integer NOT NULL,
	`result_json` text NOT NULL,
	`expires_at` integer NOT NULL,
	PRIMARY KEY(`actor_sub`, `operation`, `key`)
);
--> statement-breakpoint
CREATE TABLE `organization_invitations` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`invitee_account_sub` text NOT NULL,
	`role` text NOT NULL,
	`token_hash` text NOT NULL,
	`invited_by_account_sub` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`publisher_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "organization_invitations_role_check" CHECK("organization_invitations"."role" in ('owner', 'admin', 'editor')),
	CONSTRAINT "organization_invitations_status_check" CHECK("organization_invitations"."status" in ('pending', 'accepted', 'revoked'))
);
--> statement-breakpoint
CREATE INDEX `organization_invitations_organization_idx` ON `organization_invitations` (`organization_id`,`status`);--> statement-breakpoint
CREATE INDEX `organization_invitations_invitee_idx` ON `organization_invitations` (`invitee_account_sub`,`status`);--> statement-breakpoint
CREATE TABLE `organization_members` (
	`organization_id` text NOT NULL,
	`account_sub` text NOT NULL,
	`role` text NOT NULL,
	`joined_at` integer NOT NULL,
	PRIMARY KEY(`organization_id`, `account_sub`),
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`publisher_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "organization_members_role_check" CHECK("organization_members"."role" in ('owner', 'admin', 'editor'))
);
--> statement-breakpoint
CREATE INDEX `organization_members_account_sub_idx` ON `organization_members` (`account_sub`);--> statement-breakpoint
CREATE TABLE `organizations` (
	`publisher_id` text PRIMARY KEY NOT NULL,
	`created_by_account_sub` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`publisher_id`) REFERENCES `publishers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `publishers` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`slug` text NOT NULL,
	`display_name` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "publishers_kind_check" CHECK("publishers"."kind" in ('artist', 'organization')),
	CONSTRAINT "publishers_status_check" CHECK("publishers"."status" in ('active', 'suspended'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `publishers_kind_slug_unique` ON `publishers` (`kind`,`slug`);