-- Reports take the category 'impersonation' (docs/registry-spec.md section 10.1). SQLite cannot change a CHECK, so the
-- table is built again. No other table refers to it, so its rows move to the new table before the old one is dropped.
CREATE TABLE `__new_reports` (
	`id` text PRIMARY KEY NOT NULL,
	`release_id` text NOT NULL,
	`reporter_sub` text,
	`category` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`evidence_key` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`release_id`) REFERENCES `releases`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "reports_category_check" CHECK("category" in ('rights', 'abuse', 'impersonation', 'malware', 'broken', 'other')),
	CONSTRAINT "reports_status_check" CHECK("status" in ('open', 'resolved', 'dismissed'))
);
--> statement-breakpoint
INSERT INTO `__new_reports`("id", "release_id", "reporter_sub", "category", "status", "evidence_key", "created_at") SELECT "id", "release_id", "reporter_sub", "category", "status", "evidence_key", "created_at" FROM `reports`;--> statement-breakpoint
DROP TABLE `reports`;--> statement-breakpoint
ALTER TABLE `__new_reports` RENAME TO `reports`;--> statement-breakpoint
CREATE INDEX `reports_status_idx` ON `reports` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `reports_release_idx` ON `reports` (`release_id`);
