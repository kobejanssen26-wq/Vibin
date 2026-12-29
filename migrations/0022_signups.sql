CREATE TABLE `landing_daily` (
	`day` text NOT NULL,
	`source` text DEFAULT '' NOT NULL,
	`campaign` text DEFAULT '' NOT NULL,
	`views` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`day`, `source`, `campaign`)
);
--> statement-breakpoint
CREATE TABLE `signups` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`email` text NOT NULL,
	`name` text,
	`company` text,
	`website` text,
	`message` text,
	`utm_source` text,
	`utm_medium` text,
	`utm_campaign` text,
	`utm_content` text,
	`referrer` text,
	`consent_version` text NOT NULL,
	`status` text DEFAULT 'new' NOT NULL,
	`handled_at` integer,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `signups_kind_email_uq` ON `signups` (`kind`,`email`);--> statement-breakpoint
CREATE INDEX `signups_created_idx` ON `signups` (`created_at`);--> statement-breakpoint
CREATE INDEX `signups_kind_created_idx` ON `signups` (`kind`,`created_at`);