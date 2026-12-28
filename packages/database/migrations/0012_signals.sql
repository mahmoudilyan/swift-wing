ALTER TYPE "public"."signal_hold_reason" ADD VALUE 'left_out';--> statement-breakpoint
ALTER TYPE "public"."signal_hold_reason" ADD VALUE 'list_full';--> statement-breakpoint
DROP INDEX "signal_hits_signal_id_created_at_index";--> statement-breakpoint
ALTER TABLE "signal_hits" ADD COLUMN "counted_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tracked_signals" ADD COLUMN "leave_out_sheet_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
ALTER TABLE "tracked_signals" ADD COLUMN "disabled_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "signal_hits_signal_id_happened_at_index" ON "signal_hits" USING btree ("signal_id","happened_at");--> statement-breakpoint
CREATE INDEX "signal_hits_created_at_index" ON "signal_hits" USING btree ("created_at");