ALTER TABLE "audience_members" ADD COLUMN "refused_in" uuid;--> statement-breakpoint
ALTER TABLE "audience_syncs" ADD COLUMN "not_removed_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "audience_syncs" ADD COLUMN "plan_id" uuid;