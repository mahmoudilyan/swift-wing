CREATE TYPE "public"."calendly_reads" AS ENUM('organization', 'user');--> statement-breakpoint
CREATE TYPE "public"."meeting_change" AS ENUM('booked', 'cancelled');--> statement-breakpoint
ALTER TYPE "public"."platform" ADD VALUE 'calendly';--> statement-breakpoint
CREATE TABLE "calendly_messages" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"invitee_id" text NOT NULL,
	"change" "meeting_change" NOT NULL,
	"moved_from" text,
	"email" text,
	"person_name" text,
	"meeting_type" text,
	"starts_at" timestamp with time zone,
	"happened_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"handled_at" timestamp with time zone,
	CONSTRAINT "calendly_messages_connectionId_inviteeId_change_unique" UNIQUE("connection_id","invitee_id","change"),
	CONSTRAINT "calendly_messages_wiped" CHECK (case when "calendly_messages"."handled_at" is null
        then num_nulls("calendly_messages"."email", "calendly_messages"."meeting_type", "calendly_messages"."starts_at") = 0
        else num_nonnulls("calendly_messages"."email", "calendly_messages"."person_name", "calendly_messages"."meeting_type", "calendly_messages"."starts_at") = 0
      end)
);
--> statement-breakpoint
CREATE TABLE "calendly_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"signing_key" text NOT NULL,
	"external_id" text,
	"reads" "calendly_reads",
	"heard_until" timestamp with time zone NOT NULL,
	"missed_since" timestamp with time zone,
	"missed_page" text,
	"refused_at" timestamp with time zone,
	"next_check_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "calendly_subscriptions_connectionId_unique" UNIQUE("connection_id"),
	CONSTRAINT "calendly_subscriptions_made" CHECK (("calendly_subscriptions"."external_id" is null) = ("calendly_subscriptions"."reads" is null))
);
--> statement-breakpoint
ALTER TABLE "signal_hits" DROP CONSTRAINT "signal_hits_company";--> statement-breakpoint
ALTER TABLE "signal_hits" ALTER COLUMN "company_domain" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "calendly_messages" ADD CONSTRAINT "calendly_messages_workspace_id_connection_id_connections_workspace_id_id_fk" FOREIGN KEY ("workspace_id","connection_id") REFERENCES "public"."connections"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendly_subscriptions" ADD CONSTRAINT "calendly_subscriptions_workspace_id_connection_id_connections_workspace_id_id_fk" FOREIGN KEY ("workspace_id","connection_id") REFERENCES "public"."connections"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "calendly_messages_workspace_id_connection_id_index" ON "calendly_messages" USING btree ("workspace_id","connection_id");--> statement-breakpoint
CREATE INDEX "calendly_messages_waiting" ON "calendly_messages" USING btree ("happened_at") WHERE "calendly_messages"."handled_at" is null;--> statement-breakpoint
CREATE INDEX "calendly_messages_handled_at_index" ON "calendly_messages" USING btree ("handled_at");--> statement-breakpoint
CREATE INDEX "calendly_subscriptions_workspace_id_connection_id_index" ON "calendly_subscriptions" USING btree ("workspace_id","connection_id");--> statement-breakpoint
CREATE INDEX "calendly_subscriptions_next_check_at_index" ON "calendly_subscriptions" USING btree ("next_check_at");--> statement-breakpoint
CREATE INDEX "signal_hits_of_person" ON "signal_hits" USING btree ("signal_id","person_email","created_at") WHERE "signal_hits"."company_domain" is null;--> statement-breakpoint
ALTER TABLE "signal_hits" ADD CONSTRAINT "signal_hits_company" CHECK (case when "signal_hits"."company_domain" is null
        then "signal_hits"."source"::text = 'calendly' and "signal_hits"."person_email" is not null
        else "signal_hits"."company_domain" <> ''
      end);