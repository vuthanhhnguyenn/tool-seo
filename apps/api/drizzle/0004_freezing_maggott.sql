CREATE TABLE `keywords` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`run_id` integer NOT NULL,
	`text` text NOT NULL,
	`source` text NOT NULL,
	`status` text NOT NULL,
	`group_id` text NOT NULL,
	`cluster_id` text NOT NULL,
	`drop_reason` text,
	`confidence` real,
	`reason` text,
	`volume` integer,
	`serp_state` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `research_runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`seeds` text NOT NULL,
	`group_id` integer NOT NULL,
	`status` text NOT NULL,
	`budget` integer NOT NULL,
	`auto` integer NOT NULL,
	`notes` text NOT NULL,
	`error` text,
	`started_by` text NOT NULL,
	`created_at` text NOT NULL
);
