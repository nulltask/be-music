CREATE TABLE `chart_file_claim` (
	`kind` text NOT NULL,
	`hash` text NOT NULL,
	`user_id` text NOT NULL,
	`chart_fingerprint` text NOT NULL,
	`registry_checked_at` integer,
	PRIMARY KEY(`kind`, `hash`, `user_id`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`chart_fingerprint`) REFERENCES `chart`(`chart_fingerprint`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `chart_file_claim_user_idx` ON `chart_file_claim` (`user_id`,`chart_fingerprint`);--> statement-breakpoint
CREATE INDEX `chart_file_claim_checked_idx` ON `chart_file_claim` (`registry_checked_at`);--> statement-breakpoint
CREATE TABLE `confirmed_chart_file` (
	`kind` text NOT NULL,
	`hash` text NOT NULL,
	`chart_fingerprint` text NOT NULL,
	`confirmed_by` text NOT NULL,
	`confirmed_at` integer NOT NULL,
	PRIMARY KEY(`kind`, `hash`),
	FOREIGN KEY (`chart_fingerprint`) REFERENCES `chart`(`chart_fingerprint`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `confirmed_chart_file_chart_idx` ON `confirmed_chart_file` (`chart_fingerprint`);--> statement-breakpoint
-- Each player's claims, from the files their plays reported: the latest chart for each file.
INSERT INTO `chart_file_claim` (`kind`, `hash`, `user_id`, `chart_fingerprint`)
SELECT 'sha256', `file_sha256`, `user_id`, `chart_fingerprint` FROM (
	SELECT `file_sha256`, `user_id`, `chart_fingerprint`,
		row_number() OVER (PARTITION BY `user_id`, `file_sha256` ORDER BY `created_at` DESC, `id` DESC) AS `place`
	FROM `score` WHERE `file_sha256` IS NOT NULL
) WHERE `place` = 1;
--> statement-breakpoint
INSERT INTO `chart_file_claim` (`kind`, `hash`, `user_id`, `chart_fingerprint`)
SELECT 'md5', `file_md5`, `user_id`, `chart_fingerprint` FROM (
	SELECT `file_md5`, `user_id`, `chart_fingerprint`,
		row_number() OVER (PARTITION BY `user_id`, `file_md5` ORDER BY `created_at` DESC, `id` DESC) AS `place`
	FROM `score` WHERE `file_md5` IS NOT NULL
) WHERE `place` = 1;
--> statement-breakpoint
-- The known files are those two players who are not guests agree on (src/scores/chart-files.ts). The Worker still
-- running keeps writing to `chart_alias`, which confirms nothing; a later migration drops it.
INSERT INTO `confirmed_chart_file` (`kind`, `hash`, `chart_fingerprint`, `confirmed_by`, `confirmed_at`)
SELECT `kind`, `hash`, `chart_fingerprint`, 'players', 0 FROM (
	SELECT c.`kind`, c.`hash`, c.`chart_fingerprint`, count(*) AS `players`,
		row_number() OVER (PARTITION BY c.`kind`, c.`hash` ORDER BY count(*) DESC, c.`chart_fingerprint`) AS `place`
	FROM `chart_file_claim` c JOIN `user` u ON u.`id` = c.`user_id` AND u.`is_anonymous` = 0
	GROUP BY c.`kind`, c.`hash`, c.`chart_fingerprint`
) WHERE `place` = 1 AND `players` >= 2;
