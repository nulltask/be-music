-- Packages, Courses and difficulty tables may be private (docs/registry-spec.md section 3.3): their visibility
-- checks take 'private'. SQLite cannot change a CHECK, so each table is built again; the rebuild drops the search
-- triggers of 0017_search_fts, which are created again below. The FTS tables keep their rows, as the IDs and texts
-- are unchanged. Each table's rows are copied aside and inserted again only once the table is created under its own
-- name: the drop leaves the Editions, revisions and drafts that refer to it without their row until the end of the
-- transaction (deferred foreign keys), and inserting the rows back gives them their row again.
PRAGMA defer_foreign_keys = true;--> statement-breakpoint
CREATE TABLE `__old_courses` AS SELECT * FROM `courses`;--> statement-breakpoint
DROP TABLE `courses`;--> statement-breakpoint
CREATE TABLE `courses` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_publisher_id` text NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`visibility` text NOT NULL,
	`state` text DEFAULT 'draft' NOT NULL,
	`current_revision_id` text,
	`next_revision` integer DEFAULT 1 NOT NULL,
	`search_text` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`owner_publisher_id`) REFERENCES `publishers`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "courses_kind_check" CHECK("kind" in ('grade', 'expert', 'nonstop')),
	CONSTRAINT "courses_visibility_check" CHECK("visibility" in ('public', 'unlisted', 'private')),
	CONSTRAINT "courses_state_check" CHECK("state" in ('draft', 'published', 'yanked'))
);
--> statement-breakpoint
INSERT INTO `courses`("id", "owner_publisher_id", "slug", "name", "kind", "visibility", "state", "current_revision_id", "next_revision", "search_text", "created_at", "updated_at") SELECT "id", "owner_publisher_id", "slug", "name", "kind", "visibility", "state", "current_revision_id", "next_revision", "search_text", "created_at", "updated_at" FROM `__old_courses`;--> statement-breakpoint
DROP TABLE `__old_courses`;--> statement-breakpoint
CREATE UNIQUE INDEX `courses_slug_unique` ON `courses` (`slug`);--> statement-breakpoint
CREATE INDEX `courses_owner_idx` ON `courses` (`owner_publisher_id`);--> statement-breakpoint
CREATE TABLE `__old_difficulty_tables` AS SELECT * FROM `difficulty_tables`;--> statement-breakpoint
DROP TABLE `difficulty_tables`;--> statement-breakpoint
CREATE TABLE `difficulty_tables` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_publisher_id` text NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`symbol` text NOT NULL,
	`visibility` text NOT NULL,
	`state` text DEFAULT 'draft' NOT NULL,
	`current_revision_id` text,
	`next_revision` integer DEFAULT 1 NOT NULL,
	`search_text` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`owner_publisher_id`) REFERENCES `publishers`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "difficulty_tables_visibility_check" CHECK("visibility" in ('public', 'unlisted', 'private')),
	CONSTRAINT "difficulty_tables_state_check" CHECK("state" in ('draft', 'published', 'yanked'))
);
--> statement-breakpoint
INSERT INTO `difficulty_tables`("id", "owner_publisher_id", "slug", "name", "symbol", "visibility", "state", "current_revision_id", "next_revision", "search_text", "created_at", "updated_at") SELECT "id", "owner_publisher_id", "slug", "name", "symbol", "visibility", "state", "current_revision_id", "next_revision", "search_text", "created_at", "updated_at" FROM `__old_difficulty_tables`;--> statement-breakpoint
DROP TABLE `__old_difficulty_tables`;--> statement-breakpoint
CREATE UNIQUE INDEX `difficulty_tables_slug_unique` ON `difficulty_tables` (`slug`);--> statement-breakpoint
CREATE INDEX `difficulty_tables_owner_idx` ON `difficulty_tables` (`owner_publisher_id`);--> statement-breakpoint
CREATE TABLE `__old_packages` AS SELECT * FROM `packages`;--> statement-breakpoint
DROP TABLE `packages`;--> statement-breakpoint
CREATE TABLE `packages` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_publisher_id` text NOT NULL,
	`slug` text NOT NULL,
	`title` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`visibility` text NOT NULL,
	`state` text DEFAULT 'draft' NOT NULL,
	`current_edition_id` text,
	`next_revision` integer DEFAULT 1 NOT NULL,
	`search_text` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`owner_publisher_id`) REFERENCES `publishers`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "packages_visibility_check" CHECK("visibility" in ('public', 'unlisted', 'private')),
	CONSTRAINT "packages_state_check" CHECK("state" in ('draft', 'published', 'yanked'))
);
--> statement-breakpoint
INSERT INTO `packages`("id", "owner_publisher_id", "slug", "title", "description", "visibility", "state", "current_edition_id", "next_revision", "search_text", "created_at", "updated_at") SELECT "id", "owner_publisher_id", "slug", "title", "description", "visibility", "state", "current_edition_id", "next_revision", "search_text", "created_at", "updated_at" FROM `__old_packages`;--> statement-breakpoint
DROP TABLE `__old_packages`;--> statement-breakpoint
CREATE UNIQUE INDEX `packages_slug_unique` ON `packages` (`slug`);--> statement-breakpoint
CREATE INDEX `packages_owner_idx` ON `packages` (`owner_publisher_id`);--> statement-breakpoint
CREATE TRIGGER `packages_search_insert` AFTER INSERT ON `packages` BEGIN
  INSERT INTO `packages_search` (id, search_text) VALUES (new.id, new.search_text);
END;--> statement-breakpoint
CREATE TRIGGER `packages_search_update` AFTER UPDATE OF id, search_text ON `packages` BEGIN
  DELETE FROM `packages_search` WHERE packages_search match 'id : "' || old.id || '"';
  INSERT INTO `packages_search` (id, search_text) VALUES (new.id, new.search_text);
END;--> statement-breakpoint
CREATE TRIGGER `packages_search_delete` AFTER DELETE ON `packages` BEGIN
  DELETE FROM `packages_search` WHERE packages_search match 'id : "' || old.id || '"';
END;--> statement-breakpoint
CREATE TRIGGER `courses_search_insert` AFTER INSERT ON `courses` BEGIN
  INSERT INTO `courses_search` (id, search_text) VALUES (new.id, new.search_text);
END;--> statement-breakpoint
CREATE TRIGGER `courses_search_update` AFTER UPDATE OF id, search_text ON `courses` BEGIN
  DELETE FROM `courses_search` WHERE courses_search match 'id : "' || old.id || '"';
  INSERT INTO `courses_search` (id, search_text) VALUES (new.id, new.search_text);
END;--> statement-breakpoint
CREATE TRIGGER `courses_search_delete` AFTER DELETE ON `courses` BEGIN
  DELETE FROM `courses_search` WHERE courses_search match 'id : "' || old.id || '"';
END;--> statement-breakpoint
CREATE TRIGGER `difficulty_tables_search_insert` AFTER INSERT ON `difficulty_tables` BEGIN
  INSERT INTO `difficulty_tables_search` (id, search_text) VALUES (new.id, new.search_text);
END;--> statement-breakpoint
CREATE TRIGGER `difficulty_tables_search_update` AFTER UPDATE OF id, search_text ON `difficulty_tables` BEGIN
  DELETE FROM `difficulty_tables_search` WHERE difficulty_tables_search match 'id : "' || old.id || '"';
  INSERT INTO `difficulty_tables_search` (id, search_text) VALUES (new.id, new.search_text);
END;--> statement-breakpoint
CREATE TRIGGER `difficulty_tables_search_delete` AFTER DELETE ON `difficulty_tables` BEGIN
  DELETE FROM `difficulty_tables_search` WHERE difficulty_tables_search match 'id : "' || old.id || '"';
END;
