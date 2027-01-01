ALTER TYPE "public"."audience_permission_kind" ADD VALUE 'agreement';--> statement-breakpoint
ALTER TYPE "public"."audience_permission_kind" ADD VALUE 'us_notice';--> statement-breakpoint
ALTER TYPE "public"."lead_field" ADD VALUE 'agreed_to_ads_on' BEFORE 'whatsapp';--> statement-breakpoint
ALTER TYPE "public"."lead_field" ADD VALUE 'ads_agreement' BEFORE 'whatsapp';--> statement-breakpoint
CREATE TABLE "company_countries" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"countries" text[] NOT NULL,
	"given_by" text NOT NULL,
	"given_by_name" text NOT NULL,
	"given_at" timestamp with time zone NOT NULL,
	CONSTRAINT "company_countries_some" CHECK (cardinality("company_countries"."countries") > 0)
);
--> statement-breakpoint
ALTER TABLE "audience_permissions" ADD COLUMN "answers" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "agreed_to_ads_on" date;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "ads_agreement" text;--> statement-breakpoint
ALTER TABLE "sheet_rows" ADD COLUMN "deleted_agreement_on" date;--> statement-breakpoint
ALTER TABLE "company_countries" ADD CONSTRAINT "company_countries_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "company_countries_workspace_id_given_at_index" ON "company_countries" USING btree ("workspace_id","given_at");