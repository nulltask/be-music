ALTER TABLE `releases` ADD `catalog_charts_json` text;
--> statement-breakpoint
UPDATE `catalog_generations` SET `generation` = `generation` + 1, `snapshot_key` = NULL
WHERE `target_kind` IN ('artist', 'team', 'track', 'compilation');
