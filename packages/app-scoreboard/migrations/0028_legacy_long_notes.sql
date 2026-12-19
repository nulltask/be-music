-- ADR 0063: a ruleset no longer changes the kind of a chart's long notes. Results stored before that under LR2 (every
-- long note an LN) and That-Which-Must-Not-Be-Named (every long note a CN or HCN) count other judgments than a play of
-- the same chart today. Keep their figures, mark them `legacy-long-notes`, and rebuild the bests they set. The
-- beatoraja result of the same play always followed the chart, so its note count tells the changed ones.
UPDATE `score_result` SET `outcome` = 'legacy-long-notes'
WHERE `outcome` IS NULL AND `ruleset` IN ('lr2', '____')
  AND EXISTS (
    SELECT 1 FROM `score_result` AS `other`
    WHERE `other`.`score_id` = `score_result`.`score_id` AND `other`.`ruleset` = 'beatoraja'
      AND `other`.`note_count` <> `score_result`.`note_count`
  );
--> statement-breakpoint
-- A play with no beatoraja result (a gauge beatoraja lacks) had judged long notes where the other two differ, and the
-- chart's long-note mode tells which one changed them: LR2 did unless it is LN, the other unless it is CN or HCN. HLN
-- also lost its ticks under LR2, with an equal count.
UPDATE `score_result` SET `outcome` = 'legacy-long-notes'
WHERE `outcome` IS NULL AND `ruleset` IN ('lr2', '____')
  AND EXISTS (
    SELECT 1 FROM `score_result` AS `other`
    WHERE `other`.`score_id` = `score_result`.`score_id` AND `other`.`ruleset` IN ('lr2', '____')
      AND `other`.`note_count` <> `score_result`.`note_count`
  )
  AND EXISTS (
    SELECT 1 FROM `score` INNER JOIN `chart` ON `chart`.`chart_fingerprint` = `score`.`chart_fingerprint`
    WHERE `score`.`id` = `score_result`.`score_id`
      AND (`chart`.`ln_mode` = 4 OR NOT EXISTS (
        SELECT 1 FROM `score_result` AS `other`
        WHERE `other`.`score_id` = `score_result`.`score_id` AND `other`.`ruleset` = 'beatoraja'
      ))
      AND CASE `score_result`.`ruleset`
        WHEN 'lr2' THEN COALESCE(`chart`.`ln_mode`, 1) <> 1
        ELSE COALESCE(`chart`.`ln_mode`, 1) NOT IN (2, 3)
      END
  );
--> statement-breakpoint
-- A play only LR2 judged (P-ATTACK, G-ATTACK) has nothing to compare with but the chart: on a CN or HCN chart, a count
-- equal to the chart's notes leaves out the tails.
UPDATE `score_result` SET `outcome` = 'legacy-long-notes'
WHERE `outcome` IS NULL AND `ruleset` = 'lr2'
  AND NOT EXISTS (
    SELECT 1 FROM `score_result` AS `other`
    WHERE `other`.`score_id` = `score_result`.`score_id` AND `other`.`ruleset` IN ('beatoraja', '____')
  )
  AND EXISTS (
    SELECT 1 FROM `score` INNER JOIN `chart` ON `chart`.`chart_fingerprint` = `score`.`chart_fingerprint`
    WHERE `score`.`id` = `score_result`.`score_id` AND `chart`.`has_long_notes` = 1 AND `chart`.`ln_mode` IN (2, 3)
      AND `chart`.`note_count` = `score_result`.`note_count`
  );
--> statement-breakpoint
DELETE FROM `best_score`
WHERE EXISTS (
  SELECT 1 FROM `score` INNER JOIN `score_result` ON `score_result`.`score_id` = `score`.`id`
  WHERE `score`.`user_id` = `best_score`.`user_id` AND `score`.`chart_fingerprint` = `best_score`.`chart_fingerprint`
    AND `score`.`assisted` = `best_score`.`assisted` AND `score_result`.`ruleset` = `best_score`.`ruleset`
    AND `score_result`.`outcome` = 'legacy-long-notes'
);
--> statement-breakpoint
-- The plays left of those players, if any, as `rebuildBestScores` folds them: the earlier play keeps a tie. Lamp
-- rank 10 is LIGHT ASSIST EASY, which orders between ranks 2 and 3 (`compareClearLampRanks`).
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
    AND `score_result`.`ruleset` IN ('lr2', '____')
    AND NOT EXISTS (
      SELECT 1 FROM `best_score`
      WHERE `best_score`.`user_id` = `score`.`user_id`
        AND `best_score`.`chart_fingerprint` = `score`.`chart_fingerprint`
        AND `best_score`.`assisted` = `score`.`assisted` AND `best_score`.`ruleset` = `score_result`.`ruleset`
    )
)
WINDOW
  `whole` AS (PARTITION BY `user_id`, `chart_fingerprint`, `ruleset`, `assisted`),
  `by_ex` AS (`whole` ORDER BY `ex_score` DESC, `created_at`, `id`),
  `by_lamp` AS (`whole` ORDER BY CASE `clear_lamp` WHEN 10 THEN 2.5 ELSE `clear_lamp` END DESC, `created_at`, `id`),
  `by_miss` AS (`whole` ORDER BY `miss_count`, `created_at`, `id`);
--> statement-breakpoint
UPDATE `course_score_result` SET `outcome` = 'legacy-long-notes'
WHERE `outcome` IS NULL AND `ruleset` IN ('lr2', '____')
  AND EXISTS (
    SELECT 1 FROM `course_score_result` AS `other`
    WHERE `other`.`course_score_id` = `course_score_result`.`course_score_id` AND `other`.`ruleset` = 'beatoraja'
      AND `other`.`note_count` <> `course_score_result`.`note_count`
  );
--> statement-breakpoint
-- A course with no beatoraja result does not tell which of the other two changed its long notes: neither is ranked.
UPDATE `course_score_result` SET `outcome` = 'legacy-long-notes'
WHERE `outcome` IS NULL AND `ruleset` IN ('lr2', '____')
  AND EXISTS (
    SELECT 1 FROM `course_score_result` AS `other`
    WHERE `other`.`course_score_id` = `course_score_result`.`course_score_id` AND `other`.`ruleset` IN ('lr2', '____')
      AND `other`.`note_count` <> `course_score_result`.`note_count`
  )
  AND NOT EXISTS (
    SELECT 1 FROM `course_score_result` AS `other`
    WHERE `other`.`course_score_id` = `course_score_result`.`course_score_id` AND `other`.`ruleset` = 'beatoraja'
  );
--> statement-breakpoint
DELETE FROM `course_best_score`
WHERE EXISTS (
  SELECT 1 FROM `course_score`
  INNER JOIN `course_score_result` ON `course_score_result`.`course_score_id` = `course_score`.`id`
  WHERE `course_score`.`user_id` = `course_best_score`.`user_id`
    AND `course_score`.`course_fingerprint` = `course_best_score`.`course_fingerprint`
    AND `course_score`.`assisted` = `course_best_score`.`assisted`
    AND `course_score_result`.`ruleset` = `course_best_score`.`ruleset`
    AND `course_score_result`.`outcome` = 'legacy-long-notes'
);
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
    AND `course_score_result`.`ruleset` IN ('lr2', '____')
    AND NOT EXISTS (
      SELECT 1 FROM `course_best_score`
      WHERE `course_best_score`.`user_id` = `course_score`.`user_id`
        AND `course_best_score`.`course_fingerprint` = `course_score`.`course_fingerprint`
        AND `course_best_score`.`assisted` = `course_score`.`assisted`
        AND `course_best_score`.`ruleset` = `course_score_result`.`ruleset`
    )
)
WINDOW
  `whole` AS (PARTITION BY `user_id`, `course_fingerprint`, `ruleset`, `assisted`),
  `by_ex` AS (`whole` ORDER BY `ex_score` DESC, `created_at`, `id`),
  `by_lamp` AS (`whole` ORDER BY CASE `clear_lamp` WHEN 10 THEN 2.5 ELSE `clear_lamp` END DESC, `created_at`, `id`),
  `by_miss` AS (`whole` ORDER BY `miss_count`, `created_at`, `id`),
  `by_trophy` AS (`whole` ORDER BY `trophy_rank` DESC, `created_at`, `id`);
