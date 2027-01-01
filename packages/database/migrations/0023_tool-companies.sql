CREATE TABLE "tool_company_counts" (
	"question_hash" text PRIMARY KEY NOT NULL,
	"workspace_id" uuid,
	"total" integer NOT NULL,
	"domains" text[] NOT NULL,
	"cost_micros" bigint NOT NULL,
	"asked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tool_searches" (
	"text" text PRIMARY KEY NOT NULL,
	"status" "search_status" DEFAULT 'counting' NOT NULL,
	"tools" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"attempt" integer DEFAULT 1 NOT NULL,
	"asked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "list_builds" DROP CONSTRAINT "list_builds_money";--> statement-breakpoint
ALTER TABLE "list_builds" ADD COLUMN "company_limit" integer;--> statement-breakpoint
ALTER TABLE "list_builds" ADD COLUMN "company_price_micros" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "list_builds" ADD COLUMN "company_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "list_builds" ADD COLUMN "company_pages" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "list_builds" ADD COLUMN "has_all_companies" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "people_searches" ADD COLUMN "company_count" integer;--> statement-breakpoint
ALTER TABLE "tool_company_counts" ADD CONSTRAINT "tool_company_counts_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tool_company_counts_workspace_id_asked_at_index" ON "tool_company_counts" USING btree ("workspace_id","asked_at");--> statement-breakpoint
ALTER TABLE "list_builds" ADD CONSTRAINT "list_builds_companies" CHECK ("list_builds"."company_count" between 0 and coalesce("list_builds"."company_limit", 0) and ("list_builds"."company_limit" is null or ("list_builds"."kind" = 'people' and "list_builds"."company_limit" between 1 and 1000)));--> statement-breakpoint
ALTER TABLE "list_builds" ADD CONSTRAINT "list_builds_money" CHECK ("list_builds"."spent_micros" = "list_builds"."added_count" * "list_builds"."price_micros" + "list_builds"."company_count" * "list_builds"."company_price_micros" and "list_builds"."reserved_micros" >= 0 and "list_builds"."cost_micros" >= 0);