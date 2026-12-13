ALTER TABLE `rival` ADD `position` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Existing rivals keep the order they were added in (the list's order before), from 0 per player.
UPDATE `rival` SET `position` = (
	SELECT count(*) FROM `rival` AS `earlier`
	WHERE `earlier`.`user_id` = `rival`.`user_id`
		AND (`earlier`.`created_at` < `rival`.`created_at`
			OR (`earlier`.`created_at` = `rival`.`created_at` AND `earlier`.`rival_user_id` < `rival`.`rival_user_id`))
);
