ALTER TABLE `reports` ADD `held_at` integer;--> statement-breakpoint
-- Rights reports used to hold their Release on receipt. Those holds stay until a moderator decides on the reports.
UPDATE `reports` SET `held_at` = (SELECT r.`held_at` FROM `releases` r WHERE r.`id` = `reports`.`release_id`)
WHERE `status` = 'open' AND `category` = 'rights';
