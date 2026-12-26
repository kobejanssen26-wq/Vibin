CREATE TABLE `contract_events` (
	`id` text PRIMARY KEY NOT NULL,
	`contract_id` text NOT NULL,
	`event` text NOT NULL,
	`from_status` text,
	`to_status` text,
	`note` text,
	`actor_id` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`contract_id`) REFERENCES `contracts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `contract_events_contract_idx` ON `contract_events` (`contract_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `contract_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`contract_id` text NOT NULL,
	`version` integer NOT NULL,
	`terms` text NOT NULL,
	`body_text` text NOT NULL,
	`content_sha256` text NOT NULL,
	`pdf_file_id` text,
	`docx_file_id` text,
	`note` text,
	`created_by` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`contract_id`) REFERENCES `contracts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `contract_versions_unq` ON `contract_versions` (`contract_id`,`version`);--> statement-breakpoint
CREATE TABLE `contracts` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`title` text NOT NULL,
	`kind` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`terms` text DEFAULT '{}' NOT NULL,
	`template_version` text NOT NULL,
	`current_version` integer DEFAULT 1 NOT NULL,
	`start_date` text,
	`end_date` text,
	`legal_reviewed_at` integer,
	`legal_reviewed_by` text,
	`approved_at` integer,
	`approved_by` text,
	`sent_at` integer,
	`signed_at` integer,
	`terminated_at` integer,
	`created_by` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `partner_companies`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `contracts_company_idx` ON `contracts` (`company_id`);--> statement-breakpoint
CREATE INDEX `contracts_status_idx` ON `contracts` (`status`);--> statement-breakpoint
CREATE TABLE `finance_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`contract_id` text,
	`kind` text NOT NULL,
	`reference` text,
	`description` text DEFAULT '' NOT NULL,
	`amount_cents` integer NOT NULL,
	`currency` text DEFAULT 'EUR' NOT NULL,
	`entry_date` text NOT NULL,
	`due_date` text,
	`related_entry_id` text,
	`method` text,
	`file_id` text,
	`cancelled_at` integer,
	`cancelled_by` text,
	`cancel_reason` text,
	`note` text,
	`created_by` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `partner_companies`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `finance_entries_company_idx` ON `finance_entries` (`company_id`,`entry_date`);--> statement-breakpoint
CREATE INDEX `finance_entries_related_idx` ON `finance_entries` (`related_entry_id`);--> statement-breakpoint
CREATE INDEX `finance_entries_contract_idx` ON `finance_entries` (`contract_id`);--> statement-breakpoint
CREATE TABLE `partner_companies` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`legal_name` text,
	`enterprise_number` text,
	`vat_number` text,
	`street` text,
	`postal_code` text,
	`city` text,
	`country` text DEFAULT 'BE' NOT NULL,
	`website` text,
	`email` text,
	`phone` text,
	`location_count` integer,
	`status` text DEFAULT 'prospect' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`outreach_org_id` text,
	`created_by` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	`archived_at` integer
);
--> statement-breakpoint
CREATE INDEX `partner_companies_name_idx` ON `partner_companies` (`name`);--> statement-breakpoint
CREATE INDEX `partner_companies_status_idx` ON `partner_companies` (`status`);--> statement-breakpoint
CREATE INDEX `partner_companies_number_idx` ON `partner_companies` (`enterprise_number`);--> statement-breakpoint
CREATE INDEX `partner_companies_org_idx` ON `partner_companies` (`outreach_org_id`);--> statement-breakpoint
CREATE TABLE `partner_contacts` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`name` text NOT NULL,
	`role` text,
	`email` text,
	`phone` text,
	`is_primary` integer DEFAULT 0 NOT NULL,
	`note` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `partner_companies`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `partner_contacts_company_idx` ON `partner_contacts` (`company_id`);