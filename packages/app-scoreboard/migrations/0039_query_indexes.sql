-- Without `PRAGMA optimize`, unlike the Registry's: with statistics SQLite reads every play to list the latest ones.
CREATE INDEX `chart_file_claim_chart_idx` ON `chart_file_claim` (`chart_fingerprint`);--> statement-breakpoint
CREATE INDEX `oidc_identity_user_idx` ON `oidc_identity` (`user_id`);--> statement-breakpoint
CREATE INDEX `rival_block_blocked_idx` ON `rival_block` (`blocked_user_id`);--> statement-breakpoint
CREATE INDEX `score_report_reporter_idx` ON `score_report` (`reporter_id`);
