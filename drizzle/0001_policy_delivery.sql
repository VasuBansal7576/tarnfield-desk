CREATE TABLE `transfers` (
	`run` text NOT NULL,
	`case_id` text NOT NULL,
	`revision` integer NOT NULL,
	`source_digest` text NOT NULL,
	`payload` text NOT NULL,
	PRIMARY KEY(`run`, `case_id`, `revision`)
);
