CREATE TYPE "public"."calendly_reads" AS ENUM('organization', 'user');--> statement-breakpoint
CREATE TYPE "public"."meeting_change" AS ENUM('booked', 'cancelled');--> statement-breakpoint
ALTER TYPE "public"."platform" ADD VALUE 'calendly';--> statement-breakpoint
ALTER TYPE "public"."signal_hold_reason" ADD VALUE 'customer';--> statement-breakpoint
ALTER TYPE "public"."signal_hold_reason" ADD VALUE 'waiting_for_hubspot';--> statement-breakpoint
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
        else num_nonnulls("calendly_messages"."email", "calendly_messages"."person_name", "calendly_messages"."meeting_type") = 0
          and ("calendly_messages"."starts_at" is null or "calendly_messages"."moved_from" is not null)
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
CREATE TABLE "careers_pages" (
	"domain" text PRIMARY KEY NOT NULL,
	"is_known_to_source" boolean,
	"asked_source_at" timestamp with time zone,
	"url" text,
	"looked_at" timestamp with time zone,
	"succeeded_at" timestamp with time zone,
	"next_check_at" timestamp with time zone DEFAULT now() NOT NULL,
	"claim_id" uuid,
	"claimed_until" timestamp with time zone,
	CONSTRAINT "careers_pages_domain" CHECK (char_length("careers_pages"."domain") between 1 and 253),
	CONSTRAINT "careers_pages_source" CHECK (("careers_pages"."is_known_to_source" is null) = ("careers_pages"."asked_source_at" is null)),
	CONSTRAINT "careers_pages_claim" CHECK (("careers_pages"."claim_id" is null) = ("careers_pages"."claimed_until" is null))
);
--> statement-breakpoint
CREATE TABLE "careers_posts" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"domain" text NOT NULL,
	"title_key" text NOT NULL,
	"title" text NOT NULL,
	"link" text NOT NULL,
	"not_seen_at" timestamp with time zone,
	"first_seen_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	"delivered_at" timestamp with time zone,
	CONSTRAINT "careers_posts_domain_titleKey_unique" UNIQUE("domain","title_key")
);
--> statement-breakpoint
CREATE TABLE "funding_companies" (
	"domain" text PRIMARY KEY NOT NULL,
	"searched_at" timestamp with time zone,
	"next_check_at" timestamp with time zone DEFAULT now() NOT NULL,
	"claim_id" uuid,
	"claimed_until" timestamp with time zone,
	CONSTRAINT "funding_companies_domain" CHECK (char_length("funding_companies"."domain") between 1 and 253),
	CONSTRAINT "funding_companies_claim" CHECK (("funding_companies"."claim_id" is null) = ("funding_companies"."claimed_until" is null))
);
--> statement-breakpoint
CREATE TABLE "funding_rounds" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"domain" text NOT NULL,
	"source_id" text NOT NULL,
	"round" text NOT NULL,
	"amount_dollars" bigint,
	"happened_on" date NOT NULL,
	"investors" text[] DEFAULT '{}'::text[] NOT NULL,
	"link" text NOT NULL,
	"published_at" timestamp with time zone NOT NULL,
	"confirmed_at" timestamp with time zone NOT NULL,
	"delivered_at" timestamp with time zone,
	CONSTRAINT "funding_rounds_domain_sourceId_unique" UNIQUE("domain","source_id")
);
--> statement-breakpoint
CREATE TABLE "funding_stories" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"domain" text NOT NULL,
	"title" text NOT NULL,
	"link" text NOT NULL,
	"first_published_at" timestamp with time zone NOT NULL,
	"last_published_at" timestamp with time zone NOT NULL,
	"amounts" bigint[] DEFAULT '{}'::bigint[] NOT NULL,
	"times_asked" integer DEFAULT 0 NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_ask_at" timestamp with time zone,
	"round_id" uuid,
	"claim_id" uuid,
	"claimed_until" timestamp with time zone,
	CONSTRAINT "funding_stories_claim" CHECK (("funding_stories"."claim_id" is null) = ("funding_stories"."claimed_until" is null))
);
--> statement-breakpoint
ALTER TABLE "signal_hits" DROP CONSTRAINT "signal_hits_company";--> statement-breakpoint
ALTER TABLE "signal_hits" ALTER COLUMN "company_domain" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "signal_schedules" ADD COLUMN "progress" jsonb;--> statement-breakpoint
ALTER TABLE "signal_hits" ADD COLUMN "waiting_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "signal_hits" ADD COLUMN "ask_again_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tracked_signals" ADD COLUMN "leave_out_customers" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "calendly_messages" ADD CONSTRAINT "calendly_messages_workspace_id_connection_id_connections_workspace_id_id_fk" FOREIGN KEY ("workspace_id","connection_id") REFERENCES "public"."connections"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendly_subscriptions" ADD CONSTRAINT "calendly_subscriptions_workspace_id_connection_id_connections_workspace_id_id_fk" FOREIGN KEY ("workspace_id","connection_id") REFERENCES "public"."connections"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "careers_posts" ADD CONSTRAINT "careers_posts_domain_careers_pages_domain_fk" FOREIGN KEY ("domain") REFERENCES "public"."careers_pages"("domain") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "funding_rounds" ADD CONSTRAINT "funding_rounds_domain_funding_companies_domain_fk" FOREIGN KEY ("domain") REFERENCES "public"."funding_companies"("domain") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "funding_stories" ADD CONSTRAINT "funding_stories_domain_funding_companies_domain_fk" FOREIGN KEY ("domain") REFERENCES "public"."funding_companies"("domain") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "funding_stories" ADD CONSTRAINT "funding_stories_round_id_funding_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."funding_rounds"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "calendly_messages_workspace_id_connection_id_index" ON "calendly_messages" USING btree ("workspace_id","connection_id");--> statement-breakpoint
CREATE INDEX "calendly_messages_waiting" ON "calendly_messages" USING btree ("happened_at") WHERE "calendly_messages"."handled_at" is null;--> statement-breakpoint
CREATE INDEX "calendly_messages_handled_at_index" ON "calendly_messages" USING btree ("handled_at");--> statement-breakpoint
CREATE INDEX "calendly_messages_moved" ON "calendly_messages" USING btree ("connection_id","moved_from") WHERE "calendly_messages"."moved_from" is not null;--> statement-breakpoint
CREATE INDEX "calendly_subscriptions_workspace_id_connection_id_index" ON "calendly_subscriptions" USING btree ("workspace_id","connection_id");--> statement-breakpoint
CREATE INDEX "calendly_subscriptions_next_check_at_index" ON "calendly_subscriptions" USING btree ("next_check_at");--> statement-breakpoint
CREATE INDEX "careers_pages_next_check_at_index" ON "careers_pages" USING btree ("next_check_at");--> statement-breakpoint
CREATE INDEX "careers_posts_last_seen_at_index" ON "careers_posts" USING btree ("last_seen_at");--> statement-breakpoint
CREATE INDEX "careers_posts_open" ON "careers_posts" USING btree ("first_seen_at") WHERE "careers_posts"."delivered_at" is null and "careers_posts"."not_seen_at" is not null;--> statement-breakpoint
CREATE INDEX "funding_companies_next_check_at_index" ON "funding_companies" USING btree ("next_check_at");--> statement-breakpoint
CREATE INDEX "funding_rounds_confirmed_at_index" ON "funding_rounds" USING btree ("confirmed_at");--> statement-breakpoint
CREATE INDEX "funding_rounds_open" ON "funding_rounds" USING btree ("confirmed_at") WHERE "funding_rounds"."delivered_at" is null;--> statement-breakpoint
CREATE INDEX "funding_stories_domain_index" ON "funding_stories" USING btree ("domain");--> statement-breakpoint
CREATE INDEX "funding_stories_next_ask_at_index" ON "funding_stories" USING btree ("next_ask_at");--> statement-breakpoint
CREATE INDEX "funding_stories_last_published_at_index" ON "funding_stories" USING btree ("last_published_at");--> statement-breakpoint
CREATE INDEX "funding_stories_round_id_index" ON "funding_stories" USING btree ("round_id");--> statement-breakpoint
CREATE INDEX "signal_hits_of_person" ON "signal_hits" USING btree ("signal_id","person_email","created_at") WHERE "signal_hits"."company_domain" is null;--> statement-breakpoint
CREATE INDEX "signal_hits_waiting" ON "signal_hits" USING btree ("workspace_id","waiting_since","id") WHERE "signal_hits"."waiting_since" is not null;--> statement-breakpoint
ALTER TABLE "signal_hits" ADD CONSTRAINT "signal_hits_waiting_reason" CHECK (("signal_hits"."waiting_since" is not null) = (coalesce("signal_hits"."hold_reason"::text, '') = 'waiting_for_hubspot' and "signal_hits"."wrong_at" is null));--> statement-breakpoint
ALTER TABLE "signal_hits" ADD CONSTRAINT "signal_hits_ask_again" CHECK ("signal_hits"."ask_again_at" is null or "signal_hits"."waiting_since" is not null);--> statement-breakpoint
ALTER TABLE "signal_hits" ADD CONSTRAINT "signal_hits_company" CHECK (case when "signal_hits"."company_domain" is null
        then "signal_hits"."source"::text = 'calendly' and "signal_hits"."person_email" is not null
        else "signal_hits"."company_domain" <> ''
      end);