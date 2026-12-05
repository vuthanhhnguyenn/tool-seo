CREATE TABLE `competitor_comparisons` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`run_id` integer NOT NULL,
	`result` text NOT NULL,
	`method` text NOT NULL,
	`computed_at` text NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `competitor_runs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `competitor_comparisons_run_id_idx` ON `competitor_comparisons` (`run_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `competitor_comparisons_run_id_unique` ON `competitor_comparisons` (`run_id`);