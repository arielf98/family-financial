CREATE TABLE `agent_drafts` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace` text NOT NULL,
	`agent` text NOT NULL,
	`operation` text NOT NULL,
	`day` text NOT NULL,
	`input` text NOT NULL,
	`original` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created` integer NOT NULL,
	`reviewer` text,
	`reviewed` integer,
	`posted` text,
	FOREIGN KEY (`workspace`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`agent`,`operation`) REFERENCES `agent_requests`(`workspace`,`agent`,`operation`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`reviewer`) REFERENCES `members`(`workspace`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`posted`) REFERENCES `transactions`(`workspace`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "draft_input" CHECK(json_valid(input) AND json_valid(original) AND day=json_extract(input,'$.effectiveDate') AND version>0),
	CONSTRAINT "draft_state" CHECK((status='draft' AND reviewer IS NULL AND reviewed IS NULL AND posted IS NULL) OR (status IN ('approved','rejected') AND reviewer IS NOT NULL AND reviewed IS NOT NULL AND ((status='approved' AND posted IS NOT NULL AND posted=id) OR (status='rejected' AND posted IS NULL))))
);
--> statement-breakpoint
CREATE INDEX `draft_pending` ON `agent_drafts` (`workspace`,`status`,`day`);--> statement-breakpoint
CREATE INDEX `draft_queue` ON `agent_drafts` (`workspace`,`agent`,`created`,`id`);--> statement-breakpoint
CREATE TABLE `agent_keys` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace` text NOT NULL,
	`name` text NOT NULL,
	`issuer` text NOT NULL,
	`scopes` text NOT NULL,
	`digest` text NOT NULL,
	`generation` integer DEFAULT 1 NOT NULL,
	`created` integer NOT NULL,
	`expires` integer NOT NULL,
	`revoked` integer,
	`last_used` integer,
	FOREIGN KEY (`workspace`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`issuer`) REFERENCES `members`(`workspace`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "agent_fields" CHECK(generation>0 AND expires>created AND length(digest)=64 AND json_valid(scopes))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `agent_scope` ON `agent_keys` (`workspace`,`id`);--> statement-breakpoint
CREATE TABLE `agent_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace` text NOT NULL,
	`agent` text NOT NULL,
	`generation` integer NOT NULL,
	`operation` text NOT NULL,
	`digest` text NOT NULL,
	`response` text NOT NULL,
	`created` integer NOT NULL,
	FOREIGN KEY (`workspace`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`agent`) REFERENCES `agent_keys`(`workspace`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "agent_receipt" CHECK(generation>0 AND json_valid(response))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `agent_operation` ON `agent_requests` (`workspace`,`agent`,`operation`);