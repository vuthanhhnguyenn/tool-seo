ALTER TABLE `keywords` ADD `seen_in` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `keywords` ADD `doubtful` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `research_runs` ADD `progress` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `research_runs` ADD `progress_label` text;