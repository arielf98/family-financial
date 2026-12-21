CREATE TABLE `financial_periods` (
	`workspace` text NOT NULL,
	`month` text NOT NULL,
	`closed` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`workspace`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "period_close" CHECK(closed in (0,1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `period_scope` ON `financial_periods` (`workspace`,`month`);--> statement-breakpoint
CREATE TABLE `transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace` text NOT NULL,
	`kind` text NOT NULL,
	`amount` integer NOT NULL,
	`day` text NOT NULL,
	`wallet` text NOT NULL,
	`destination` text,
	`category` text,
	`member` text NOT NULL,
	`creator` text NOT NULL,
	`created` integer NOT NULL,
	`source` text DEFAULT 'manual' NOT NULL,
	`status` text DEFAULT 'posted' NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`merchant` text DEFAULT '' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`tags` text DEFAULT '' NOT NULL,
	`reference` text DEFAULT '' NOT NULL,
	`classification` text,
	`related` text,
	`replaces` text,
	FOREIGN KEY (`workspace`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`wallet`) REFERENCES `wallets`(`workspace`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`destination`) REFERENCES `wallets`(`workspace`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`category`) REFERENCES `categories`(`workspace`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`member`) REFERENCES `members`(`workspace`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`creator`) REFERENCES `members`(`workspace`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`related`) REFERENCES `transactions`(`workspace`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace`,`replaces`) REFERENCES `transactions`(`workspace`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "tx_integer" CHECK(typeof(amount)='integer' AND amount BETWEEN 1 AND 999999999999),
	CONSTRAINT "tx_day" CHECK(length(day)=10 AND date(day,'+0 days') IS day),
	CONSTRAINT "tx_status" CHECK(status IN ('posted','voided','draft','rejected','pending_review')),
	CONSTRAINT "tx_shape" CHECK((kind='transfer' AND destination IS NOT NULL AND destination<>wallet AND category IS NULL AND related IS NULL)
 OR (destination IS NULL AND (
 (kind IN ('income','expense') AND category IS NOT NULL AND related IS NULL)
 OR (kind='refund' AND category IS NOT NULL AND related IS NOT NULL)
 OR (kind='fee' AND related IS NOT NULL AND category IS NULL)
 OR (kind='opening' AND category IS NULL AND related IS NULL AND status='posted' AND source='system')
 )))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tx_scope` ON `transactions` (`workspace`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `tx_opening` ON `transactions` (`workspace`,`wallet`) WHERE kind='opening';--> statement-breakpoint
CREATE UNIQUE INDEX `tx_replaced` ON `transactions` (`workspace`,`replaces`);--> statement-breakpoint
CREATE UNIQUE INDEX `tx_fee` ON `transactions` (`workspace`,`related`) WHERE kind='fee';--> statement-breakpoint
CREATE INDEX `tx_dates` ON `transactions` (`workspace`,`day`,`created`,`id`);--> statement-breakpoint
CREATE INDEX `tx_posted` ON `transactions` (`workspace`,`status`,`day`);--> statement-breakpoint
CREATE INDEX `tx_wallet` ON `transactions` (`workspace`,`wallet`,`status`,`day`);--> statement-breakpoint
CREATE INDEX `tx_destination` ON `transactions` (`workspace`,`destination`,`status`,`day`);--> statement-breakpoint
CREATE INDEX `tx_categories` ON `transactions` (`workspace`,`category`,`status`,`day`);--> statement-breakpoint
CREATE INDEX `tx_related` ON `transactions` (`workspace`,`related`,`status`);--> statement-breakpoint
ALTER TABLE `workspaces` ADD `revision` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
-- One immutable opening per non-empty legacy wallet. Keep the original civil date.
INSERT INTO transactions(id,workspace,kind,amount,day,wallet,member,creator,created,source)
SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-8'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))),
 w.workspace,'opening',w.opening,w.opened,w.id,w.owner,
 coalesce((SELECT a.actor FROM audit a WHERE a.workspace=w.workspace AND a.resource=w.id AND a.action='create-wallet' LIMIT 1),w.owner),
 unixepoch(),'system'
FROM wallets w WHERE w.opening>0;
--> statement-breakpoint
-- Retire the Phase 1 field. Its old archive constraint now always passes.
UPDATE wallets SET opening=0 WHERE opening<>0;
--> statement-breakpoint
CREATE VIEW movements AS
 SELECT workspace,wallet,day,
 CASE WHEN kind IN ('expense','fee','transfer') THEN -amount ELSE amount END AS delta
 FROM transactions WHERE status='posted'
 UNION ALL
 SELECT workspace,destination AS wallet,day,amount AS delta
 FROM transactions WHERE status='posted' AND kind='transfer';
