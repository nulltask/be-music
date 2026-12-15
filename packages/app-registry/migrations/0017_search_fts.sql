-- Full-text search over each public list's `search_text` (docs/registry-spec.md section 8): an FTS5 table per list
-- with the trigram tokenizer, so a search of three or more characters finds any part of the text, in any script,
-- through an index. Triggers keep each table in step with its source; a row is found again by its `id`, which the
-- tokenizer indexes too, so an update or delete reads the index rather than the whole table. A migration that
-- rebuilds one of these tables drops its triggers and must create them again.
CREATE VIRTUAL TABLE `tracks_search` USING fts5(id, search_text, tokenize = 'trigram');--> statement-breakpoint
INSERT INTO `tracks_search` (id, search_text) SELECT id, search_text FROM `tracks`;--> statement-breakpoint
CREATE TRIGGER `tracks_search_insert` AFTER INSERT ON `tracks` BEGIN
  INSERT INTO `tracks_search` (id, search_text) VALUES (new.id, new.search_text);
END;--> statement-breakpoint
CREATE TRIGGER `tracks_search_update` AFTER UPDATE OF id, search_text ON `tracks` BEGIN
  DELETE FROM `tracks_search` WHERE tracks_search match 'id : "' || old.id || '"';
  INSERT INTO `tracks_search` (id, search_text) VALUES (new.id, new.search_text);
END;--> statement-breakpoint
CREATE TRIGGER `tracks_search_delete` AFTER DELETE ON `tracks` BEGIN
  DELETE FROM `tracks_search` WHERE tracks_search match 'id : "' || old.id || '"';
END;--> statement-breakpoint
CREATE VIRTUAL TABLE `packages_search` USING fts5(id, search_text, tokenize = 'trigram');--> statement-breakpoint
INSERT INTO `packages_search` (id, search_text) SELECT id, search_text FROM `packages`;--> statement-breakpoint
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
CREATE VIRTUAL TABLE `courses_search` USING fts5(id, search_text, tokenize = 'trigram');--> statement-breakpoint
INSERT INTO `courses_search` (id, search_text) SELECT id, search_text FROM `courses`;--> statement-breakpoint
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
CREATE VIRTUAL TABLE `difficulty_tables_search` USING fts5(id, search_text, tokenize = 'trigram');--> statement-breakpoint
INSERT INTO `difficulty_tables_search` (id, search_text) SELECT id, search_text FROM `difficulty_tables`;--> statement-breakpoint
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
