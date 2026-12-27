ALTER TABLE "audience_targets" ADD COLUMN "external_name" text;--> statement-breakpoint
ALTER TABLE "audience_targets" ADD COLUMN "change_seen_at" timestamp with time zone;