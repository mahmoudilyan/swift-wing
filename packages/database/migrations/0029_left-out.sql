ALTER TABLE "audience_syncs" ADD COLUMN "left_out_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "audience_targets" ADD COLUMN "left_out" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
UPDATE "audience_syncs" SET "left_out_count" = "without_details_count" WHERE "without_details_count" > 0;
