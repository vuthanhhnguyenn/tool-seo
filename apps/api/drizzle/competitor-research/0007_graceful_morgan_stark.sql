CREATE TABLE `competitor_candidate_reviews` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`candidate_id` integer NOT NULL,
	`round_id` integer NOT NULL,
	`provider` text NOT NULL,
	`model` text NOT NULL,
	`verdict` text NOT NULL,
	`product_fit` text NOT NULL,
	`business_fit` text NOT NULL,
	`intent` text NOT NULL,
	`content_type` text NOT NULL,
	`reason` text NOT NULL,
	`evidence_ids` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`candidate_id`) REFERENCES `competitor_keyword_candidates`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`round_id`) REFERENCES `competitor_review_rounds`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `competitor_candidate_reviews_candidate_id_idx` ON `competitor_candidate_reviews` (`candidate_id`);--> statement-breakpoint
CREATE INDEX `competitor_candidate_reviews_round_id_idx` ON `competitor_candidate_reviews` (`round_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `competitor_candidate_reviews_unique` ON `competitor_candidate_reviews` (`candidate_id`,`round_id`,`provider`);--> statement-breakpoint
CREATE TABLE `competitor_keyword_candidates` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`run_id` integer NOT NULL,
	`keyword` text NOT NULL,
	`normalized_key` text NOT NULL,
	`variants` text NOT NULL,
	`evidence` text NOT NULL,
	`metrics` text NOT NULL,
	`intent_hint` text,
	`intent` text NOT NULL,
	`content_type` text NOT NULL,
	`decision` text NOT NULL,
	`consensus` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `competitor_runs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `competitor_keyword_candidates_run_id_idx` ON `competitor_keyword_candidates` (`run_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `competitor_keyword_candidates_run_key_unique` ON `competitor_keyword_candidates` (`run_id`,`normalized_key`);--> statement-breakpoint
CREATE TABLE `competitor_page_classifications` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`run_id` integer NOT NULL,
	`page_id` integer NOT NULL,
	`kind` text NOT NULL,
	`intent` text NOT NULL,
	`confidence` real NOT NULL,
	`method` text NOT NULL,
	`signals` text NOT NULL,
	`ambiguous` integer NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `competitor_runs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`page_id`) REFERENCES `competitor_pages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `competitor_page_classifications_run_id_idx` ON `competitor_page_classifications` (`run_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `competitor_page_classifications_page_id_unique` ON `competitor_page_classifications` (`page_id`);--> statement-breakpoint
CREATE TABLE `competitor_review_calls` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`round_id` integer NOT NULL,
	`provider` text NOT NULL,
	`model` text NOT NULL,
	`batch` integer NOT NULL,
	`status` text NOT NULL,
	`valid_items` integer NOT NULL,
	`invalid_items` integer NOT NULL,
	`error` text,
	`prompt_version` text NOT NULL,
	`started_at` text NOT NULL,
	`finished_at` text,
	FOREIGN KEY (`round_id`) REFERENCES `competitor_review_rounds`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `competitor_review_calls_round_id_idx` ON `competitor_review_calls` (`round_id`);--> statement-breakpoint
CREATE TABLE `competitor_review_rounds` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`run_id` integer NOT NULL,
	`status` text NOT NULL,
	`providers` text NOT NULL,
	`candidate_count` integer NOT NULL,
	`planned_calls` integer NOT NULL,
	`error` text,
	`started_by` text NOT NULL,
	`created_at` text NOT NULL,
	`finished_at` text,
	FOREIGN KEY (`run_id`) REFERENCES `competitor_runs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `competitor_review_rounds_run_id_idx` ON `competitor_review_rounds` (`run_id`);--> statement-breakpoint
ALTER TABLE `competitor_pages` ADD `content_excerpt` text;--> statement-breakpoint
ALTER TABLE `competitor_pages` ADD `schema_types` text;