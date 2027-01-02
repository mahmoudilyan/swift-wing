ALTER TABLE "audience_targets" ADD COLUMN "needs_counted_at" timestamp with time zone;--> statement-breakpoint
UPDATE "audience_targets" SET "tick_needs" = '[]'::jsonb WHERE "tick_needs" <> '[]'::jsonb;
