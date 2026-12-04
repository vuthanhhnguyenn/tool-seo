CREATE TABLE `serp_cache` (
	`key` text PRIMARY KEY NOT NULL,
	`results` text NOT NULL,
	`fetched_at` text NOT NULL
);
