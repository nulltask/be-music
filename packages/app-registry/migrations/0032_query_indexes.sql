CREATE INDEX `charts_track_idx` ON `charts` (`track_id`);--> statement-breakpoint
CREATE INDEX `distributions_current_release_idx` ON `distributions` (`current_release_id`);--> statement-breakpoint
CREATE INDEX `drafts_state_idx` ON `drafts` (`state`,`updated_at`);--> statement-breakpoint
CREATE INDEX `idempotency_keys_expiry_idx` ON `idempotency_keys` (`expires_at`);--> statement-breakpoint
CREATE INDEX `package_draft_entries_release_idx` ON `package_draft_entries` (`release_id`);--> statement-breakpoint
CREATE INDEX `releases_draft_idx` ON `releases` (`draft_id`);--> statement-breakpoint
CREATE INDEX `releases_bemuse_prefix_idx` ON `releases` (`bemuse_prefix`);--> statement-breakpoint
CREATE INDEX `tracks_created_idx` ON `tracks` (`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `upload_inventory_session_idx` ON `upload_inventory` (`session_id`);--> statement-breakpoint
-- Measures the tables, so the planner can tell the new indexes from the ones that match most rows.
PRAGMA optimize(0x10002);
