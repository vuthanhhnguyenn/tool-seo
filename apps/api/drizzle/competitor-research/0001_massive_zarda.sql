ALTER TABLE `competitor_pages` ADD `snippet` text;--> statement-breakpoint
ALTER TABLE `competitor_pages` ADD `position` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `competitor_pages_run_url_idx` ON `competitor_pages` (`run_id`,`url`);