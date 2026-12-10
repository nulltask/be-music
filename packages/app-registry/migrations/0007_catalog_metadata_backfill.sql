ALTER TABLE `releases` ADD `catalog_metadata_due_at` integer DEFAULT 0;--> statement-breakpoint
ALTER TABLE `releases` ADD `metadata_manifest_digest` text;