CREATE TABLE `clusters` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`run_id` integer NOT NULL,
	`name` text NOT NULL,
	`head_keyword_id` text NOT NULL,
	`intent` text NOT NULL,
	`reason` text NOT NULL,
	`evidence` text NOT NULL,
	`own_position` integer,
	`flagged` integer NOT NULL
);
