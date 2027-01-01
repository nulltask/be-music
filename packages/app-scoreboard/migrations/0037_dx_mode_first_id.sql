-- ADR 0067: plays of October 2026 name DX Mode by the id it had before the one `0029_dx_mode.sql` renames, so their
-- results showed as missing and took no place in its rankings. They hold that id in the three columns below and in no
-- other table. The file can run again.
UPDATE `score` SET `played_ruleset` = 'dx' WHERE `played_ruleset` = 'iidx';
--> statement-breakpoint
UPDATE `score_result` SET `ruleset` = 'dx', `ruleset_revision` = replace(`ruleset_revision`, 'iidx/', 'dx/')
WHERE `ruleset` = 'iidx';
--> statement-breakpoint
-- A player who played the chart again since has a best under `dx` too. Drop both, and fold all the plays below.
DELETE FROM `best_score`
WHERE `ruleset` = 'dx' AND EXISTS (
  SELECT 1 FROM `best_score` AS `other`
  WHERE `other`.`user_id` = `best_score`.`user_id` AND `other`.`chart_fingerprint` = `best_score`.`chart_fingerprint`
    AND `other`.`assisted` = `best_score`.`assisted` AND `other`.`ruleset` = 'iidx'
);
--> statement-breakpoint
DELETE FROM `best_score` WHERE `ruleset` = 'iidx';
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
