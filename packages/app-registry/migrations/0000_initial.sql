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
CREATE TABLE `blobs` (
	`sha256` text PRIMARY KEY NOT NULL,
	`size` integer NOT NULL,
	`r2_key` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `catalog_generations` (
	`target_kind` text NOT NULL,
	`target_id` text NOT NULL,
	`generation` integer NOT NULL,
	`snapshot_key` text,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`target_kind`, `target_id`),
	CONSTRAINT "catalog_generations_kind_check" CHECK("catalog_generations"."target_kind" in ('artist', 'organization', 'track', 'bemuse', 'bemuse-artist', 'bemuse-organization', 'compilation', 'bemuse-compilation'))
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
CREATE INDEX `courses_owner_idx` ON `courses` (`owner_publisher_id`);--> statement-breakpoint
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
CREATE INDEX `difficulty_tables_owner_idx` ON `difficulty_tables` (`owner_publisher_id`);--> statement-breakpoint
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
CREATE INDEX `drafts_creator_idx` ON `drafts` (`created_by_account_sub`,`created_at`);--> statement-breakpoint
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
CREATE UNIQUE INDEX `publishers_kind_slug_unique` ON `publishers` (`kind`,`slug`);--> statement-breakpoint
CREATE TABLE `registry_settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value_json` text NOT NULL,
	`updated_at` integer NOT NULL,
	`updated_by_sub` text NOT NULL
);
--> statement-breakpoint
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
	`held_at` integer,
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
CREATE TABLE `rights_declarations` (
	`id` text PRIMARY KEY NOT NULL,
	`draft_id` text NOT NULL,
	`publisher_id` text NOT NULL,
	`account_sub` text NOT NULL,
	`role` text NOT NULL,
	`uses_json` text NOT NULL,
	`source_url` text,
	`terms_version` text NOT NULL,
	`declared_at` integer NOT NULL,
	FOREIGN KEY (`draft_id`) REFERENCES `drafts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`publisher_id`) REFERENCES `publishers`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "rights_declarations_role_check" CHECK("rights_declarations"."role" in ('author', 'licensed-distributor', 'addon-author'))
);
--> statement-breakpoint
CREATE INDEX `rights_declarations_draft_idx` ON `rights_declarations` (`draft_id`,`declared_at`);--> statement-breakpoint
CREATE TABLE `subscriptions` (
	`account_sub` text NOT NULL,
	`target_kind` text NOT NULL,
	`target_id` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`account_sub`, `target_kind`, `target_id`),
	CONSTRAINT "subscriptions_kind_check" CHECK("subscriptions"."target_kind" in ('artist', 'organization', 'compilation', 'track'))
);
--> statement-breakpoint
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
CREATE INDEX `tracks_publisher_idx` ON `tracks` (`publisher_id`);--> statement-breakpoint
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