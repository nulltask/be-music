CREATE TABLE `registry_counts` (
	`id` integer PRIMARY KEY NOT NULL,
	`tracks` integer NOT NULL,
	`packages` integer NOT NULL,
	`courses` integer NOT NULL,
	`tables` integer NOT NULL,
	`artists` integer NOT NULL,
	`counted_at` integer NOT NULL,
	CONSTRAINT "registry_counts_single_row" CHECK("registry_counts"."id" = 1)
);
