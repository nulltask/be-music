ALTER TABLE `releases` ADD `files_modified_at` integer;--> statement-breakpoint
-- The Releases published so far, from what their uploads recorded (`filesModifiedAtSQL`, src/releases/files-modified.ts).
UPDATE `releases` SET `files_modified_at` = (
	SELECT max(unixepoch(s.`modified_at`)) * 1000
	FROM `upload_inventory` i JOIN `upload_sessions` s ON s.`id` = i.`session_id`
	WHERE i.`draft_id` = `releases`.`draft_id`
		AND i.`generation` = (SELECT max(`generation`) FROM `upload_inventory` WHERE `draft_id` = `releases`.`draft_id`)
		AND i.`path` IN (SELECT `source_path` FROM `release_charts` WHERE `release_id` = `releases`.`id`)
		AND unixepoch(s.`modified_at`) BETWEEN 315619200 AND `releases`.`published_at` / 1000
);--> statement-breakpoint
CREATE INDEX `releases_modified_idx` ON `releases` (coalesce(`files_modified_at`, `published_at`),`id`);
