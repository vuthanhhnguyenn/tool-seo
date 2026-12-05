CREATE TABLE `competitor_domain_keywords` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`run_id` integer NOT NULL,
	`keyword` text NOT NULL,
	`rank_group` integer NOT NULL,
	`rank_absolute` integer,
	`search_volume` integer,
	`url` text NOT NULL,
	`title` text,
	`provider` text NOT NULL,
	`location_name` text NOT NULL,
	`language_name` text NOT NULL,
	`fetched_at` text NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `competitor_runs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `competitor_domain_keywords_run_id_idx` ON `competitor_domain_keywords` (`run_id`);--> statement-breakpoint
CREATE INDEX `competitor_domain_keywords_keyword_idx` ON `competitor_domain_keywords` (`keyword`);--> statement-breakpoint
CREATE UNIQUE INDEX `competitor_domain_keywords_run_keyword_url_idx` ON `competitor_domain_keywords` (`run_id`,`keyword`,`url`);--> statement-breakpoint
ALTER TABLE `competitor_runs` ADD `research_mode` text DEFAULT 'cluster' NOT NULL;