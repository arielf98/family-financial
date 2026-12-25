CREATE TABLE `import_rows` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace` text NOT NULL,
	`batch` text NOT NULL,
	`position` integer NOT NULL,
	`line` integer NOT NULL,
	`day` text NOT NULL,
	`amount` integer NOT NULL,
	`kind` text NOT NULL,
	`category` text NOT NULL,
	`description` text NOT NULL,
	`merchant` text NOT NULL,
	`reference` text NOT NULL,
	FOREIGN KEY (`workspace`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`batch`) REFERENCES `import_batches`(`workspace`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`category`) REFERENCES `categories`(`workspace`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "row_shape" CHECK(kind IN ('income','expense') AND position BETWEEN 0 AND 299 AND typeof(amount)='integer' AND amount BETWEEN 1 AND 999999999999 AND date(day,'+0 days') IS day)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `batch_position` ON `import_rows` (`workspace`,`batch`,`position`);--> statement-breakpoint
CREATE UNIQUE INDEX `batch_line` ON `import_rows` (`workspace`,`batch`,`line`);--> statement-breakpoint
CREATE INDEX `batch_reference` ON `import_rows` (`workspace`,`batch`,`reference`);--> statement-breakpoint
CREATE INDEX `batch_match` ON `import_rows` (`workspace`,`batch`,`day`,`amount`,`kind`);--> statement-breakpoint
CREATE TABLE `import_batches` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace` text NOT NULL,
	`wallet` text NOT NULL,
	`actor` text NOT NULL,
	`filename` text NOT NULL,
	`manifest` text NOT NULL,
	`expected` integer NOT NULL,
	`total` integer NOT NULL,
	`status` text DEFAULT 'staged' NOT NULL,
	`created` integer NOT NULL,
	`accepted` integer DEFAULT 0 NOT NULL,
	`duplicates` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`workspace`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`wallet`) REFERENCES `wallets`(`workspace`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`actor`) REFERENCES `members`(`workspace`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "batch_state" CHECK(status IN ('staged','posted','reversed') AND expected BETWEEN 1 AND 300 AND total BETWEEN expected AND 300 AND accepted BETWEEN 0 AND expected)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `batch_scope` ON `import_batches` (`workspace`,`id`);--> statement-breakpoint
CREATE INDEX `batch_recent` ON `import_batches` (`workspace`,`created`);--> statement-breakpoint
ALTER TABLE `transactions` ADD `recurrence` text;--> statement-breakpoint
CREATE INDEX `tx_reference` ON `transactions` (`workspace`,`wallet`,`reference`,`status`);