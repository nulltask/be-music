-- A job takes the kind 'permissions' (docs/registry-spec.md section 10.1). SQLite cannot change a CHECK, so the table is
-- built again. No other table refers to it, so its rows move to the new table before the old one is dropped.
CREATE TABLE `__new_jobs` (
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
	`retry_at` integer,
	`deferrals` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`draft_id`) REFERENCES `drafts`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "jobs_kind_check" CHECK("kind" in ('scan', 'prepare', 'permissions')),
	CONSTRAINT "jobs_state_check" CHECK("state" in ('queued', 'running', 'succeeded', 'failed', 'cancelled'))
);
--> statement-breakpoint
INSERT INTO `__new_jobs`("id", "draft_id", "generation", "kind", "state", "attempts", "workflow_id", "report_key", "progress_json", "lease_until", "retry_at", "deferrals", "created_at", "updated_at") SELECT "id", "draft_id", "generation", "kind", "state", "attempts", "workflow_id", "report_key", "progress_json", "lease_until", "retry_at", "deferrals", "created_at", "updated_at" FROM `jobs`;--> statement-breakpoint
DROP TABLE `jobs`;--> statement-breakpoint
ALTER TABLE `__new_jobs` RENAME TO `jobs`;--> statement-breakpoint
CREATE INDEX `jobs_state_lease_idx` ON `jobs` (`state`,`lease_until`);--> statement-breakpoint
CREATE INDEX `jobs_draft_idx` ON `jobs` (`draft_id`,`created_at`);
