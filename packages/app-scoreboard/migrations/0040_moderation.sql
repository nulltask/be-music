CREATE TABLE `course_score_report` (
	`course_score_id` text NOT NULL,
	`reporter_id` text NOT NULL,
	`reason` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`resolved_at` integer,
	`resolved_by` text,
	PRIMARY KEY(`course_score_id`, `reporter_id`),
	FOREIGN KEY (`course_score_id`) REFERENCES `course_score`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`reporter_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `course_score_report_open_idx` ON `course_score_report` (`resolved_at`,`created_at`);--> statement-breakpoint
CREATE INDEX `course_score_report_reporter_idx` ON `course_score_report` (`reporter_id`);--> statement-breakpoint
CREATE TABLE `moderation_action` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`action` text NOT NULL,
	`subject_kind` text NOT NULL,
	`subject_id` text NOT NULL,
	`player_id` text NOT NULL,
	`moderator_id` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `moderation_action_player_idx` ON `moderation_action` (`player_id`);--> statement-breakpoint
CREATE TABLE `player_report` (
	`player_id` text NOT NULL,
	`reporter_id` text NOT NULL,
	`reason` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`resolved_at` integer,
	`resolved_by` text,
	PRIMARY KEY(`player_id`, `reporter_id`),
	FOREIGN KEY (`player_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`reporter_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `player_report_open_idx` ON `player_report` (`resolved_at`,`created_at`);--> statement-breakpoint
CREATE INDEX `player_report_reporter_idx` ON `player_report` (`reporter_id`);--> statement-breakpoint
CREATE TABLE `player_suspension` (
	`user_id` text PRIMARY KEY NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `course_score` ADD `moderated` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `course_score` ADD `withheld` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX `course_score_moderated_idx` ON `course_score` (`updated_at`) WHERE "course_score"."moderated" = 1;--> statement-breakpoint
ALTER TABLE `profile` ADD `withheld` text;--> statement-breakpoint
ALTER TABLE `score` ADD `withheld` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX `score_moderated_idx` ON `score` (`updated_at`) WHERE "score"."moderated" = 1;