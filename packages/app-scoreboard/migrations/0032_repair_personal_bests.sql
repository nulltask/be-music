-- Personal bests that do not match the stored plays: a hide that failed partway left a best on the hidden play, and a
-- play sent while the bests were being rebuilt, or while another play was being stored, was lost from them. Bring those
-- rows back in line; a row that is right is not written. The Worker still running writes bests between two statements,
-- so each statement leaves right rows by itself, and the file can run again.
-- The figures are those of `recomputeBests` (src/scoring/bests.ts): the earlier play keeps a tie. Lamp rank 10 is LIGHT
-- ASSIST EASY, which orders between ranks 2 and 3 (`compareClearLampRanks`).
INSERT OR REPLACE INTO `best_score` (
  `user_id`, `chart_fingerprint`, `ruleset`, `assisted`, `best_ex`, `best_ex_score_id`, `best_ex_at`, `best_lamp`,
  `best_lamp_score_id`, `min_miss`, `min_miss_score_id`, `play_count`, `played_here`, `updated_at`
)
SELECT *, unixepoch() * 1000 FROM (
  SELECT DISTINCT `score`.`user_id`, `score`.`chart_fingerprint`, `score_result`.`ruleset`, `score`.`assisted`,
    first_value(`score_result`.`ex_score`) OVER `by_ex`, first_value(`score`.`id`) OVER `by_ex`,
    first_value(`score`.`created_at`) OVER `by_ex`,
    first_value(`score_result`.`clear_lamp`) OVER `by_lamp`, first_value(`score`.`id`) OVER `by_lamp`,
    first_value(`score_result`.`miss_count`) OVER `by_miss`, first_value(`score`.`id`) OVER `by_miss`,
    count(*) OVER `whole`, max(`score`.`played_ruleset` = `score_result`.`ruleset`) OVER `whole`
  FROM `score` INNER JOIN `score_result` ON `score_result`.`score_id` = `score`.`id`
  WHERE `score`.`hidden` = 0 AND `score`.`unranked` IS NULL AND `score_result`.`outcome` IS NULL
  WINDOW
    `whole` AS (
      PARTITION BY `score`.`user_id`, `score`.`chart_fingerprint`, `score_result`.`ruleset`, `score`.`assisted`
    ),
    `by_ex` AS (`whole` ORDER BY `score_result`.`ex_score` DESC, `score`.`created_at`, `score`.`id`),
    `by_lamp` AS (
      `whole` ORDER BY CASE `score_result`.`clear_lamp` WHEN 10 THEN 2.5 ELSE `score_result`.`clear_lamp` END DESC,
        `score`.`created_at`, `score`.`id`
    ),
    `by_miss` AS (`whole` ORDER BY `score_result`.`miss_count`, `score`.`created_at`, `score`.`id`)
  EXCEPT
  SELECT `user_id`, `chart_fingerprint`, `ruleset`, `assisted`, `best_ex`, `best_ex_score_id`, `best_ex_at`,
    `best_lamp`, `best_lamp_score_id`, `min_miss`, `min_miss_score_id`, `play_count`, `played_here`
  FROM `best_score`
);
--> statement-breakpoint
DELETE FROM `best_score`
WHERE NOT EXISTS (
  SELECT 1 FROM `score` INNER JOIN `score_result` ON `score_result`.`score_id` = `score`.`id`
  WHERE `score`.`user_id` = `best_score`.`user_id` AND `score`.`chart_fingerprint` = `best_score`.`chart_fingerprint`
    AND `score`.`assisted` = `best_score`.`assisted` AND `score_result`.`ruleset` = `best_score`.`ruleset`
    AND `score`.`hidden` = 0 AND `score`.`unranked` IS NULL AND `score_result`.`outcome` IS NULL
);
--> statement-breakpoint
INSERT OR REPLACE INTO `course_best_score` (
  `user_id`, `course_fingerprint`, `ruleset`, `assisted`, `best_ex`, `best_ex_score_id`, `best_ex_at`, `best_lamp`,
  `best_lamp_score_id`, `min_miss`, `min_miss_score_id`, `best_trophy`, `best_trophy_rank`, `best_trophy_score_id`,
  `play_count`, `played_here`, `updated_at`
)
SELECT *, unixepoch() * 1000 FROM (
  SELECT DISTINCT `course_score`.`user_id`, `course_score`.`course_fingerprint`, `course_score_result`.`ruleset`,
    `course_score`.`assisted`,
    first_value(`course_score_result`.`ex_score`) OVER `by_ex`, first_value(`course_score`.`id`) OVER `by_ex`,
    first_value(`course_score`.`created_at`) OVER `by_ex`,
    first_value(`course_score_result`.`clear_lamp`) OVER `by_lamp`, first_value(`course_score`.`id`) OVER `by_lamp`,
    first_value(`course_score_result`.`miss_count`) OVER `by_miss`, first_value(`course_score`.`id`) OVER `by_miss`,
    first_value(CASE WHEN `course_score_result`.`trophy_rank` > 0 THEN `course_score_result`.`trophy` END)
      OVER `by_trophy`,
    first_value(`course_score_result`.`trophy_rank`) OVER `by_trophy`,
    first_value(CASE WHEN `course_score_result`.`trophy_rank` > 0 THEN `course_score`.`id` END) OVER `by_trophy`,
    count(*) OVER `whole`, max(`course_score`.`played_ruleset` = `course_score_result`.`ruleset`) OVER `whole`
  FROM `course_score`
  INNER JOIN `course_score_result` ON `course_score_result`.`course_score_id` = `course_score`.`id`
  WHERE `course_score`.`hidden` = 0 AND `course_score`.`unranked` IS NULL AND `course_score_result`.`outcome` IS NULL
  WINDOW
    `whole` AS (
      PARTITION BY `course_score`.`user_id`, `course_score`.`course_fingerprint`, `course_score_result`.`ruleset`,
        `course_score`.`assisted`
    ),
    `by_ex` AS (
      `whole` ORDER BY `course_score_result`.`ex_score` DESC, `course_score`.`created_at`, `course_score`.`id`
    ),
    `by_lamp` AS (
      `whole` ORDER BY
        CASE `course_score_result`.`clear_lamp` WHEN 10 THEN 2.5 ELSE `course_score_result`.`clear_lamp` END DESC,
        `course_score`.`created_at`, `course_score`.`id`
    ),
    `by_miss` AS (
      `whole` ORDER BY `course_score_result`.`miss_count`, `course_score`.`created_at`, `course_score`.`id`
    ),
    `by_trophy` AS (
      `whole` ORDER BY `course_score_result`.`trophy_rank` DESC, `course_score`.`created_at`, `course_score`.`id`
    )
  EXCEPT
  SELECT `user_id`, `course_fingerprint`, `ruleset`, `assisted`, `best_ex`, `best_ex_score_id`, `best_ex_at`,
    `best_lamp`, `best_lamp_score_id`, `min_miss`, `min_miss_score_id`, `best_trophy`, `best_trophy_rank`,
    `best_trophy_score_id`, `play_count`, `played_here`
  FROM `course_best_score`
);
--> statement-breakpoint
DELETE FROM `course_best_score`
WHERE NOT EXISTS (
  SELECT 1 FROM `course_score`
  INNER JOIN `course_score_result` ON `course_score_result`.`course_score_id` = `course_score`.`id`
  WHERE `course_score`.`user_id` = `course_best_score`.`user_id`
    AND `course_score`.`course_fingerprint` = `course_best_score`.`course_fingerprint`
    AND `course_score`.`assisted` = `course_best_score`.`assisted`
    AND `course_score_result`.`ruleset` = `course_best_score`.`ruleset`
    AND `course_score`.`hidden` = 0 AND `course_score`.`unranked` IS NULL AND `course_score_result`.`outcome` IS NULL
);
