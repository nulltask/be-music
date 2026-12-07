CREATE TABLE `difficulty_table_draft_entries` (
	`table_id` text NOT NULL,
	`position` integer NOT NULL,
	`md5` text NOT NULL,
	`sha256` text,
	`chart_fingerprint` text,
	`level` text NOT NULL,
	`title` text,
	`artist` text,
	`url` text,
	`url_diff` text,
	`comment` text,
	`release_id` text,
	PRIMARY KEY(`table_id`, `position`),
	FOREIGN KEY (`table_id`) REFERENCES `difficulty_tables`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`release_id`) REFERENCES `releases`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `difficulty_table_draft_entries_release_idx` ON `difficulty_table_draft_entries` (`release_id`);--> statement-breakpoint
CREATE TABLE `difficulty_table_drafts` (
	`table_id` text PRIMARY KEY NOT NULL,
	`generation` integer NOT NULL,
	`metadata_json` text NOT NULL,
	`updated_by_account_sub` text NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`table_id`) REFERENCES `difficulty_tables`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `difficulty_table_revisions` (
	`id` text PRIMARY KEY NOT NULL,
	`table_id` text NOT NULL,
	`revision` integer NOT NULL,
	`header_key` text NOT NULL,
	`data_key` text NOT NULL,
	`digest` text NOT NULL,
	`entry_count` integer NOT NULL,
	`published_by_account_sub` text NOT NULL,
	`published_at` integer NOT NULL,
	FOREIGN KEY (`table_id`) REFERENCES `difficulty_tables`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `difficulty_table_revisions_revision_idx` ON `difficulty_table_revisions` (`table_id`,`revision`);--> statement-breakpoint
CREATE TABLE `difficulty_tables` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_publisher_id` text NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`symbol` text NOT NULL,
	`visibility` text NOT NULL,
	`state` text DEFAULT 'draft' NOT NULL,
	`current_revision_id` text,
	`next_revision` integer DEFAULT 1 NOT NULL,
	`search_text` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`owner_publisher_id`) REFERENCES `publishers`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "difficulty_tables_visibility_check" CHECK("difficulty_tables"."visibility" in ('public', 'unlisted')),
	CONSTRAINT "difficulty_tables_state_check" CHECK("difficulty_tables"."state" in ('draft', 'published', 'yanked'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `difficulty_tables_slug_unique` ON `difficulty_tables` (`slug`);--> statement-breakpoint
CREATE INDEX `difficulty_tables_owner_idx` ON `difficulty_tables` (`owner_publisher_id`);