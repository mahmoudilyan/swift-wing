ALTER TYPE "public"."signal_hold_reason" ADD VALUE 'monthly_limit';--> statement-breakpoint
ALTER TYPE "public"."signal_hold_reason" ADD VALUE 'no_credits';--> statement-breakpoint
ALTER TYPE "public"."signal_kind" ADD VALUE 'job_posted';--> statement-breakpoint
ALTER TYPE "public"."signal_kind" ADD VALUE 'funding_raised';--> statement-breakpoint
ALTER TYPE "public"."signal_kind" ADD VALUE 'meeting';--> statement-breakpoint
ALTER TYPE "public"."signal_source" ADD VALUE 'job_post';--> statement-breakpoint
ALTER TYPE "public"."signal_source" ADD VALUE 'news';--> statement-breakpoint
ALTER TYPE "public"."signal_source" ADD VALUE 'calendly';--> statement-breakpoint
CREATE TABLE "signal_schedules" (
	"signal_id" uuid PRIMARY KEY NOT NULL,
	"next_check_at" timestamp with time zone NOT NULL,
	"read_until" timestamp with time zone,
	"checked_at" timestamp with time zone,
	"claim_id" uuid,
	"claimed_until" timestamp with time zone,
	CONSTRAINT "signal_schedules_claim" CHECK (("signal_schedules"."claim_id" is null) = ("signal_schedules"."claimed_until" is null))
);
--> statement-breakpoint
CREATE TABLE "signal_source_calls" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"day" date NOT NULL,
	"source" text NOT NULL,
	"reserved_micros" bigint NOT NULL,
	"cost_micros" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"settled_at" timestamp with time zone,
	CONSTRAINT "signal_source_calls_money" CHECK ("signal_source_calls"."reserved_micros" >= 0 and coalesce("signal_source_calls"."cost_micros", 0) >= 0),
	CONSTRAINT "signal_source_calls_settled" CHECK ("signal_source_calls"."cost_micros" is null or "signal_source_calls"."settled_at" is not null)
);
--> statement-breakpoint
CREATE TABLE "signal_source_days" (
	"day" date PRIMARY KEY NOT NULL,
	"spent_micros" bigint DEFAULT 0 NOT NULL,
	"stopped_at" timestamp with time zone,
	CONSTRAINT "signal_source_days_money" CHECK ("signal_source_days"."spent_micros" >= 0)
);
--> statement-breakpoint
ALTER TABLE "credit_months" DROP CONSTRAINT "credit_months_money";--> statement-breakpoint
ALTER TABLE "tracked_signals" DROP CONSTRAINT "tracked_signals_settings";--> statement-breakpoint
DROP INDEX "tracked_signals_of_list";--> statement-breakpoint
ALTER TABLE "credit_months" ADD COLUMN "company_spent_micros" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "credit_months" ADD COLUMN "signal_spent_micros" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "signal_hits" ADD COLUMN "credit_micros" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "tracked_signals" ADD COLUMN "credits_per_month" integer;--> statement-breakpoint
ALTER TABLE "signal_schedules" ADD CONSTRAINT "signal_schedules_signal_id_tracked_signals_id_fk" FOREIGN KEY ("signal_id") REFERENCES "public"."tracked_signals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signal_source_calls" ADD CONSTRAINT "signal_source_calls_day_signal_source_days_day_fk" FOREIGN KEY ("day") REFERENCES "public"."signal_source_days"("day") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "signal_schedules_next_check_at_index" ON "signal_schedules" USING btree ("next_check_at");--> statement-breakpoint
CREATE INDEX "signal_source_calls_day_index" ON "signal_source_calls" USING btree ("day");--> statement-breakpoint
CREATE INDEX "signal_source_calls_created_at_index" ON "signal_source_calls" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "tracked_signals_of_list" ON "tracked_signals" USING btree ("sheet_id") WHERE "tracked_signals"."site_id" is null and "tracked_signals"."enabled_since" is not null and "tracked_signals"."deleted_at" is null;--> statement-breakpoint
ALTER TABLE "credit_months" ADD CONSTRAINT "credit_months_money" CHECK (least(coalesce("credit_months"."monthly_micros", 0), "credit_months"."search_spent_micros", "credit_months"."company_spent_micros", "credit_months"."signal_spent_micros") >= 0);--> statement-breakpoint
ALTER TABLE "signal_hits" ADD CONSTRAINT "signal_hits_credits" CHECK ("signal_hits"."credit_micros" >= 0 and ("signal_hits"."hold_reason" is null or "signal_hits"."credit_micros" = 0));--> statement-breakpoint
ALTER TABLE "tracked_signals" ADD CONSTRAINT "tracked_signals_credits" CHECK (("tracked_signals"."kind"::text in ('job_posted', 'funding_raised')) = ("tracked_signals"."credits_per_month" is not null) and coalesce("tracked_signals"."credits_per_month", 1) between 1 and 100000);--> statement-breakpoint
ALTER TABLE "tracked_signals" ADD CONSTRAINT "tracked_signals_settings" CHECK (("tracked_signals"."kind" in ('page_viewed', 'form_sent')) = ("tracked_signals"."site_id" is not null) and "tracked_signals"."settings" ->> 'kind' is not distinct from "tracked_signals"."kind"::text);--> statement-breakpoint
UPDATE "credit_months" SET
	"search_spent_micros" = "search_spent_micros" - least("search_spent_micros", "built"."spent_micros"),
	"company_spent_micros" = least("search_spent_micros", "built"."spent_micros")
FROM (
	SELECT "sheets"."workspace_id", "list_builds"."usage_month", sum("list_builds"."spent_micros") AS "spent_micros"
	FROM "list_builds" INNER JOIN "sheets" ON "sheets"."id" = "list_builds"."sheet_id"
	WHERE "list_builds"."kind" = 'companies'
	GROUP BY "sheets"."workspace_id", "list_builds"."usage_month"
) AS "built"
WHERE "built"."workspace_id" = "credit_months"."workspace_id" AND "built"."usage_month" = "credit_months"."month";
