PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_competitor_runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`cluster_id` integer,
	`cluster_name` text NOT NULL,
	`intent` text,
	`focus_keyword` text NOT NULL,
	`secondary_keywords` text NOT NULL,
	`status` text NOT NULL,
	`selected_urls` text NOT NULL,
	`notes` text NOT NULL,
	`error` text,
	`started_by` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_competitor_runs`("id", "cluster_id", "cluster_name", "intent", "focus_keyword", "secondary_keywords", "status", "selected_urls", "notes", "error", "started_by", "created_at", "updated_at") SELECT "id", "cluster_id", "cluster_name", "intent", "focus_keyword", "secondary_keywords", "status", "selected_urls", "notes", "error", "started_by", "created_at", "updated_at" FROM `competitor_runs`;--> statement-breakpoint
DROP TABLE `competitor_runs`;--> statement-breakpoint
ALTER TABLE `__new_competitor_runs` RENAME TO `competitor_runs`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `competitor_runs_cluster_id_idx` ON `competitor_runs` (`cluster_id`);--> statement-breakpoint
CREATE INDEX `competitor_runs_status_idx` ON `competitor_runs` (`status`);--> statement-breakpoint
CREATE INDEX `competitor_runs_created_at_idx` ON `competitor_runs` (`created_at`);