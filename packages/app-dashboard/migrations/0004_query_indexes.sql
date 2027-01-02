CREATE INDEX `verification_expiry_idx` ON `verification` (`expires_at`);--> statement-breakpoint
CREATE INDEX `identity_link_to_user_idx` ON `identity_link` (`to_user_id`);
