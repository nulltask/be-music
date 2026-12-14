ALTER TABLE `jobs` ADD `retry_at` integer;--> statement-breakpoint
ALTER TABLE `jobs` ADD `deferrals` integer DEFAULT 0 NOT NULL;