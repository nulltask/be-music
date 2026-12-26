-- ADR 0067: the ruleset that follows That-Which-Must-Not-Be-Named is DX Mode, `dx`. Rename it in every stored row. The
-- file can run again: the Worker still running between this migration and the deploy writes rows under the earlier id,
-- and a second run after the deploy takes them in. `_` is a wildcard of LIKE, so the matches below use substr and instr.
UPDATE `score` SET `played_ruleset` = 'dx' WHERE `played_ruleset` = '____';
--> statement-breakpoint
UPDATE `score` SET `gauge` = 'dx' || substr(`gauge`, 5) WHERE substr(`gauge`, 1, 5) = '____:';
--> statement-breakpoint
UPDATE `score` SET `lane_option` = replace(`lane_option`, '____:', 'DX:') WHERE instr(`lane_option`, '____:') > 0;
--> statement-breakpoint
UPDATE `score_result` SET `ruleset` = 'dx', `ruleset_revision` = replace(`ruleset_revision`, '____/', 'dx/')
WHERE `ruleset` = '____';
--> statement-breakpoint
UPDATE `course_score` SET `played_ruleset` = 'dx' WHERE `played_ruleset` = '____';
--> statement-breakpoint
UPDATE `course_score` SET `gauge` = 'dx' || substr(`gauge`, 5) WHERE substr(`gauge`, 1, 5) = '____:';
--> statement-breakpoint
UPDATE `course_score_result` SET `ruleset` = 'dx', `ruleset_revision` = replace(`ruleset_revision`, '____/', 'dx/')
WHERE `ruleset` = '____';
--> statement-breakpoint
UPDATE `event` SET `ruleset` = 'dx' WHERE `ruleset` = '____';
--> statement-breakpoint
-- A best under both ids comes from plays before and after the first run. Drop the two, and fold the plays again below.
DELETE FROM `best_score`
WHERE `ruleset` IN ('____', 'dx')
  AND EXISTS (
    SELECT 1 FROM `best_score` AS `other`
    WHERE `other`.`user_id` = `best_score`.`user_id` AND `other`.`chart_fingerprint` = `best_score`.`chart_fingerprint`
      AND `other`.`assisted` = `best_score`.`assisted` AND `other`.`ruleset` = '____'
  )
  AND EXISTS (
    SELECT 1 FROM `best_score` AS `other`
    WHERE `other`.`user_id` = `best_score`.`user_id` AND `other`.`chart_fingerprint` = `best_score`.`chart_fingerprint`
      AND `other`.`assisted` = `best_score`.`assisted` AND `other`.`ruleset` = 'dx'
  );
--> statement-breakpoint
UPDATE `best_score` SET `ruleset` = 'dx' WHERE `ruleset` = '____';
--> statement-breakpoint
-- As `rebuildBestScores` folds them: the earlier play keeps a tie. Lamp rank 10 is LIGHT ASSIST EASY, which orders
-- between ranks 2 and 3 (`compareClearLampRanks`).
INSERT INTO `best_score` (
  `user_id`, `chart_fingerprint`, `ruleset`, `assisted`, `best_ex`, `best_ex_score_id`, `best_ex_at`, `best_lamp`,
  `best_lamp_score_id`, `min_miss`, `min_miss_score_id`, `play_count`, `played_here`, `updated_at`
)
SELECT DISTINCT `user_id`, `chart_fingerprint`, `ruleset`, `assisted`,
  first_value(`ex_score`) OVER `by_ex`, first_value(`id`) OVER `by_ex`, first_value(`created_at`) OVER `by_ex`,
  first_value(`clear_lamp`) OVER `by_lamp`, first_value(`id`) OVER `by_lamp`,
  first_value(`miss_count`) OVER `by_miss`, first_value(`id`) OVER `by_miss`,
  count(*) OVER `whole`, max(`played_ruleset` = `ruleset`) OVER `whole`, unixepoch() * 1000
FROM (
  SELECT `score`.`id`, `score`.`user_id`, `score`.`chart_fingerprint`, `score`.`assisted`, `score`.`created_at`,
    `score`.`played_ruleset`, `score_result`.`ruleset`, `score_result`.`ex_score`, `score_result`.`clear_lamp`,
    `score_result`.`miss_count`
  FROM `score` INNER JOIN `score_result` ON `score_result`.`score_id` = `score`.`id`
  WHERE `score`.`hidden` = 0 AND `score`.`unranked` IS NULL AND `score_result`.`outcome` IS NULL
    AND `score_result`.`ruleset` = 'dx'
    AND NOT EXISTS (
      SELECT 1 FROM `best_score`
      WHERE `best_score`.`user_id` = `score`.`user_id`
        AND `best_score`.`chart_fingerprint` = `score`.`chart_fingerprint`
        AND `best_score`.`assisted` = `score`.`assisted` AND `best_score`.`ruleset` = 'dx'
    )
)
WINDOW
  `whole` AS (PARTITION BY `user_id`, `chart_fingerprint`, `ruleset`, `assisted`),
  `by_ex` AS (`whole` ORDER BY `ex_score` DESC, `created_at`, `id`),
  `by_lamp` AS (`whole` ORDER BY CASE `clear_lamp` WHEN 10 THEN 2.5 ELSE `clear_lamp` END DESC, `created_at`, `id`),
  `by_miss` AS (`whole` ORDER BY `miss_count`, `created_at`, `id`);
--> statement-breakpoint
DELETE FROM `course_best_score`
WHERE `ruleset` IN ('____', 'dx')
  AND EXISTS (
    SELECT 1 FROM `course_best_score` AS `other`
    WHERE `other`.`user_id` = `course_best_score`.`user_id`
      AND `other`.`course_fingerprint` = `course_best_score`.`course_fingerprint`
      AND `other`.`assisted` = `course_best_score`.`assisted` AND `other`.`ruleset` = '____'
  )
  AND EXISTS (
    SELECT 1 FROM `course_best_score` AS `other`
    WHERE `other`.`user_id` = `course_best_score`.`user_id`
      AND `other`.`course_fingerprint` = `course_best_score`.`course_fingerprint`
      AND `other`.`assisted` = `course_best_score`.`assisted` AND `other`.`ruleset` = 'dx'
  );
--> statement-breakpoint
UPDATE `course_best_score` SET `ruleset` = 'dx' WHERE `ruleset` = '____';
--> statement-breakpoint
INSERT INTO `course_best_score` (
  `user_id`, `course_fingerprint`, `ruleset`, `assisted`, `best_ex`, `best_ex_score_id`, `best_ex_at`, `best_lamp`,
  `best_lamp_score_id`, `min_miss`, `min_miss_score_id`, `best_trophy`, `best_trophy_rank`, `best_trophy_score_id`,
  `play_count`, `played_here`, `updated_at`
)
SELECT DISTINCT `user_id`, `course_fingerprint`, `ruleset`, `assisted`,
  first_value(`ex_score`) OVER `by_ex`, first_value(`id`) OVER `by_ex`, first_value(`created_at`) OVER `by_ex`,
  first_value(`clear_lamp`) OVER `by_lamp`, first_value(`id`) OVER `by_lamp`,
  first_value(`miss_count`) OVER `by_miss`, first_value(`id`) OVER `by_miss`,
  first_value(CASE WHEN `trophy_rank` > 0 THEN `trophy` END) OVER `by_trophy`,
  first_value(`trophy_rank`) OVER `by_trophy`,
  first_value(CASE WHEN `trophy_rank` > 0 THEN `id` END) OVER `by_trophy`,
  count(*) OVER `whole`, max(`played_ruleset` = `ruleset`) OVER `whole`, unixepoch() * 1000
FROM (
  SELECT `course_score`.`id`, `course_score`.`user_id`, `course_score`.`course_fingerprint`,
    `course_score`.`assisted`, `course_score`.`created_at`, `course_score`.`played_ruleset`,
    `course_score_result`.`ruleset`, `course_score_result`.`ex_score`, `course_score_result`.`clear_lamp`,
    `course_score_result`.`miss_count`, `course_score_result`.`trophy`, `course_score_result`.`trophy_rank`
  FROM `course_score`
  INNER JOIN `course_score_result` ON `course_score_result`.`course_score_id` = `course_score`.`id`
  WHERE `course_score`.`hidden` = 0 AND `course_score`.`unranked` IS NULL AND `course_score_result`.`outcome` IS NULL
    AND `course_score_result`.`ruleset` = 'dx'
    AND NOT EXISTS (
      SELECT 1 FROM `course_best_score`
      WHERE `course_best_score`.`user_id` = `course_score`.`user_id`
        AND `course_best_score`.`course_fingerprint` = `course_score`.`course_fingerprint`
        AND `course_best_score`.`assisted` = `course_score`.`assisted` AND `course_best_score`.`ruleset` = 'dx'
    )
)
WINDOW
  `whole` AS (PARTITION BY `user_id`, `course_fingerprint`, `ruleset`, `assisted`),
  `by_ex` AS (`whole` ORDER BY `ex_score` DESC, `created_at`, `id`),
  `by_lamp` AS (`whole` ORDER BY CASE `clear_lamp` WHEN 10 THEN 2.5 ELSE `clear_lamp` END DESC, `created_at`, `id`),
  `by_miss` AS (`whole` ORDER BY `miss_count`, `created_at`, `id`),
  `by_trophy` AS (`whole` ORDER BY `trophy_rank` DESC, `created_at`, `id`);
