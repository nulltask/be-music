CREATE TABLE `course_drafts` (
	`course_id` text PRIMARY KEY NOT NULL,
	`generation` integer NOT NULL,
	`definition_json` text NOT NULL,
	`updated_by_account_sub` text NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`course_id`) REFERENCES `courses`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `course_revisions` (
	`id` text PRIMARY KEY NOT NULL,
	`course_id` text NOT NULL,
	`revision` integer NOT NULL,
	`course_fingerprint` text NOT NULL,
	`definition_json` text NOT NULL,
	`published_by_account_sub` text NOT NULL,
	`published_at` integer NOT NULL,
	FOREIGN KEY (`course_id`) REFERENCES `courses`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `course_revisions_revision_idx` ON `course_revisions` (`course_id`,`revision`);--> statement-breakpoint
CREATE INDEX `course_revisions_fingerprint_idx` ON `course_revisions` (`course_fingerprint`);--> statement-breakpoint
CREATE TABLE `courses` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_publisher_id` text NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`visibility` text NOT NULL,
	`state` text DEFAULT 'draft' NOT NULL,
	`current_revision_id` text,
	`next_revision` integer DEFAULT 1 NOT NULL,
	`search_text` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`owner_publisher_id`) REFERENCES `publishers`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "courses_kind_check" CHECK("courses"."kind" in ('grade', 'expert', 'nonstop')),
	CONSTRAINT "courses_visibility_check" CHECK("courses"."visibility" in ('public', 'unlisted')),
	CONSTRAINT "courses_state_check" CHECK("courses"."state" in ('draft', 'published', 'yanked'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `courses_slug_unique` ON `courses` (`slug`);--> statement-breakpoint
CREATE INDEX `courses_owner_idx` ON `courses` (`owner_publisher_id`);