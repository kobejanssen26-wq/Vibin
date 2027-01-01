ALTER TABLE `group_members` ADD `wish_lat` integer;--> statement-breakpoint
ALTER TABLE `group_members` ADD `wish_lng` integer;--> statement-breakpoint
ALTER TABLE `group_members` ADD `wish_place` text;--> statement-breakpoint
ALTER TABLE `group_members` ADD `wish_radius_km` integer;--> statement-breakpoint
ALTER TABLE `group_members` ADD `wish_budget` text;--> statement-breakpoint
ALTER TABLE `group_settings` ADD `own_wishes` integer DEFAULT 0 NOT NULL;