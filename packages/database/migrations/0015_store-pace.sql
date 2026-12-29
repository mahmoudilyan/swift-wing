CREATE TABLE "site_networks" (
	"network" text PRIMARY KEY NOT NULL,
	"next_visit_at" timestamp with time zone NOT NULL,
	"paused_until" timestamp with time zone,
	"pause_count" integer DEFAULT 0 NOT NULL,
	"good_count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "site_networks_counts" CHECK ("site_networks"."pause_count" >= 0 and "site_networks"."good_count" >= 0)
);
--> statement-breakpoint
ALTER TABLE "list_builds" DROP CONSTRAINT "list_builds_left_out";--> statement-breakpoint
ALTER TABLE "list_builds" ADD COLUMN "changed_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "list_builds" ADD COLUMN "unchecked_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "list_builds" ADD COLUMN "pending" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "list_builds" ADD COLUMN "waiting_for" text;--> statement-breakpoint
ALTER TABLE "list_builds" ADD COLUMN "waiting_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "list_builds" ADD COLUMN "refused_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "site_checks" ADD COLUMN "technologies" text[];--> statement-breakpoint
ALTER TABLE "site_checks" ADD COLUMN "missing_technologies" text[];--> statement-breakpoint
CREATE INDEX "site_networks_next_visit_at_index" ON "site_networks" USING btree ("next_visit_at");--> statement-breakpoint
ALTER TABLE "list_builds" ADD CONSTRAINT "list_builds_waiting" CHECK (("list_builds"."waiting_for" is null) = ("list_builds"."waiting_until" is null) and ("list_builds"."status" = 'running' or ("list_builds"."waiting_for" is null and "list_builds"."pending" = '[]'::jsonb)));--> statement-breakpoint
ALTER TABLE "list_builds" ADD CONSTRAINT "list_builds_left_out" CHECK (least("list_builds"."checked_count", "list_builds"."gone_count", "list_builds"."outside_count", "list_builds"."known_count", "list_builds"."unfit_count", "list_builds"."changed_count", "list_builds"."unchecked_count") >= 0 and "list_builds"."unconfirmed_count" between 0 and "list_builds"."added_count");