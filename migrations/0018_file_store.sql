CREATE TABLE `doc_file_chunks` (
	`file_id` text NOT NULL,
	`seq` integer NOT NULL,
	`data` blob NOT NULL,
	PRIMARY KEY(`file_id`, `seq`),
	FOREIGN KEY (`file_id`) REFERENCES `doc_files`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `doc_files` (
	`id` text PRIMARY KEY NOT NULL,
	`folder_id` text NOT NULL,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`ext` text DEFAULT '' NOT NULL,
	`mime` text NOT NULL,
	`size` integer NOT NULL,
	`sha256` text NOT NULL,
	`company_id` text,
	`link_type` text,
	`link_id` text,
	`note` text DEFAULT '' NOT NULL,
	`uploaded_by` text,
	`complete` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	`deleted_at` integer,
	`deleted_by` text,
	FOREIGN KEY (`folder_id`) REFERENCES `doc_folders`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `doc_files_name_unq` ON `doc_files` (`folder_id`,`name_key`) WHERE "doc_files"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX `doc_files_company_idx` ON `doc_files` (`company_id`);--> statement-breakpoint
CREATE INDEX `doc_files_link_idx` ON `doc_files` (`link_type`,`link_id`);--> statement-breakpoint
CREATE INDEX `doc_files_created_idx` ON `doc_files` (`created_at`);--> statement-breakpoint
CREATE TABLE `doc_folders` (
	`id` text PRIMARY KEY NOT NULL,
	`parent_id` text,
	`parent_key` text DEFAULT '' NOT NULL,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`area` text DEFAULT 'general' NOT NULL,
	`company_id` text,
	`system_key` text,
	`created_by` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`deleted_at` integer,
	`deleted_by` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `doc_folders_name_unq` ON `doc_folders` (`parent_key`,`name_key`) WHERE "doc_folders"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX `doc_folders_parent_idx` ON `doc_folders` (`parent_id`);--> statement-breakpoint
CREATE INDEX `doc_folders_company_idx` ON `doc_folders` (`company_id`);