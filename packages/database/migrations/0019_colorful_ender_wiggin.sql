ALTER TYPE "public"."signal_hold_reason" ADD VALUE 'customer';--> statement-breakpoint
ALTER TYPE "public"."signal_hold_reason" ADD VALUE 'waiting_for_hubspot';--> statement-breakpoint
ALTER TABLE "signal_hits" ADD COLUMN "waiting_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tracked_signals" ADD COLUMN "leave_out_customers" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "signal_hits_waiting" ON "signal_hits" USING btree ("workspace_id","waiting_since","id") WHERE "signal_hits"."waiting_since" is not null;--> statement-breakpoint
ALTER TABLE "signal_hits" ADD CONSTRAINT "signal_hits_waiting_reason" CHECK (("signal_hits"."waiting_since" is not null) = (coalesce("signal_hits"."hold_reason"::text, '') = 'waiting_for_hubspot'));