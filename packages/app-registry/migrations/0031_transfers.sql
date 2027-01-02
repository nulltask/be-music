CREATE TABLE `transfers` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`target_id` text NOT NULL,
	`from_publisher_id` text NOT NULL,
	`to_publisher_id` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`offered_by_account_sub` text NOT NULL,
	`created_at` integer NOT NULL,
	`decided_by_account_sub` text,
	`decided_at` integer,
	FOREIGN KEY (`from_publisher_id`) REFERENCES `publishers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`to_publisher_id`) REFERENCES `publishers`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "transfers_kind_check" CHECK("transfers"."kind" in ('track', 'package')),
	CONSTRAINT "transfers_status_check" CHECK("transfers"."status" in ('pending', 'accepted', 'declined', 'cancelled'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `transfers_pending_unique` ON `transfers` (`kind`,`target_id`) WHERE status = 'pending';--> statement-breakpoint
CREATE INDEX `transfers_to_idx` ON `transfers` (`to_publisher_id`,`status`);--> statement-breakpoint
CREATE INDEX `transfers_from_idx` ON `transfers` (`from_publisher_id`,`status`);