CREATE TABLE `catalog_generations` (
	`target_kind` text NOT NULL,
	`target_id` text NOT NULL,
	`generation` integer NOT NULL,
	`snapshot_key` text,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`target_kind`, `target_id`),
	CONSTRAINT "catalog_generations_kind_check" CHECK("catalog_generations"."target_kind" in ('artist', 'organization', 'track', 'bemuse', 'bemuse-artist', 'bemuse-organization'))
);
--> statement-breakpoint
ALTER TABLE `releases` ADD `held_at` integer;