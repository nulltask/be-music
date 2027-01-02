CREATE TABLE `notification` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`kind` text NOT NULL,
	`group_key` text NOT NULL,
	`items_json` text NOT NULL,
	`created_at` integer NOT NULL,
	`read_at` integer,
	`push_after` integer,
	`push_attempts` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `notification_account_idx` ON `notification` (`account_id`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `notification_unread_idx` ON `notification` (`account_id`) WHERE "notification"."read_at" is null;--> statement-breakpoint
CREATE INDEX `notification_created_idx` ON `notification` (`created_at`);--> statement-breakpoint
CREATE INDEX `notification_push_idx` ON `notification` (`push_after`) WHERE "notification"."push_after" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `notification_group_idx` ON `notification` (`account_id`,`group_key`) WHERE "notification"."push_after" is not null;--> statement-breakpoint
CREATE TABLE `push_mute` (
	`account_id` text NOT NULL,
	`kind` text NOT NULL,
	PRIMARY KEY(`account_id`, `kind`)
);
--> statement-breakpoint
CREATE TABLE `push_subscription` (
	`endpoint` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`p256dh` text NOT NULL,
	`auth` text NOT NULL,
	`locale` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `push_subscription_account_idx` ON `push_subscription` (`account_id`,`created_at`);