CREATE TYPE "public"."build_kind" AS ENUM('people', 'companies');--> statement-breakpoint
CREATE TYPE "public"."collect_counter_kind" AS ENUM('site', 'visitor', 'month');--> statement-breakpoint
CREATE TYPE "public"."site_consent" AS ENUM('always', 'wait');--> statement-breakpoint
CREATE TYPE "public"."site_event_kind" AS ENUM('page', 'form', 'identify');--> statement-breakpoint
CREATE TYPE "public"."technology_change" AS ENUM('started', 'stopped');--> statement-breakpoint
CREATE TYPE "public"."website_state" AS ENUM('live', 'gone', 'blocked');--> statement-breakpoint
CREATE TYPE "public"."signal_hold_reason" AS ENUM('resting', 'daily_limit', 'do_not_contact', 'own_company');--> statement-breakpoint
CREATE TYPE "public"."signal_kind" AS ENUM('page_viewed', 'form_sent', 'technology_changed');--> statement-breakpoint
CREATE TYPE "public"."signal_source" AS ENUM('script', 'form', 'link', 'website_check');--> statement-breakpoint
ALTER TYPE "public"."workflow_start_kind" ADD VALUE 'signal_happens';--> statement-breakpoint
ALTER TYPE "public"."event_kind" ADD VALUE 'signal_happened';--> statement-breakpoint
ALTER TYPE "public"."person_key_kind" ADD VALUE 'company_domain';--> statement-breakpoint
ALTER TYPE "public"."list_source" ADD VALUE 'technology';--> statement-breakpoint
CREATE TABLE "collect_counters" (
	"site_id" uuid NOT NULL,
	"kind" "collect_counter_kind" NOT NULL,
	"subject" text DEFAULT '' NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "collect_counters_site_id_kind_subject_window_start_pk" PRIMARY KEY("site_id","kind","subject","window_start"),
	CONSTRAINT "collect_counters_count" CHECK ("collect_counters"."count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "lead_links" (
	"token" text PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"sheet_id" uuid NOT NULL,
	"row_id" uuid NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lead_links_sheetId_rowId_unique" UNIQUE("sheet_id","row_id"),
	CONSTRAINT "lead_links_token" CHECK ("lead_links"."token" ~ '^[A-Za-z0-9_-]{16,64}$')
);
--> statement-breakpoint
CREATE TABLE "site_events" (
	"site_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"visitor_id" uuid NOT NULL,
	"kind" "site_event_kind" NOT NULL,
	"path" text,
	"title" text,
	"referrer" text,
	"email" text,
	"person_name" text,
	"company_name" text,
	"occurred_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_events_site_id_id_pk" PRIMARY KEY("site_id","id"),
	CONSTRAINT "site_events_values" CHECK (("site_events"."kind" = 'identify' or "site_events"."path" is not null) and ("site_events"."kind" <> 'form' or "site_events"."email" is not null))
);
--> statement-breakpoint
CREATE TABLE "site_visitors" (
	"site_id" uuid NOT NULL,
	"visitor_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"company_domain" text,
	"email" text,
	"person_name" text,
	"company_name" text,
	"identified_by" "signal_source",
	"identified_at" timestamp with time zone,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"pending_since" timestamp with time zone,
	CONSTRAINT "site_visitors_site_id_visitor_id_pk" PRIMARY KEY("site_id","visitor_id"),
	CONSTRAINT "site_visitors_identified" CHECK (("site_visitors"."identified_at" is null) = ("site_visitors"."identified_by" is null) and ("site_visitors"."company_domain" is null or "site_visitors"."identified_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "sites" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"domain" text NOT NULL,
	"public_key" text NOT NULL,
	"consent" "site_consent" DEFAULT 'always' NOT NULL,
	"install_check" jsonb,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"first_visit_at" timestamp with time zone,
	"last_visit_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "sites_publicKey_unique" UNIQUE("public_key"),
	CONSTRAINT "sites_workspaceId_id_unique" UNIQUE("workspace_id","id"),
	CONSTRAINT "sites_domain" CHECK (char_length("sites"."domain") between 1 and 253),
	CONSTRAINT "sites_public_key" CHECK ("sites"."public_key" ~ '^sw_[a-z0-9]{24}$')
);
--> statement-breakpoint
CREATE TABLE "company_previews" (
	"query_hash" text PRIMARY KEY NOT NULL,
	"query" jsonb NOT NULL,
	"status" "search_status" DEFAULT 'counting' NOT NULL,
	"attempt" integer DEFAULT 1 NOT NULL,
	"match_count" integer,
	"unknown_country_count" integer,
	"is_exact" boolean,
	"sample" jsonb,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "company_previews_done" CHECK ("company_previews"."status" <> 'done' or ("company_previews"."finished_at" is not null and num_nulls("company_previews"."match_count", "company_previews"."unknown_country_count", "company_previews"."is_exact", "company_previews"."sample") = 0)),
	CONSTRAINT "company_previews_count" CHECK ("company_previews"."match_count" >= 0 and "company_previews"."unknown_country_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "company_searches" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"query_hash" text NOT NULL,
	"is_paid" boolean NOT NULL,
	"cost_micros" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "company_searches_cost" CHECK ("company_searches"."cost_micros" >= 0 and ("company_searches"."is_paid" or "company_searches"."cost_micros" = 0))
);
--> statement-breakpoint
CREATE TABLE "site_checks" (
	"domain" text PRIMARY KEY NOT NULL,
	"state" "website_state",
	"country_hint" text,
	"emails" text[] DEFAULT '{}'::text[] NOT NULL,
	"phones" text[] DEFAULT '{}'::text[] NOT NULL,
	"whatsapp" text,
	"instagram" text,
	"round" uuid,
	"checked_at" timestamp with time zone,
	"first_succeeded_at" timestamp with time zone,
	"succeeded_at" timestamp with time zone,
	"next_check_at" timestamp with time zone DEFAULT now() NOT NULL,
	"claimed_until" timestamp with time zone,
	CONSTRAINT "site_checks_domain" CHECK (char_length("site_checks"."domain") between 1 and 253),
	CONSTRAINT "site_checks_state" CHECK (("site_checks"."state" is null) = ("site_checks"."checked_at" is null)),
	CONSTRAINT "site_checks_success" CHECK (("site_checks"."first_succeeded_at" is null) = ("site_checks"."succeeded_at" is null))
);
--> statement-breakpoint
CREATE TABLE "technology_changes" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"domain" text NOT NULL,
	"technology" text NOT NULL,
	"change" "technology_change" NOT NULL,
	"episode" integer NOT NULL,
	"round" uuid NOT NULL,
	"detected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"refused_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	CONSTRAINT "technology_changes_domain_technology_change_episode_unique" UNIQUE("domain","technology","change","episode")
);
--> statement-breakpoint
CREATE TABLE "technology_facts" (
	"domain" text NOT NULL,
	"technology" text NOT NULL,
	"is_used" boolean NOT NULL,
	"episode" integer DEFAULT 1 NOT NULL,
	"first_seen_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	"missing_since" timestamp with time zone,
	CONSTRAINT "technology_facts_domain_technology_pk" PRIMARY KEY("domain","technology"),
	CONSTRAINT "technology_facts_missing" CHECK ("technology_facts"."is_used" or "technology_facts"."missing_since" is not null)
);
--> statement-breakpoint
CREATE TABLE "signal_hits" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"signal_id" uuid NOT NULL,
	"dedupe_key" text NOT NULL,
	"happened_at" timestamp with time zone NOT NULL,
	"company_name" text DEFAULT '' NOT NULL,
	"company_domain" text NOT NULL,
	"person_name" text,
	"person_email" text,
	"facts" jsonb NOT NULL,
	"source" "signal_source" NOT NULL,
	"hold_reason" "signal_hold_reason",
	"sheet_id" uuid,
	"row_id" uuid,
	"event_id" uuid,
	"wrong_at" timestamp with time zone,
	"wrong_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "signal_hits_eventId_unique" UNIQUE("event_id"),
	CONSTRAINT "signal_hits_signalId_dedupeKey_unique" UNIQUE("signal_id","dedupe_key"),
	CONSTRAINT "signal_hits_company" CHECK ("signal_hits"."company_domain" <> ''),
	CONSTRAINT "signal_hits_held" CHECK ("signal_hits"."hold_reason" is null or "signal_hits"."event_id" is null),
	CONSTRAINT "signal_hits_wrong" CHECK (("signal_hits"."wrong_at" is null) = ("signal_hits"."wrong_by" is null))
);
--> statement-breakpoint
CREATE TABLE "signal_views" (
	"workspace_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"seen_at" timestamp with time zone NOT NULL,
	CONSTRAINT "signal_views_workspace_id_user_id_pk" PRIMARY KEY("workspace_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "tracked_signals" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" "signal_kind" NOT NULL,
	"settings" jsonb NOT NULL,
	"site_id" uuid,
	"sheet_id" uuid NOT NULL,
	"rest_days" integer DEFAULT 7 NOT NULL,
	"most_per_day" integer DEFAULT 50 NOT NULL,
	"actions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"workflow_id" uuid,
	"detached_at" timestamp with time zone,
	"enabled_since" timestamp with time zone,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "tracked_signals_workspaceId_id_unique" UNIQUE("workspace_id","id"),
	CONSTRAINT "tracked_signals_workspaceId_workflowId_unique" UNIQUE("workspace_id","workflow_id"),
	CONSTRAINT "tracked_signals_name" CHECK (char_length("tracked_signals"."name") between 1 and 200),
	CONSTRAINT "tracked_signals_settings" CHECK (("tracked_signals"."kind" = 'technology_changed') = ("tracked_signals"."site_id" is null) and "tracked_signals"."settings" ->> 'kind' is not distinct from "tracked_signals"."kind"::text),
	CONSTRAINT "tracked_signals_limits" CHECK ("tracked_signals"."rest_days" between 0 and 90 and "tracked_signals"."most_per_day" between 1 and 1000),
	CONSTRAINT "tracked_signals_deleted" CHECK ("tracked_signals"."deleted_at" is null or "tracked_signals"."enabled_since" is null)
);
--> statement-breakpoint
ALTER TABLE "list_builds" DROP CONSTRAINT "list_builds_count";--> statement-breakpoint
ALTER TABLE "list_builds" DROP CONSTRAINT "list_builds_money";--> statement-breakpoint
ALTER TABLE "list_builds" ALTER COLUMN "rules" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "workflows" ADD COLUMN "start_signal_id" uuid;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "signal_id" uuid;--> statement-breakpoint
ALTER TABLE "list_builds" ADD COLUMN "kind" "build_kind" DEFAULT 'people' NOT NULL;--> statement-breakpoint
ALTER TABLE "list_builds" ADD COLUMN "query" jsonb;--> statement-breakpoint
ALTER TABLE "list_builds" ADD COLUMN "cursor" text;--> statement-breakpoint
ALTER TABLE "list_builds" ADD COLUMN "checked_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "list_builds" ADD COLUMN "gone_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "list_builds" ADD COLUMN "outside_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "list_builds" ADD COLUMN "known_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "list_builds" ADD COLUMN "unconfirmed_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "list_builds" ADD COLUMN "cost_micros" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "collect_counters" ADD CONSTRAINT "collect_counters_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_links" ADD CONSTRAINT "lead_links_workspace_id_sheet_id_sheets_workspace_id_id_fk" FOREIGN KEY ("workspace_id","sheet_id") REFERENCES "public"."sheets"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_links" ADD CONSTRAINT "lead_links_sheet_id_row_id_sheet_rows_sheet_id_id_fk" FOREIGN KEY ("sheet_id","row_id") REFERENCES "public"."sheet_rows"("sheet_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_events" ADD CONSTRAINT "site_events_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_events" ADD CONSTRAINT "site_events_site_id_visitor_id_site_visitors_site_id_visitor_id_fk" FOREIGN KEY ("site_id","visitor_id") REFERENCES "public"."site_visitors"("site_id","visitor_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_visitors" ADD CONSTRAINT "site_visitors_workspace_id_site_id_sites_workspace_id_id_fk" FOREIGN KEY ("workspace_id","site_id") REFERENCES "public"."sites"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sites" ADD CONSTRAINT "sites_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_searches" ADD CONSTRAINT "company_searches_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_searches" ADD CONSTRAINT "company_searches_query_hash_company_previews_query_hash_fk" FOREIGN KEY ("query_hash") REFERENCES "public"."company_previews"("query_hash") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "technology_changes" ADD CONSTRAINT "technology_changes_domain_site_checks_domain_fk" FOREIGN KEY ("domain") REFERENCES "public"."site_checks"("domain") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "technology_facts" ADD CONSTRAINT "technology_facts_domain_site_checks_domain_fk" FOREIGN KEY ("domain") REFERENCES "public"."site_checks"("domain") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signal_hits" ADD CONSTRAINT "signal_hits_workspace_id_signal_id_tracked_signals_workspace_id_id_fk" FOREIGN KEY ("workspace_id","signal_id") REFERENCES "public"."tracked_signals"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signal_hits" ADD CONSTRAINT "signal_hits_workspace_id_sheet_id_sheets_workspace_id_id_fk" FOREIGN KEY ("workspace_id","sheet_id") REFERENCES "public"."sheets"("workspace_id","id") ON DELETE set null ("sheet_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signal_hits" ADD CONSTRAINT "signal_hits_sheet_id_row_id_sheet_rows_sheet_id_id_fk" FOREIGN KEY ("sheet_id","row_id") REFERENCES "public"."sheet_rows"("sheet_id","id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signal_views" ADD CONSTRAINT "signal_views_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tracked_signals" ADD CONSTRAINT "tracked_signals_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tracked_signals" ADD CONSTRAINT "tracked_signals_workspace_id_site_id_sites_workspace_id_id_fk" FOREIGN KEY ("workspace_id","site_id") REFERENCES "public"."sites"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tracked_signals" ADD CONSTRAINT "tracked_signals_workspace_id_sheet_id_sheets_workspace_id_id_fk" FOREIGN KEY ("workspace_id","sheet_id") REFERENCES "public"."sheets"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tracked_signals" ADD CONSTRAINT "tracked_signals_workspace_id_workflow_id_workflows_workspace_id_id_fk" FOREIGN KEY ("workspace_id","workflow_id") REFERENCES "public"."workflows"("workspace_id","id") ON DELETE set null ("workflow_id") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "collect_counters_window_start_index" ON "collect_counters" USING btree ("window_start");--> statement-breakpoint
CREATE INDEX "lead_links_workspace_id_sheet_id_index" ON "lead_links" USING btree ("workspace_id","sheet_id");--> statement-breakpoint
CREATE INDEX "site_events_site_id_visitor_id_occurred_at_index" ON "site_events" USING btree ("site_id","visitor_id","occurred_at");--> statement-breakpoint
CREATE INDEX "site_events_site_id_received_at_index" ON "site_events" USING btree ("site_id","received_at");--> statement-breakpoint
CREATE INDEX "site_events_workspace_id_index" ON "site_events" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "site_events_received_at_index" ON "site_events" USING btree ("received_at");--> statement-breakpoint
CREATE INDEX "site_visitors_pending" ON "site_visitors" USING btree ("pending_since") WHERE "site_visitors"."pending_since" is not null;--> statement-breakpoint
CREATE INDEX "site_visitors_of_company" ON "site_visitors" USING btree ("site_id","company_domain") WHERE "site_visitors"."company_domain" is not null;--> statement-breakpoint
CREATE INDEX "site_visitors_workspace_id_last_seen_at_index" ON "site_visitors" USING btree ("workspace_id","last_seen_at");--> statement-breakpoint
CREATE INDEX "site_visitors_last_seen_at_index" ON "site_visitors" USING btree ("last_seen_at");--> statement-breakpoint
CREATE UNIQUE INDEX "sites_one_per_domain" ON "sites" USING btree ("workspace_id","domain") WHERE "sites"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "sites_deleted" ON "sites" USING btree ("deleted_at") WHERE "sites"."deleted_at" is not null;--> statement-breakpoint
CREATE INDEX "company_previews_started_at_index" ON "company_previews" USING btree ("started_at");--> statement-breakpoint
CREATE INDEX "company_searches_workspace_id_created_at_index" ON "company_searches" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "company_searches_query_hash_index" ON "company_searches" USING btree ("query_hash");--> statement-breakpoint
CREATE INDEX "company_searches_created_at_index" ON "company_searches" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "site_checks_next_check_at_index" ON "site_checks" USING btree ("next_check_at");--> statement-breakpoint
CREATE INDEX "site_checks_round_index" ON "site_checks" USING btree ("round");--> statement-breakpoint
CREATE INDEX "site_checks_checked_at_index" ON "site_checks" USING btree ("checked_at");--> statement-breakpoint
CREATE INDEX "technology_changes_round_technology_index" ON "technology_changes" USING btree ("round","technology");--> statement-breakpoint
CREATE INDEX "technology_changes_detected_at_index" ON "technology_changes" USING btree ("detected_at");--> statement-breakpoint
CREATE INDEX "technology_changes_open" ON "technology_changes" USING btree ("detected_at") WHERE "technology_changes"."delivered_at" is null and "technology_changes"."refused_at" is null;--> statement-breakpoint
CREATE INDEX "signal_hits_workspace_id_happened_at_id_index" ON "signal_hits" USING btree ("workspace_id","happened_at","id");--> statement-breakpoint
CREATE INDEX "signal_hits_workspace_id_signal_id_index" ON "signal_hits" USING btree ("workspace_id","signal_id");--> statement-breakpoint
CREATE INDEX "signal_hits_workspace_id_sheet_id_index" ON "signal_hits" USING btree ("workspace_id","sheet_id");--> statement-breakpoint
CREATE INDEX "signal_hits_sheet_id_row_id_index" ON "signal_hits" USING btree ("sheet_id","row_id");--> statement-breakpoint
CREATE INDEX "signal_hits_signal_id_company_domain_happened_at_index" ON "signal_hits" USING btree ("signal_id","company_domain","happened_at");--> statement-breakpoint
CREATE INDEX "signal_hits_signal_id_created_at_index" ON "signal_hits" USING btree ("signal_id","created_at");--> statement-breakpoint
CREATE INDEX "tracked_signals_workspace_id_created_at_index" ON "tracked_signals" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "tracked_signals_workspace_id_sheet_id_index" ON "tracked_signals" USING btree ("workspace_id","sheet_id");--> statement-breakpoint
CREATE INDEX "tracked_signals_workspace_id_site_id_index" ON "tracked_signals" USING btree ("workspace_id","site_id");--> statement-breakpoint
CREATE INDEX "tracked_signals_of_site" ON "tracked_signals" USING btree ("site_id","kind") WHERE "tracked_signals"."enabled_since" is not null and "tracked_signals"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "tracked_signals_of_list" ON "tracked_signals" USING btree ("sheet_id") WHERE "tracked_signals"."kind" = 'technology_changed' and "tracked_signals"."enabled_since" is not null and "tracked_signals"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "workflow_batches_event_id_index" ON "workflow_batches" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "leads_of_company" ON "leads" USING btree ("sheet_id","company_domain") WHERE "leads"."company_domain" is not null;--> statement-breakpoint
ALTER TABLE "workflows" ADD CONSTRAINT "workflows_signal" CHECK ("workflows"."start_signal_id" is null or "workflows"."start_kind"::text = 'signal_happens');--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_signal" CHECK (("events"."signal_id" is not null) = ("events"."kind"::text = 'signal_happened'));--> statement-breakpoint
ALTER TABLE "list_builds" ADD CONSTRAINT "list_builds_source" CHECK (case "list_builds"."kind" when 'people' then "list_builds"."rules" is not null and "list_builds"."query" is null and "list_builds"."cursor" is null else "list_builds"."query" is not null and "list_builds"."rules" is null end);--> statement-breakpoint
ALTER TABLE "list_builds" ADD CONSTRAINT "list_builds_left_out" CHECK (least("list_builds"."checked_count", "list_builds"."gone_count", "list_builds"."outside_count", "list_builds"."known_count") >= 0 and "list_builds"."unconfirmed_count" between 0 and "list_builds"."added_count");--> statement-breakpoint
ALTER TABLE "list_builds" ADD CONSTRAINT "list_builds_count" CHECK ("list_builds"."requested_count" between 1 and case "list_builds"."kind" when 'people' then 10000 else 50000 end and "list_builds"."added_count" between 0 and "list_builds"."requested_count");--> statement-breakpoint
ALTER TABLE "list_builds" ADD CONSTRAINT "list_builds_money" CHECK ("list_builds"."spent_micros" = "list_builds"."added_count" * "list_builds"."price_micros" and "list_builds"."reserved_micros" >= 0 and "list_builds"."cost_micros" >= 0);--> statement-breakpoint
INSERT INTO "lead_changes" ("sheet_id", "row_id")
SELECT "sheet_id", "row_id"
FROM "leads"
WHERE "company_domain" IS NOT NULL AND "name" IS NULL AND "work_email" IS NULL AND "linkedin_url" IS NULL;
