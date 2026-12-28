ALTER TABLE "list_builds" DROP CONSTRAINT "list_builds_left_out";--> statement-breakpoint
ALTER TABLE "list_builds" ADD COLUMN "unfit_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "sheet_rows" ADD COLUMN "has_found_contacts" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "sheet_rows_found_contacts" ON "sheet_rows" USING btree ("sheet_id","id") WHERE "sheet_rows"."has_found_contacts";--> statement-breakpoint
ALTER TABLE "list_builds" ADD CONSTRAINT "list_builds_left_out" CHECK (least("list_builds"."checked_count", "list_builds"."gone_count", "list_builds"."outside_count", "list_builds"."known_count", "list_builds"."unfit_count") >= 0 and "list_builds"."unconfirmed_count" between 0 and "list_builds"."added_count");