CREATE TABLE discovery_generations (feed TEXT PRIMARY KEY, token TEXT NOT NULL);
--> statement-breakpoint
INSERT INTO discovery_generations VALUES ('new',lower(hex(randomblob(16)))), ('packages',lower(hex(randomblob(16))));
--> statement-breakpoint
CREATE TRIGGER discovery_releases_insert AFTER INSERT ON releases
WHEN (NEW.visibility = 'public' AND NEW.state = 'published') BEGIN
  UPDATE discovery_generations SET token = lower(hex(randomblob(16))) WHERE feed = 'new';
END;
--> statement-breakpoint
CREATE TRIGGER discovery_releases_update AFTER UPDATE ON releases
WHEN (OLD.visibility = 'public' AND OLD.state = 'published') OR (NEW.visibility = 'public' AND NEW.state = 'published') BEGIN
  UPDATE discovery_generations SET token = lower(hex(randomblob(16))) WHERE feed = 'new';
END;
--> statement-breakpoint
CREATE TRIGGER discovery_releases_delete AFTER DELETE ON releases
WHEN (OLD.visibility = 'public' AND OLD.state = 'published') BEGIN
  UPDATE discovery_generations SET token = lower(hex(randomblob(16))) WHERE feed = 'new';
END;
--> statement-breakpoint
CREATE TRIGGER discovery_distributions_insert AFTER INSERT ON distributions BEGIN
  UPDATE discovery_generations SET token = lower(hex(randomblob(16))) WHERE feed = 'new';
END;
--> statement-breakpoint
CREATE TRIGGER discovery_distributions_update AFTER UPDATE ON distributions BEGIN
  UPDATE discovery_generations SET token = lower(hex(randomblob(16))) WHERE feed = 'new';
END;
--> statement-breakpoint
CREATE TRIGGER discovery_distributions_delete AFTER DELETE ON distributions BEGIN
  UPDATE discovery_generations SET token = lower(hex(randomblob(16))) WHERE feed = 'new';
END;
--> statement-breakpoint
CREATE TRIGGER discovery_tracks_update AFTER UPDATE OF TITLE, ARTIST ON tracks BEGIN
  UPDATE discovery_generations SET token = lower(hex(randomblob(16))) WHERE feed = 'new';
END;
--> statement-breakpoint
CREATE TRIGGER discovery_tracks_delete AFTER DELETE ON tracks BEGIN
  UPDATE discovery_generations SET token = lower(hex(randomblob(16))) WHERE feed = 'new';
END;
--> statement-breakpoint
CREATE TRIGGER discovery_publishers_update AFTER UPDATE OF STATUS, DISPLAY_NAME, KIND ON publishers BEGIN
  UPDATE discovery_generations SET token = lower(hex(randomblob(16)));
END;
--> statement-breakpoint
CREATE TRIGGER discovery_publishers_delete AFTER DELETE ON publishers BEGIN
  UPDATE discovery_generations SET token = lower(hex(randomblob(16)));
END;
--> statement-breakpoint
CREATE TRIGGER discovery_drafts_update AFTER UPDATE OF ADD_ON_RELEASE_ID ON drafts BEGIN
  UPDATE discovery_generations SET token = lower(hex(randomblob(16))) WHERE feed = 'new';
END;
--> statement-breakpoint
CREATE TRIGGER discovery_drafts_delete AFTER DELETE ON drafts BEGIN
  UPDATE discovery_generations SET token = lower(hex(randomblob(16))) WHERE feed = 'new';
END;
--> statement-breakpoint
CREATE TRIGGER discovery_packages_insert AFTER INSERT ON packages
WHEN (NEW.visibility = 'public' AND NEW.state = 'published') BEGIN
  UPDATE discovery_generations SET token = lower(hex(randomblob(16))) WHERE feed = 'packages';
END;
--> statement-breakpoint
CREATE TRIGGER discovery_packages_update AFTER UPDATE ON packages
WHEN (OLD.visibility = 'public' AND OLD.state = 'published') OR (NEW.visibility = 'public' AND NEW.state = 'published') BEGIN
  UPDATE discovery_generations SET token = lower(hex(randomblob(16))) WHERE feed = 'packages';
END;
--> statement-breakpoint
CREATE TRIGGER discovery_packages_delete AFTER DELETE ON packages
WHEN (OLD.visibility = 'public' AND OLD.state = 'published') BEGIN
  UPDATE discovery_generations SET token = lower(hex(randomblob(16))) WHERE feed = 'packages';
END;
