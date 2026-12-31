DROP INDEX `chart_chartset_checked_idx`;--> statement-breakpoint
ALTER TABLE `chart` ADD `chartset_asked_at` integer;--> statement-breakpoint
-- The order the charts have now: each was last asked when it was last answered.
UPDATE `chart` SET `chartset_asked_at` = `chartset_checked_at`;--> statement-breakpoint
CREATE INDEX `chart_chartset_asked_idx` ON `chart` (`chartset_asked_at`);
