ALTER TABLE `signups` ADD `language` text DEFAULT 'en' NOT NULL;--> statement-breakpoint
ALTER TABLE `signups` ADD `interests` text;--> statement-breakpoint
ALTER TABLE `signups` ADD `wish` text;--> statement-breakpoint
ALTER TABLE `signups` ADD `answered_at` integer;