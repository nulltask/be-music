PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_team_invitations` (
	`id` text PRIMARY KEY NOT NULL,
	`team_id` text NOT NULL,
	`invitee_account_sub` text,
	`role` text NOT NULL,
	`token_hash` text NOT NULL,
	`invited_by_account_sub` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	FOREIGN KEY (`team_id`) REFERENCES `teams`(`publisher_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "team_invitations_role_check" CHECK("__new_team_invitations"."role" in ('owner', 'admin', 'editor')),
	CONSTRAINT "team_invitations_status_check" CHECK("__new_team_invitations"."status" in ('pending', 'accepted', 'revoked'))
);
--> statement-breakpoint
INSERT INTO `__new_team_invitations`("id", "team_id", "invitee_account_sub", "role", "token_hash", "invited_by_account_sub", "created_at", "expires_at", "status") SELECT "id", "team_id", "invitee_account_sub", "role", "token_hash", "invited_by_account_sub", "created_at", "expires_at", "status" FROM `team_invitations`;--> statement-breakpoint
DROP TABLE `team_invitations`;--> statement-breakpoint
ALTER TABLE `__new_team_invitations` RENAME TO `team_invitations`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `team_invitations_team_idx` ON `team_invitations` (`team_id`,`status`);--> statement-breakpoint
CREATE INDEX `team_invitations_invitee_idx` ON `team_invitations` (`invitee_account_sub`,`status`);