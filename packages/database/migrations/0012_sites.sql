ALTER TYPE "public"."collect_counter_kind" ADD VALUE 'other_host';--> statement-breakpoint
CREATE TABLE "site_other_hosts" (
	"site_id" uuid NOT NULL,
	"host" text NOT NULL,
	"count" integer DEFAULT 1 NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_other_hosts_site_id_host_pk" PRIMARY KEY("site_id","host"),
	CONSTRAINT "site_other_hosts_host" CHECK (char_length("site_other_hosts"."host") between 1 and 253)
);
--> statement-breakpoint
ALTER TABLE "lead_links" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "lead_links" CASCADE;--> statement-breakpoint
ALTER TABLE "site_events" DROP CONSTRAINT "site_events_values";--> statement-breakpoint
DROP INDEX "site_events_site_id_received_at_index";--> statement-breakpoint
ALTER TABLE "site_events" ADD COLUMN "page_key" text;--> statement-breakpoint
ALTER TABLE "site_events" ADD COLUMN "seconds" integer;--> statement-breakpoint
ALTER TABLE "site_events" ADD COLUMN "starts_visit" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "site_events" ADD COLUMN "company_domain" text;--> statement-breakpoint
ALTER TABLE "sites" ADD COLUMN "reads_forms" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "sites" ADD COLUMN "quiet_paths" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "sites" ADD COLUMN "office_addresses" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "site_other_hosts" ADD CONSTRAINT "site_other_hosts_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "site_other_hosts_last_seen_at_index" ON "site_other_hosts" USING btree ("last_seen_at");--> statement-breakpoint
CREATE INDEX "site_events_of_company" ON "site_events" USING btree ("site_id","company_domain","occurred_at") WHERE "site_events"."company_domain" is not null;--> statement-breakpoint
CREATE INDEX "site_events_visits" ON "site_events" USING btree ("site_id","occurred_at","company_domain") WHERE "site_events"."starts_visit";--> statement-breakpoint
ALTER TABLE "site_events" ADD CONSTRAINT "site_events_pages" CHECK ("site_events"."kind" = 'page' or ("site_events"."seconds" is null and not "site_events"."starts_visit"));--> statement-breakpoint
ALTER TABLE "site_events" ADD CONSTRAINT "site_events_values" CHECK (("site_events"."kind" = 'identify') = ("site_events"."path" is null) and ("site_events"."path" is null) = ("site_events"."page_key" is null) and ("site_events"."kind" = 'page') = ("site_events"."email" is null));