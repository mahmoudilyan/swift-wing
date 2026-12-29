ALTER TABLE "calendly_messages" DROP CONSTRAINT "calendly_messages_wiped";--> statement-breakpoint
ALTER TABLE "signal_hits" DROP CONSTRAINT "signal_hits_waiting_reason";--> statement-breakpoint
ALTER TABLE "signal_hits" ADD COLUMN "ask_again_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "calendly_messages_moved" ON "calendly_messages" USING btree ("connection_id","moved_from") WHERE "calendly_messages"."moved_from" is not null;--> statement-breakpoint
ALTER TABLE "calendly_messages" ADD CONSTRAINT "calendly_messages_wiped" CHECK (case when "calendly_messages"."handled_at" is null
        then num_nulls("calendly_messages"."email", "calendly_messages"."meeting_type", "calendly_messages"."starts_at") = 0
        else num_nonnulls("calendly_messages"."email", "calendly_messages"."person_name", "calendly_messages"."meeting_type") = 0
          and ("calendly_messages"."starts_at" is null or "calendly_messages"."moved_from" is not null)
      end);--> statement-breakpoint
ALTER TABLE "signal_hits" ADD CONSTRAINT "signal_hits_ask_again" CHECK ("signal_hits"."ask_again_at" is null or "signal_hits"."waiting_since" is not null);--> statement-breakpoint
ALTER TABLE "signal_hits" ADD CONSTRAINT "signal_hits_waiting_reason" CHECK (("signal_hits"."waiting_since" is not null) = (coalesce("signal_hits"."hold_reason"::text, '') = 'waiting_for_hubspot' and "signal_hits"."wrong_at" is null));