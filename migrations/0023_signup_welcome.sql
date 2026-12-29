ALTER TABLE `signups` ADD `welcome_sent_at` integer;--> statement-breakpoint
ALTER TABLE `signups` ADD `welcome_claimed_at` integer;--> statement-breakpoint
ALTER TABLE `signups` ADD `welcome_attempts` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `signups` ADD `welcome_error` text;--> statement-breakpoint
ALTER TABLE `signups` ADD `unsubscribed_at` integer;