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
ALTER TABLE "signal_schedules" ADD COLUMN "progress" jsonb;--> statement-breakpoint
ALTER TABLE "careers_posts" ADD CONSTRAINT "careers_posts_domain_careers_pages_domain_fk" FOREIGN KEY ("domain") REFERENCES "public"."careers_pages"("domain") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "careers_pages_next_check_at_index" ON "careers_pages" USING btree ("next_check_at");--> statement-breakpoint
CREATE INDEX "careers_posts_last_seen_at_index" ON "careers_posts" USING btree ("last_seen_at");--> statement-breakpoint
CREATE INDEX "careers_posts_open" ON "careers_posts" USING btree ("first_seen_at") WHERE "careers_posts"."delivered_at" is null and "careers_posts"."not_seen_at" is not null;