CREATE TABLE `competitor_insights` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`run_id` integer NOT NULL,
	`ai` text NOT NULL,
	`ai_reason` text,
	`edited` text,
	`edited_by` text,
	`edited_at` text,
	`prompt_version` text NOT NULL,
	`model` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `competitor_runs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `competitor_insights_run_id_idx` ON `competitor_insights` (`run_id`);--> statement-breakpoint
CREATE INDEX `competitor_insights_created_at_idx` ON `competitor_insights` (`created_at`);--> statement-breakpoint
CREATE TABLE `competitor_page_sections` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`page_id` integer NOT NULL,
	`tag` text NOT NULL,
	`text` text NOT NULL,
	`position` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`page_id`) REFERENCES `competitor_pages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `competitor_page_sections_page_id_idx` ON `competitor_page_sections` (`page_id`);--> statement-breakpoint
CREATE INDEX `competitor_page_sections_tag_idx` ON `competitor_page_sections` (`tag`);--> statement-breakpoint
CREATE TABLE `competitor_pages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`run_id` integer NOT NULL,
	`url` text NOT NULL,
	`domain` text NOT NULL,
	`title` text,
	`h1` text,
	`page_type` text NOT NULL,
	`http_status` integer,
	`word_count` integer,
	`crawl_error` text,
	`fetched_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `competitor_runs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `competitor_pages_run_id_idx` ON `competitor_pages` (`run_id`);--> statement-breakpoint
CREATE INDEX `competitor_pages_domain_idx` ON `competitor_pages` (`domain`);--> statement-breakpoint
CREATE INDEX `competitor_pages_url_idx` ON `competitor_pages` (`url`);--> statement-breakpoint
CREATE TABLE `competitor_runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`cluster_id` integer NOT NULL,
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
CREATE INDEX `competitor_runs_cluster_id_idx` ON `competitor_runs` (`cluster_id`);--> statement-breakpoint
CREATE INDEX `competitor_runs_status_idx` ON `competitor_runs` (`status`);--> statement-breakpoint
CREATE INDEX `competitor_runs_created_at_idx` ON `competitor_runs` (`created_at`);