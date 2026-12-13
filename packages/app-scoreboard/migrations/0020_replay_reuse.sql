ALTER TABLE `course_score` ADD `input_signature` text;--> statement-breakpoint
ALTER TABLE `course_score` ADD `matching_score_id` text REFERENCES course_score(id) ON DELETE SET NULL;--> statement-breakpoint
CREATE INDEX `course_score_input_signature_idx` ON `course_score` (`input_signature`,`user_id`,`id`) WHERE "course_score"."input_signature" is not null;--> statement-breakpoint
CREATE INDEX `course_score_matching_score_idx` ON `course_score` (`matching_score_id`) WHERE "course_score"."matching_score_id" is not null;--> statement-breakpoint
ALTER TABLE `score` ADD `input_signature` text;--> statement-breakpoint
ALTER TABLE `score` ADD `matching_score_id` text REFERENCES score(id) ON DELETE SET NULL;--> statement-breakpoint
CREATE INDEX `score_input_signature_idx` ON `score` (`input_signature`,`user_id`,`id`) WHERE "score"."input_signature" is not null;--> statement-breakpoint
CREATE INDEX `score_matching_score_idx` ON `score` (`matching_score_id`) WHERE "score"."matching_score_id" is not null;