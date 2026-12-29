ALTER TABLE `chart_identities` ADD `outdated` integer DEFAULT false NOT NULL;--> statement-breakpoint
-- The fingerprint of every bmson chart changed (docs/adr/0077-bmson-judge-rank-in-fingerprints.md), and the Registry
-- keeps no file of an identified chart to compute the new one from. Code from before the column reads the rows as ever.
UPDATE `chart_identities` SET `outdated` = 1 WHERE `format` = 'bmson';
