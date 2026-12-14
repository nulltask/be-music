ALTER TABLE `tracks` ADD `chartset_id` text;--> statement-breakpoint
ALTER TABLE `tracks` ADD `chartset_checked_at` integer;--> statement-breakpoint
CREATE INDEX `tracks_chartset_idx` ON `tracks` (`chartset_id`);