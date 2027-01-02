ALTER TABLE "leads" ADD COLUMN "origins" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "sheet_rows" ADD COLUMN "origins" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
CREATE TEMPORARY TABLE "old_details" ON COMMIT DROP AS
SELECT "detail"."row_id", "detail"."lead_id", "detail"."workspace_id", "detail"."key", "detail"."field",
  CASE "detail"."field"
    WHEN 'phone' THEN nullif(regexp_replace("detail"."value", '\D', '', 'g'), '')
    ELSE lower(regexp_replace("detail"."value", '[\s\u00a0\u2007\u202f\ufeff]+', '', 'g'))
  END AS "text",
  "detail"."is_copy", "detail"."is_deleted",
  CASE
    WHEN "enriched_cells"."value_run_id" IS NOT NULL
      THEN coalesce("enriched_cells"."value_endpoint_id", 'unknown')
    WHEN "detail"."is_copy" THEN NULL
    WHEN "detail"."field" IN ('country', 'work_email', 'phone')
      AND ("detail"."has_found_contacts" OR "detail"."added_by" @> ARRAY['companies'])
      THEN 'store_catalog'
    WHEN "detail"."field" IN ('name', 'country') AND "detail"."added_by" @> ARRAY['people']
      THEN 'people_search'
  END AS "origin"
FROM (
  SELECT "sheet_rows"."id" AS "row_id", "sheet_rows"."lead_id", "sheets"."workspace_id",
    "sheet_columns"."id" AS "column_id", "sheet_columns"."key"::text AS "key", "sheet_columns"."field",
    "sheet_columns"."deleted_at" IS NOT NULL AS "is_deleted",
    "sheet_rows"."values" ->> "sheet_columns"."key"::text AS "value",
    "sheet_rows"."has_found_contacts",
    "sheet_rows"."lead_id" < "sheet_rows"."id" OR "sheets"."is_live"
      OR ("sheets"."source" = 'leads' AND "sheet_rows"."created_at" = "sheets"."created_at") AS "is_copy",
    ARRAY(
      SELECT "list_builds"."kind"::text
      FROM "list_builds"
      WHERE "list_builds"."sheet_id" = "sheet_rows"."sheet_id"
        AND "sheet_rows"."created_at" BETWEEN "list_builds"."created_at"
          AND coalesce("list_builds"."finished_at", now())
    ) AS "added_by"
  FROM "sheet_rows"
  JOIN "sheets" ON "sheets"."id" = "sheet_rows"."sheet_id"
  JOIN "sheet_columns" ON "sheet_columns"."sheet_id" = "sheet_rows"."sheet_id"
    AND "sheet_columns"."field"::text IN ('name', 'country', 'work_email', 'phone', 'founder_name', 'personal_email')
) AS "detail"
LEFT JOIN "enriched_cells" ON "enriched_cells"."row_id" = "detail"."row_id"
  AND "enriched_cells"."column_id" = "detail"."column_id"
WHERE lower(regexp_replace("detail"."value", '^[\s\u00a0\u2007\u202f\ufeff]+|[\s\u00a0\u2007\u202f\ufeff]+$', '', 'g'))
  NOT IN ('', '-', 'n/a', 'na', 'none', 'null');--> statement-breakpoint
CREATE TEMPORARY TABLE "found_texts" ON COMMIT DROP AS
SELECT DISTINCT ON ("workspace_id", "field", "text") "workspace_id", "field", "text", "origin"
FROM (
  SELECT 1 AS "rank", "sheets"."workspace_id", "answer"."field", "answer"."text", "lookups"."endpoint_id" AS "origin"
  FROM "lookups"
  JOIN "runs" ON "runs"."id" = "lookups"."run_id"
  JOIN "sheets" ON "sheets"."id" = "runs"."sheet_id"
  JOIN "waterfall_versions" ON "waterfall_versions"."id" = "runs"."version_id"
  CROSS JOIN LATERAL (
    SELECT 'work_email'::"lead_field" AS "field",
      lower(regexp_replace("lookups"."value", '[\s\u00a0\u2007\u202f\ufeff]+', '', 'g')) AS "text"
    WHERE "waterfall_versions"."output" = 'work_email'
    UNION ALL
    SELECT 'phone'::"lead_field", regexp_replace("lookups"."value", '\D', '', 'g')
    WHERE "waterfall_versions"."output" = 'phone_number'
    UNION ALL
    SELECT CASE "waterfall_versions"."output"::text WHEN 'founder_name' THEN 'name' ELSE 'work_email' END::"lead_field",
      lower(regexp_replace("lookups"."value", '[\s\u00a0\u2007\u202f\ufeff]+', '', 'g'))
    WHERE "waterfall_versions"."output"::text IN ('founder_name', 'personal_email')
  ) AS "answer"
  WHERE EXISTS (
    SELECT 1 FROM "attempts"
    WHERE "attempts"."lookup_id" = "lookups"."id" AND "attempts"."outcome" = 'accepted'
  )
  UNION ALL
  SELECT 2, "workspace_id", "field", "text", "origin"
  FROM "old_details"
  WHERE "origin" IS NOT NULL AND "field" IN ('work_email', 'phone')
  UNION ALL
  SELECT 3, "workspace_id", 'work_email', lower("email"), 'unknown' FROM "email_checks"
) AS "found"
WHERE "text" <> ''
ORDER BY "workspace_id", "field", "text", "rank", "origin";--> statement-breakpoint
ANALYZE "old_details";--> statement-breakpoint
ANALYZE "found_texts";--> statement-breakpoint
CREATE TEMPORARY TABLE "found_details" ON COMMIT DROP AS
WITH "named" AS (
  SELECT "old_details"."row_id", "old_details"."lead_id", "old_details"."key", "old_details"."field",
    "old_details"."text", "old_details"."is_copy",
    coalesce("old_details"."origin", "found_texts"."origin") AS "origin"
  FROM "old_details"
  LEFT JOIN "found_texts" ON "found_texts"."workspace_id" = "old_details"."workspace_id"
    AND "found_texts"."field" = "old_details"."field"
    AND "found_texts"."text" = "old_details"."text"
  WHERE NOT "old_details"."is_deleted"
), "settled" AS (
  SELECT "detail"."row_id", "detail"."key", "detail"."field",
    CASE
      WHEN "detail"."origin" IS NOT NULL OR NOT "detail"."is_copy" THEN "detail"."origin"
      WHEN "first"."row_id" IS NULL THEN 'unknown'
      WHEN "first"."origin" IS NOT NULL THEN "first"."origin"
      WHEN "first"."text" IS DISTINCT FROM "detail"."text"
        AND lower(regexp_replace("leads"."country", '[\s\u00a0\u2007\u202f\ufeff]+', '', 'g'))
          IS DISTINCT FROM "detail"."text" THEN 'unknown'
    END AS "origin"
  FROM "named" AS "detail"
  LEFT JOIN "named" AS "first" ON "detail"."is_copy" AND NOT "first"."is_copy"
    AND "first"."lead_id" = "detail"."lead_id" AND "first"."field" = "detail"."field"
  LEFT JOIN "leads" ON "leads"."row_id" = "first"."row_id" AND "detail"."field" = 'country'
)
SELECT "row_id", jsonb_object_agg("key", "origin") AS "by_key",
  coalesce(
    jsonb_object_agg("field", "origin") FILTER (WHERE "field" IN ('name', 'country', 'work_email', 'phone')),
    '{}'
  ) AS "by_field"
FROM "settled"
WHERE "origin" IS NOT NULL
GROUP BY "row_id";--> statement-breakpoint
ANALYZE "found_details";--> statement-breakpoint
UPDATE "sheet_rows" SET "origins" = "found_details"."by_key"
FROM "found_details"
WHERE "sheet_rows"."id" = "found_details"."row_id";--> statement-breakpoint
UPDATE "leads" SET "origins" = "found_details"."by_field"
FROM "found_details"
WHERE "leads"."row_id" = "found_details"."row_id";--> statement-breakpoint
CREATE OR REPLACE FUNCTION "track_sheet_rows_update"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "lead_changes" ("sheet_id", "row_id")
  SELECT new_rows."sheet_id", new_rows."id"
  FROM new_rows
  JOIN old_rows ON old_rows."id" = new_rows."id"
  WHERE old_rows."values" IS DISTINCT FROM new_rows."values"
    OR old_rows."origins" IS DISTINCT FROM new_rows."origins"
    OR old_rows."deleted_at" IS DISTINCT FROM new_rows."deleted_at";
  RETURN NULL;
END;
$$;--> statement-breakpoint
INSERT INTO "lead_changes" ("sheet_id")
SELECT "id" FROM "sheets"
WHERE "deleted_at" IS NULL AND NOT EXISTS (
  SELECT 1 FROM "lead_changes"
  WHERE "lead_changes"."sheet_id" = "sheets"."id" AND "lead_changes"."row_id" IS NULL
);
