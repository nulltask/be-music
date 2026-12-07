CREATE TABLE `blobs` (
	`sha256` text PRIMARY KEY NOT NULL,
	`size` integer NOT NULL,
	`r2_key` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `chart_revisions` (
	`id` text PRIMARY KEY NOT NULL,
	`chart_id` text NOT NULL,
	`sha256` text NOT NULL,
	`md5` text NOT NULL,
	`chart_fingerprint` text NOT NULL,
	`format` text NOT NULL,
	`metadata_json` text NOT NULL,
	FOREIGN KEY (`chart_id`) REFERENCES `charts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `chart_revisions_chart_sha256_idx` ON `chart_revisions` (`chart_id`,`sha256`);--> statement-breakpoint
CREATE INDEX `chart_revisions_sha256_idx` ON `chart_revisions` (`sha256`);--> statement-breakpoint
CREATE INDEX `chart_revisions_md5_idx` ON `chart_revisions` (`md5`);--> statement-breakpoint
CREATE INDEX `chart_revisions_fingerprint_idx` ON `chart_revisions` (`chart_fingerprint`);--> statement-breakpoint
CREATE TABLE `charts` (
	`id` text PRIMARY KEY NOT NULL,
	`track_id` text NOT NULL,
	`owner_publisher_id` text NOT NULL,
	`logical_label` text NOT NULL,
	FOREIGN KEY (`track_id`) REFERENCES `tracks`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`owner_publisher_id`) REFERENCES `publishers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `distributions` (
	`id` text PRIMARY KEY NOT NULL,
	`track_id` text NOT NULL,
	`publisher_id` text NOT NULL,
	`next_revision` integer DEFAULT 1 NOT NULL,
	`current_release_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`track_id`) REFERENCES `tracks`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`publisher_id`) REFERENCES `publishers`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "distributions_revision_check" CHECK("distributions"."next_revision" >= 1)
);
--> statement-breakpoint
CREATE INDEX `distributions_publisher_idx` ON `distributions` (`publisher_id`);--> statement-breakpoint
CREATE INDEX `distributions_track_idx` ON `distributions` (`track_id`);--> statement-breakpoint
CREATE TABLE `outbox` (
	`id` text PRIMARY KEY NOT NULL,
	`event_type` text NOT NULL,
	`payload_json` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`next_attempt_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT "outbox_status_check" CHECK("outbox"."status" in ('pending', 'done', 'failed'))
);
--> statement-breakpoint
CREATE INDEX `outbox_status_idx` ON `outbox` (`status`,`next_attempt_at`);--> statement-breakpoint
CREATE TABLE `release_blobs` (
	`release_id` text NOT NULL,
	`sha256` text NOT NULL,
	`role` text NOT NULL,
	`media_type` text NOT NULL,
	PRIMARY KEY(`release_id`, `sha256`, `role`),
	FOREIGN KEY (`release_id`) REFERENCES `releases`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`sha256`) REFERENCES `blobs`(`sha256`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `release_blobs_sha256_idx` ON `release_blobs` (`sha256`);--> statement-breakpoint
CREATE TABLE `release_charts` (
	`release_id` text NOT NULL,
	`chart_revision_id` text NOT NULL,
	`source_path` text NOT NULL,
	PRIMARY KEY(`release_id`, `chart_revision_id`),
	FOREIGN KEY (`release_id`) REFERENCES `releases`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`chart_revision_id`) REFERENCES `chart_revisions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `release_charts_revision_idx` ON `release_charts` (`chart_revision_id`);--> statement-breakpoint
CREATE TABLE `releases` (
	`id` text PRIMARY KEY NOT NULL,
	`distribution_id` text NOT NULL,
	`draft_id` text NOT NULL,
	`revision` integer NOT NULL,
	`manifest_key` text NOT NULL,
	`manifest_digest` text NOT NULL,
	`bemuse_prefix` text,
	`state` text DEFAULT 'published' NOT NULL,
	`visibility` text NOT NULL,
	`rights_json` text NOT NULL,
	`published_at` integer NOT NULL,
	`yanked_at` integer,
	FOREIGN KEY (`distribution_id`) REFERENCES `distributions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`draft_id`) REFERENCES `drafts`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "releases_state_check" CHECK("releases"."state" in ('published', 'yanked')),
	CONSTRAINT "releases_visibility_check" CHECK("releases"."visibility" in ('public', 'unlisted', 'private'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `releases_distribution_revision_idx` ON `releases` (`distribution_id`,`revision`);--> statement-breakpoint
CREATE INDEX `releases_distribution_state_idx` ON `releases` (`distribution_id`,`state`,`revision`);--> statement-breakpoint
CREATE INDEX `releases_listing_idx` ON `releases` (`state`,`visibility`,`published_at`);--> statement-breakpoint
CREATE TABLE `reports` (
	`id` text PRIMARY KEY NOT NULL,
	`release_id` text NOT NULL,
	`reporter_sub` text,
	`category` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`evidence_key` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`release_id`) REFERENCES `releases`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "reports_category_check" CHECK("reports"."category" in ('rights', 'abuse', 'malware', 'broken', 'other')),
	CONSTRAINT "reports_status_check" CHECK("reports"."status" in ('open', 'resolved', 'dismissed'))
);
--> statement-breakpoint
CREATE INDEX `reports_status_idx` ON `reports` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `reports_release_idx` ON `reports` (`release_id`);--> statement-breakpoint
CREATE TABLE `tracks` (
	`id` text PRIMARY KEY NOT NULL,
	`publisher_id` text NOT NULL,
	`title` text NOT NULL,
	`artist` text NOT NULL,
	`genre` text,
	`search_text` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`publisher_id`) REFERENCES `publishers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `tracks_publisher_idx` ON `tracks` (`publisher_id`);