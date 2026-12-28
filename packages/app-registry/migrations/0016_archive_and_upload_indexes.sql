DROP INDEX `upload_sessions_draft_idx`;--> statement-breakpoint
CREATE INDEX `idx_upload_sessions_draft_state_path` ON `upload_sessions` (`draft_id`,`state`,`path`);--> statement-breakpoint
CREATE INDEX `idx_releases_state_rights` ON `releases` (`state`,`published_at`,`id`);