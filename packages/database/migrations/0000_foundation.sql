CREATE TABLE `audit` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace` text NOT NULL,
	`actor` text NOT NULL,
	`action` text NOT NULL,
	`resource` text NOT NULL,
	`created` integer NOT NULL,
	`request_id` text NOT NULL,
	`before` text,
	`after` text,
	`operation` text,
	`digest` text,
	FOREIGN KEY (`workspace`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`actor`) REFERENCES `members`(`workspace`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `audit_operation` ON `audit` (`workspace`,`actor`,`operation`);--> statement-breakpoint
CREATE INDEX `audit_resource` ON `audit` (`workspace`,`resource`,`created`);--> statement-breakpoint
CREATE TABLE `categories` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace` text NOT NULL,
	`name` text NOT NULL,
	`normalized` text NOT NULL,
	`kind` text NOT NULL,
	`color` text NOT NULL,
	`icon` text NOT NULL,
	`archived` integer DEFAULT 0 NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`parent` text,
	`merged` text,
	`label` text,
	FOREIGN KEY (`workspace`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`parent`) REFERENCES `categories`(`workspace`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`merged`) REFERENCES `categories`(`workspace`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "category_type" CHECK(kind in ('expense','income') AND (merged IS NULL OR (merged<>id AND archived=1)) AND (parent IS NULL OR parent<>id))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `category_scope` ON `categories` (`workspace`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `root_name` ON `categories` (`workspace`,`kind`,`normalized`) WHERE archived=0 AND parent IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `child_name` ON `categories` (`workspace`,`kind`,`parent`,`normalized`) WHERE archived=0 AND parent IS NOT NULL;--> statement-breakpoint
CREATE INDEX `category_children` ON `categories` (`workspace`,`parent`);--> statement-breakpoint
CREATE TABLE `challenges` (
	`id` text PRIMARY KEY NOT NULL,
	`challenge` text NOT NULL,
	`purpose` text NOT NULL,
	`principal` text NOT NULL,
	`origin` text NOT NULL,
	`expires` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `challenge_exp` ON `challenges` (`expires`);--> statement-breakpoint
CREATE TABLE `invitations` (
	`digest` text PRIMARY KEY NOT NULL,
	`workspace` text NOT NULL,
	`name` text NOT NULL,
	`role` text NOT NULL,
	`expires` integer NOT NULL,
	`issuer` text,
	`claimed` integer,
	FOREIGN KEY (`workspace`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`issuer`) REFERENCES `members`(`workspace`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "issuer_guard" CHECK((role='owner' AND issuer IS NULL) OR (role IN ('member','viewer') AND issuer IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX `invite_exp` ON `invitations` (`expires`);--> statement-breakpoint
CREATE TABLE `limits` (
	`bucket` text PRIMARY KEY NOT NULL,
	`count` integer NOT NULL,
	`expires` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `limit_exp` ON `limits` (`expires`);--> statement-breakpoint
CREATE TABLE `members` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace` text NOT NULL,
	`name` text NOT NULL,
	`role` text NOT NULL,
	`disabled` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`workspace`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "roles" CHECK(role IN ('owner','member','viewer'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `membership` ON `members` (`workspace`,`id`);--> statement-breakpoint
CREATE TABLE `passkeys` (
	`id` text PRIMARY KEY NOT NULL,
	`member` text NOT NULL,
	`public_key` text NOT NULL,
	`counter` integer NOT NULL,
	FOREIGN KEY (`member`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `keys_member` ON `passkeys` (`member`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`digest` text PRIMARY KEY NOT NULL,
	`member` text NOT NULL,
	`expires` integer NOT NULL,
	`created` integer NOT NULL,
	FOREIGN KEY (`member`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `session_exp` ON `sessions` (`expires`);--> statement-breakpoint
CREATE INDEX `sessions_member` ON `sessions` (`member`);--> statement-breakpoint
CREATE TABLE `wallets` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace` text NOT NULL,
	`name` text NOT NULL,
	`normalized` text NOT NULL,
	`kind` text NOT NULL,
	`color` text NOT NULL,
	`icon` text NOT NULL,
	`archived` integer DEFAULT 0 NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`owner` text NOT NULL,
	`included` integer NOT NULL,
	`opening` integer NOT NULL,
	`opened` text NOT NULL,
	FOREIGN KEY (`workspace`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`owner`) REFERENCES `members`(`workspace`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "positive_opening" CHECK(typeof(opening)='integer' AND opening BETWEEN 0 AND 999999999999),
	CONSTRAINT "archive_zero" CHECK(archived=0 OR opening=0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `wallet_name` ON `wallets` (`workspace`,`normalized`) WHERE archived=0;--> statement-breakpoint
CREATE UNIQUE INDEX `wallet_scope` ON `wallets` (`workspace`,`id`);--> statement-breakpoint
CREATE TABLE `workspaces` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL
);
