CREATE TABLE `derived_files` (
	`recipe_id` text NOT NULL,
	`source_sha256` text NOT NULL,
	`sha256` text,
	`size` integer,
	`kept` text,
	`toolchain` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`recipe_id`, `source_sha256`)
);
