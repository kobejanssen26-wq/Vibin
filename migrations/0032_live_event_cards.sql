ALTER TABLE `activities` ADD `event_sessions` text;--> statement-breakpoint
ALTER TABLE `activities` ADD `event_ends_at` integer;--> statement-breakpoint
CREATE INDEX `activities_event_ends_at_idx` ON `activities` (`event_ends_at`);--> statement-breakpoint
ALTER TABLE `events` ADD `sessions` text;
--> statement-breakpoint
ALTER TABLE `events` ADD `min_age` integer;--> statement-breakpoint
INSERT OR IGNORE INTO `providers` (`id`, `name`, `kind`) VALUES ('provider_events', 'Live events', 'event_api');--> statement-breakpoint
INSERT OR IGNORE INTO `event_sources` (`id`, `name`, `kind`, `enabled`, `trust`, `config`, `sync_every_min`) VALUES ('evsrc_uitdatabank', 'UiTdatabank', 'uitdatabank', 1, 'trusted', '{}', 1440), ('evsrc_ticketmaster', 'Ticketmaster', 'ticketmaster', 1, 'trusted', '{}', 1440);
