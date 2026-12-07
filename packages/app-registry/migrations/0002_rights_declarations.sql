CREATE TABLE `rights_declarations` (
	`id` text PRIMARY KEY NOT NULL,
	`draft_id` text NOT NULL,
	`publisher_id` text NOT NULL,
	`account_sub` text NOT NULL,
	`role` text NOT NULL,
	`uses_json` text NOT NULL,
	`source_url` text,
	`terms_version` text NOT NULL,
	`declared_at` integer NOT NULL,
	FOREIGN KEY (`draft_id`) REFERENCES `drafts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`publisher_id`) REFERENCES `publishers`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "rights_declarations_role_check" CHECK("rights_declarations"."role" in ('author', 'licensed-distributor', 'addon-author'))
);
--> statement-breakpoint
CREATE INDEX `rights_declarations_draft_idx` ON `rights_declarations` (`draft_id`,`declared_at`);