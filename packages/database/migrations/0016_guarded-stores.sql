ALTER TABLE "site_networks" DROP CONSTRAINT "site_networks_counts";--> statement-breakpoint
ALTER TABLE "site_networks" ADD COLUMN "refusal_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "site_networks" ADD CONSTRAINT "site_networks_counts" CHECK ("site_networks"."pause_count" >= 0 and "site_networks"."good_count" >= 0 and "site_networks"."refusal_count" >= 0);