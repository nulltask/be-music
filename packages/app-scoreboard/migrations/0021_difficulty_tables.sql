CREATE TABLE `difficulty_table` (
	`id` text PRIMARY KEY NOT NULL,
	`source_url` text NOT NULL,
	`name` text NOT NULL,
	`symbol` text DEFAULT '' NOT NULL,
	`level_order` text DEFAULT '[]' NOT NULL,
	`entry_count` integer DEFAULT 0 NOT NULL,
	`checked_at` integer,
	`updated_at` integer,
	`error` text
);
--> statement-breakpoint
CREATE TABLE `difficulty_table_entry` (
	`table_id` text NOT NULL,
	`position` integer NOT NULL,
	`md5` text,
	`sha256` text,
	`level` text NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`artist` text DEFAULT '' NOT NULL,
	PRIMARY KEY(`table_id`, `position`),
	FOREIGN KEY (`table_id`) REFERENCES `difficulty_table`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `difficulty_table_entry_level_idx` ON `difficulty_table_entry` (`table_id`,`level`);--> statement-breakpoint
CREATE INDEX `difficulty_table_entry_md5_idx` ON `difficulty_table_entry` (`md5`);--> statement-breakpoint
CREATE INDEX `difficulty_table_entry_sha256_idx` ON `difficulty_table_entry` (`sha256`);