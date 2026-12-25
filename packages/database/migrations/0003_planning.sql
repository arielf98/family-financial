CREATE TABLE `budget_items` (
	`workspace` text NOT NULL,
	`month` text NOT NULL,
	`category` text NOT NULL,
	`amount` integer NOT NULL,
	FOREIGN KEY (`workspace`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`month`) REFERENCES `budget_months`(`workspace`,`month`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`category`) REFERENCES `categories`(`workspace`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "budget_integer" CHECK(typeof(amount)='integer' AND amount BETWEEN 0 AND 999999999999)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `item_scope` ON `budget_items` (`workspace`,`month`,`category`);--> statement-breakpoint
CREATE TABLE `budget_months` (
	`workspace` text NOT NULL,
	`month` text NOT NULL,
	`overall` integer,
	FOREIGN KEY (`workspace`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "budget_cap" CHECK(overall IS NULL OR (typeof(overall)='integer' AND overall BETWEEN 0 AND 999999999999))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `budget_scope` ON `budget_months` (`workspace`,`month`);--> statement-breakpoint
CREATE TABLE `goal_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace` text NOT NULL,
	`goal` text NOT NULL,
	`day` text NOT NULL,
	`delta` integer NOT NULL,
	`actor` text NOT NULL,
	`transfer` text,
	`note` text NOT NULL,
	`created` integer NOT NULL,
	FOREIGN KEY (`workspace`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`goal`) REFERENCES `savings_goals`(`workspace`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`actor`) REFERENCES `members`(`workspace`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`transfer`) REFERENCES `transactions`(`workspace`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "goal_delta" CHECK(typeof(delta)='integer' AND delta<>0 AND delta BETWEEN -999999999999 AND 999999999999 AND (transfer IS NULL OR delta>0))
);
--> statement-breakpoint
CREATE INDEX `goal_days` ON `goal_entries` (`workspace`,`goal`,`day`);--> statement-breakpoint
CREATE UNIQUE INDEX `goal_transfer` ON `goal_entries` (`workspace`,`transfer`);--> statement-breakpoint
CREATE TABLE `savings_goals` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace` text NOT NULL,
	`name` text NOT NULL,
	`description` text NOT NULL,
	`start` text NOT NULL,
	`due` text NOT NULL,
	`target` integer NOT NULL,
	`monthly` integer NOT NULL,
	`wallet` text,
	`paused` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`workspace`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`wallet`) REFERENCES `wallets`(`workspace`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "goal_fields" CHECK(typeof(target)='integer' AND target BETWEEN 1 AND 999999999999 AND typeof(monthly)='integer' AND monthly BETWEEN 0 AND 999999999999 AND paused IN (0,1) AND due>=start)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `goal_scope` ON `savings_goals` (`workspace`,`id`);--> statement-breakpoint
CREATE TABLE `review_notes` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace` text NOT NULL,
	`month` text NOT NULL,
	`actor` text NOT NULL,
	`message` text NOT NULL,
	`created` integer NOT NULL,
	FOREIGN KEY (`workspace`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`actor`) REFERENCES `members`(`workspace`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `note_scope` ON `review_notes` (`workspace`,`month`,`created`);--> statement-breakpoint
CREATE TABLE `reconciliations` (
	`workspace` text NOT NULL,
	`month` text NOT NULL,
	`wallet` text NOT NULL,
	`observed` integer NOT NULL,
	`expected` integer NOT NULL,
	`actor` text NOT NULL,
	`created` integer NOT NULL,
	FOREIGN KEY (`workspace`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`wallet`) REFERENCES `wallets`(`workspace`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`actor`) REFERENCES `members`(`workspace`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "observation_integer" CHECK(typeof(observed)='integer' AND typeof(expected)='integer')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reconcile_scope` ON `reconciliations` (`workspace`,`month`,`wallet`);--> statement-breakpoint
CREATE TABLE `close_snapshots` (
	`workspace` text NOT NULL,
	`month` text NOT NULL,
	`revision` integer NOT NULL,
	`actor` text NOT NULL,
	`created` integer NOT NULL,
	`report` text NOT NULL,
	FOREIGN KEY (`workspace`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`actor`) REFERENCES `members`(`workspace`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`month`) REFERENCES `financial_periods`(`workspace`,`month`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `close_scope` ON `close_snapshots` (`workspace`,`month`,`revision`);