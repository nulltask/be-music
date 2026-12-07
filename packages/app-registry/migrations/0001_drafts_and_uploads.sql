CREATE TABLE `drafts` (
	`id` text PRIMARY KEY NOT NULL,
	`publisher_id` text NOT NULL,
	`distribution_id` text,
	`created_by_account_sub` text NOT NULL,
	`generation` integer DEFAULT 1 NOT NULL,
	`state` text DEFAULT 'DRAFT' NOT NULL,
	`config_json` text DEFAULT '{}' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`publisher_id`) REFERENCES `publishers`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "drafts_state_check" CHECK("drafts"."state" in ('DRAFT', 'UPLOADING', 'UPLOADED', 'SCANNING', 'NEEDS_FIX', 'SCANNED', 'PREPARING', 'READY', 'FAILED', 'CANCELLED', 'PUBLISHED', 'YANKED')),
	CONSTRAINT "drafts_generation_check" CHECK("drafts"."generation" >= 1)
);
--> statement-breakpoint
CREATE INDEX `drafts_publisher_idx` ON `drafts` (`publisher_id`,`updated_at`);--> statement-breakpoint
CREATE TABLE `jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`draft_id` text NOT NULL,
	`generation` integer NOT NULL,
	`kind` text NOT NULL,
	`state` text DEFAULT 'queued' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`workflow_id` text,
	`report_key` text,
	`progress_json` text DEFAULT '{}' NOT NULL,
	`lease_until` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`draft_id`) REFERENCES `drafts`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "jobs_kind_check" CHECK("jobs"."kind" in ('scan', 'prepare')),
	CONSTRAINT "jobs_state_check" CHECK("jobs"."state" in ('queued', 'running', 'succeeded', 'failed', 'cancelled'))
);
--> statement-breakpoint
CREATE INDEX `jobs_state_lease_idx` ON `jobs` (`state`,`lease_until`);--> statement-breakpoint
CREATE INDEX `jobs_draft_idx` ON `jobs` (`draft_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `upload_inventory` (
	`draft_id` text NOT NULL,
	`generation` integer NOT NULL,
	`path` text NOT NULL,
	`session_id` text NOT NULL,
	`expected_size` integer NOT NULL,
	PRIMARY KEY(`draft_id`, `generation`, `path`),
	FOREIGN KEY (`draft_id`) REFERENCES `drafts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`session_id`) REFERENCES `upload_sessions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `upload_parts` (
	`session_id` text NOT NULL,
	`part_number` integer NOT NULL,
	`etag` text NOT NULL,
	`size` integer NOT NULL,
	PRIMARY KEY(`session_id`, `part_number`),
	FOREIGN KEY (`session_id`) REFERENCES `upload_sessions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `upload_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`draft_id` text NOT NULL,
	`path` text NOT NULL,
	`path_key` text NOT NULL,
	`r2_key` text NOT NULL,
	`upload_id` text NOT NULL,
	`expected_size` integer NOT NULL,
	`state` text DEFAULT 'open' NOT NULL,
	`created_by_account_sub` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`draft_id`) REFERENCES `drafts`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "upload_sessions_state_check" CHECK("upload_sessions"."state" in ('open', 'completed', 'aborted')),
	CONSTRAINT "upload_sessions_size_check" CHECK("upload_sessions"."expected_size" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `upload_sessions_r2_key_unique` ON `upload_sessions` (`r2_key`);--> statement-breakpoint
CREATE INDEX `upload_sessions_draft_idx` ON `upload_sessions` (`draft_id`,`state`);--> statement-breakpoint
CREATE INDEX `upload_sessions_path_idx` ON `upload_sessions` (`draft_id`,`path_key`);--> statement-breakpoint
CREATE INDEX `upload_sessions_expiry_idx` ON `upload_sessions` (`state`,`expires_at`);