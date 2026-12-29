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
ALTER TABLE "funding_rounds" ADD CONSTRAINT "funding_rounds_domain_funding_companies_domain_fk" FOREIGN KEY ("domain") REFERENCES "public"."funding_companies"("domain") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "funding_stories" ADD CONSTRAINT "funding_stories_domain_funding_companies_domain_fk" FOREIGN KEY ("domain") REFERENCES "public"."funding_companies"("domain") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "funding_stories" ADD CONSTRAINT "funding_stories_round_id_funding_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."funding_rounds"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "funding_companies_next_check_at_index" ON "funding_companies" USING btree ("next_check_at");--> statement-breakpoint
CREATE INDEX "funding_rounds_confirmed_at_index" ON "funding_rounds" USING btree ("confirmed_at");--> statement-breakpoint
CREATE INDEX "funding_rounds_open" ON "funding_rounds" USING btree ("confirmed_at") WHERE "funding_rounds"."delivered_at" is null;--> statement-breakpoint
CREATE INDEX "funding_stories_domain_index" ON "funding_stories" USING btree ("domain");--> statement-breakpoint
CREATE INDEX "funding_stories_next_ask_at_index" ON "funding_stories" USING btree ("next_ask_at");--> statement-breakpoint
CREATE INDEX "funding_stories_last_published_at_index" ON "funding_stories" USING btree ("last_published_at");--> statement-breakpoint
CREATE INDEX "funding_stories_round_id_index" ON "funding_stories" USING btree ("round_id");