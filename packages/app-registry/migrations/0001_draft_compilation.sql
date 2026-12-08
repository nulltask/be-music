ALTER TABLE `drafts` ADD `compilation_id` text REFERENCES compilations(id);--> statement-breakpoint
CREATE INDEX `drafts_compilation_idx` ON `drafts` (`compilation_id`);