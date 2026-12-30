CREATE TABLE `desks` (
	`key` text PRIMARY KEY NOT NULL,
	`run` text NOT NULL,
	`actor` text NOT NULL,
	`created` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `journal` (
	`run` text NOT NULL,
	`case_id` text NOT NULL,
	`revision` integer NOT NULL,
	`event_time` integer NOT NULL,
	`state` text NOT NULL,
	`entry` text NOT NULL,
	`previous` text NOT NULL,
	`digest` text NOT NULL,
	PRIMARY KEY(`run`, `case_id`, `revision`)
);
--> statement-breakpoint
CREATE INDEX `events_by_time` ON `journal` (`run`,`event_time`);