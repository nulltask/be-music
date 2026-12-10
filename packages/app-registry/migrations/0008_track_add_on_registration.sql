ALTER TABLE `drafts` ADD `add_on_release_id` text;--> statement-breakpoint
ALTER TABLE `drafts` ADD `add_on_review_generation` integer;--> statement-breakpoint
ALTER TABLE `drafts` ADD `add_on_review` text;--> statement-breakpoint
CREATE INDEX `drafts_add_on_release_idx` ON `drafts` (`add_on_release_id`);--> statement-breakpoint
ALTER TABLE `tracks` ADD `add_on_policy` text DEFAULT 'closed' NOT NULL
  CONSTRAINT "tracks_add_on_policy_check" CHECK (`add_on_policy` in ('closed', 'approval', 'open'));
