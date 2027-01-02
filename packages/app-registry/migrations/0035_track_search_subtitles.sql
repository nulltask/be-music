-- The track search also reads the charts' subtitles (`trackSearchText`, src/releases/stamp.ts). This adds those of the
-- tracks already stored, from the Release that names each (`NAMED_TRACK`, src/releases/track-names.ts). SQLite only
-- lower-cases ASCII letters and has no NFKC, so a subtitle in full-width letters is found once the track is published
-- again. The triggers of 0017 keep the index in step.
WITH `subtitles` AS (
	SELECT DISTINCT d.`track_id`, lower(trim(json_extract(cr.`metadata_json`, '$.subtitle'))) AS `subtitle`
	FROM `distributions` d
		JOIN `releases` r ON r.`id` = d.`current_release_id` AND r.`state` = 'published'
		JOIN `drafts` f ON f.`id` = r.`draft_id` AND f.`add_on_release_id` IS NULL
		JOIN `release_charts` rc ON rc.`release_id` = r.`id`
		JOIN `chart_revisions` cr ON cr.`id` = rc.`chart_revision_id`
	WHERE trim(coalesce(json_extract(cr.`metadata_json`, '$.subtitle'), '')) <> ''
		AND (r.`visibility` <> 'private' OR NOT EXISTS (
			SELECT 1 FROM `distributions` od JOIN `releases` o ON o.`distribution_id` = od.`id`
			WHERE od.`track_id` = d.`track_id` AND o.`state` = 'published' AND o.`visibility` <> 'private'))
), `joined` AS (
	SELECT `track_id`, group_concat(`subtitle`, ' ') AS `text` FROM `subtitles` GROUP BY `track_id`
)
UPDATE `tracks` SET `search_text` = `search_text` || ' ' || `joined`.`text`
FROM `joined` WHERE `joined`.`track_id` = `tracks`.`id`;
