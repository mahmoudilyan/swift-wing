CREATE TYPE "public"."found_contact_kind" AS ENUM('email', 'phone', 'name');--> statement-breakpoint
CREATE TABLE "do_not_contact_phones" (
	"workspace_id" uuid NOT NULL,
	"entry_id" uuid NOT NULL,
	"phone" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "do_not_contact_phones_workspace_id_phone_entry_id_pk" PRIMARY KEY("workspace_id","phone","entry_id")
);
--> statement-breakpoint
CREATE TABLE "found_contacts" (
	"workspace_id" uuid NOT NULL,
	"kind" "found_contact_kind" NOT NULL,
	"value_hash" text NOT NULL,
	"source" text NOT NULL,
	"found_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "found_contacts_workspace_id_kind_value_hash_pk" PRIMARY KEY("workspace_id","kind","value_hash")
);
--> statement-breakpoint
ALTER TABLE "do_not_contact" ADD COLUMN "told_apart_by" "person_key_kind"[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "sheet_rows" ADD COLUMN "phone_typed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "do_not_contact_phones" ADD CONSTRAINT "do_not_contact_phones_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "found_contacts" ADD CONSTRAINT "found_contacts_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "do_not_contact_phones_workspace_id_entry_id_index" ON "do_not_contact_phones" USING btree ("workspace_id","entry_id");--> statement-breakpoint
UPDATE "do_not_contact" SET "told_apart_by" = "entries"."kinds"
FROM (
  SELECT "workspace_id", "entry_id", array_agg(DISTINCT "kind") AS "kinds"
  FROM "do_not_contact"
  WHERE "kind"::text IN ('linkedin', 'email', 'company_domain')
  GROUP BY "workspace_id", "entry_id"
) AS "entries"
WHERE "do_not_contact"."workspace_id" = "entries"."workspace_id"
  AND "do_not_contact"."entry_id" = "entries"."entry_id"
  AND "do_not_contact"."kind"::text IN ('name_domain', 'name_company');--> statement-breakpoint
CREATE FUNCTION "hash_found_contact"("workspace_id" uuid, "kind" text, "value" text) RETURNS text
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE AS $$
DECLARE
  folded text := lower(
    regexp_replace(
      normalize("value", NFC),
      '[\u0009-\u000d\u0020\u0085\u00a0\u00ad\u061c\u1680\u180e\u2000-\u200f\u2028-\u202f\u205f-\u2064\u2066-\u206f\u3000\ufeff]+', '', 'g'
    ) COLLATE "pg_unicode_fast"
  );
  mailbox text;
BEGIN
  IF "kind" = 'email' AND folded ~ '@(gmail|googlemail)\.com$' THEN
    mailbox := replace(regexp_replace(regexp_replace(folded, '@[^@]*$', ''), '\+.*$', ''), '.', '');
    IF mailbox <> '' THEN
      folded := mailbox || substring(folded FROM '@[^@]*$');
    END IF;
  ELSIF "kind" = 'phone' THEN
    folded := translate(folded, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
    folded := regexp_replace(regexp_replace(folded, '[^0-9]', '', 'g'), '^00', '');
  END IF;
  IF folded = '' THEN
    RETURN NULL;
  END IF;
  RETURN encode(sha256(convert_to("workspace_id"::text || ' ' || "kind" || ' ' || folded, 'UTF8')), 'hex');
END;
$$;--> statement-breakpoint
CREATE FUNCTION "remove_unused_blocked_phones"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM "do_not_contact_phones"
  USING (SELECT DISTINCT "workspace_id", "entry_id" FROM old_rows) AS "gone"
  WHERE "do_not_contact_phones"."workspace_id" = "gone"."workspace_id"
    AND "do_not_contact_phones"."entry_id" = "gone"."entry_id"
    AND NOT EXISTS (
      SELECT 1 FROM "do_not_contact"
      WHERE "do_not_contact"."workspace_id" = "gone"."workspace_id"
        AND "do_not_contact"."entry_id" = "gone"."entry_id"
    );
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "remove_unused_blocked_phones" AFTER DELETE ON "do_not_contact"
REFERENCING OLD TABLE AS old_rows
FOR EACH STATEMENT EXECUTE FUNCTION "remove_unused_blocked_phones"();--> statement-breakpoint
CREATE TEMPORARY TABLE "old_contacts" ON COMMIT DROP AS
SELECT "detail"."row_id", "detail"."workspace_id", "detail"."key", "detail"."field", "detail"."kind", "detail"."source",
  "detail"."is_deleted", "detail"."added_at",
  "hash_found_contact"("detail"."workspace_id", "detail"."kind", "detail"."value") AS "value_hash",
  "detail"."value" ~ '^\s*(\+|00)[0-9 ()./-]*$' AS "is_international"
FROM (
  SELECT "sheet_rows"."id" AS "row_id", "sheets"."workspace_id", "sheet_columns"."key"::text AS "key",
    "sheet_columns"."field"::text AS "field", "sheet_columns"."deleted_at" IS NOT NULL AS "is_deleted",
    least("sheet_rows"."created_at", uuid_extract_timestamp("sheet_rows"."lead_id")) AS "added_at",
    CASE
      WHEN "sheet_columns"."field"::text IN ('name', 'founder_name') THEN 'name'
      WHEN "sheet_columns"."field"::text IN ('work_email', 'personal_email') THEN 'email'
      WHEN "sheet_columns"."field" IS NOT NULL OR "old_columns"."is_whatsapp" THEN 'phone'
      WHEN strpos("sheet_rows"."values" ->> "sheet_columns"."key"::text, '@') > 0 THEN 'email'
      ELSE 'name'
    END AS "kind",
    "sheet_rows"."values" ->> "sheet_columns"."key"::text AS "value",
    coalesce(
      "sheet_rows"."origins" ->> "sheet_columns"."key"::text,
      CASE
        WHEN NOT "sheet_rows"."has_found_contacts" OR "sheet_columns"."field"::text IN ('name', 'founder_name', 'personal_email') THEN NULL
        WHEN "sheet_columns"."field"::text IN ('work_email', 'phone') THEN 'store_catalog'
        ELSE 'store_website'
      END
    ) AS "source"
  FROM "sheet_rows"
  JOIN "sheets" ON "sheets"."id" = "sheet_rows"."sheet_id"
  JOIN "sheet_columns" ON "sheet_columns"."sheet_id" = "sheet_rows"."sheet_id"
  CROSS JOIN LATERAL (
    SELECT "sheet_columns"."kind" = 'text' AND lower(btrim("sheet_columns"."name")) = 'whatsapp' AS "is_whatsapp"
  ) AS "old_columns"
  WHERE "sheet_columns"."field"::text IN ('name', 'work_email', 'phone', 'founder_name', 'personal_email', 'whatsapp')
    OR (
      "sheet_columns"."field" IS NULL
      AND ("old_columns"."is_whatsapp" OR "sheet_rows"."origins" ->> "sheet_columns"."key"::text <> 'people_search')
    )
) AS "detail"
WHERE lower(btrim("detail"."value")) NOT IN ('', '-', 'n/a', 'na', 'none', 'null');--> statement-breakpoint
INSERT INTO "found_contacts" ("workspace_id", "kind", "value_hash", "source", "found_at")
SELECT DISTINCT ON ("workspace_id", "kind", "value_hash")
  "workspace_id", "kind"::"found_contact_kind", "value_hash", "source", NULL::timestamp with time zone
FROM (
  SELECT 1 AS "rank", "sheets"."workspace_id", "answer"."kind", "lookups"."endpoint_id" AS "source",
    "hash_found_contact"("sheets"."workspace_id", "answer"."kind", "lookups"."value") AS "value_hash"
  FROM "lookups"
  JOIN "runs" ON "runs"."id" = "lookups"."run_id"
  JOIN "sheets" ON "sheets"."id" = "runs"."sheet_id"
  JOIN "waterfall_versions" ON "waterfall_versions"."id" = "runs"."version_id"
  CROSS JOIN LATERAL (
    SELECT CASE "waterfall_versions"."output"::text
      WHEN 'work_email' THEN 'email'
      WHEN 'personal_email' THEN 'email'
      WHEN 'phone_number' THEN 'phone'
      WHEN 'whatsapp' THEN 'phone'
      WHEN 'founder_name' THEN 'name'
    END AS "kind"
  ) AS "answer"
  WHERE "answer"."kind" IS NOT NULL
    AND lower(btrim("lookups"."value")) NOT IN ('', '-', 'n/a', 'na', 'none', 'null')
    AND EXISTS (
      SELECT 1 FROM "attempts"
      WHERE "attempts"."lookup_id" = "lookups"."id" AND "attempts"."outcome" = 'accepted'
    )
  UNION ALL
  SELECT 2, "workspace_id", "kind", "source", "value_hash"
  FROM "old_contacts"
  WHERE "source" <> 'unknown'
  UNION ALL
  SELECT 3, "workspace_id", 'email', 'unknown', "hash_found_contact"("workspace_id", 'email', "email")
  FROM "email_checks"
) AS "found"
WHERE "value_hash" IS NOT NULL
ORDER BY "workspace_id", "kind", "value_hash", "rank", "source";--> statement-breakpoint
INSERT INTO "found_contacts" ("workspace_id", "kind", "value_hash", "source")
SELECT DISTINCT "workspace_id", "kind"::"found_contact_kind", "value_hash", 'unknown'
FROM "old_contacts"
WHERE "source" = 'unknown' AND "value_hash" IS NOT NULL
ON CONFLICT DO NOTHING;--> statement-breakpoint
ANALYZE "old_contacts";--> statement-breakpoint
ANALYZE "found_contacts";--> statement-breakpoint
CREATE TEMPORARY TABLE "new_origins" ON COMMIT DROP AS
SELECT "old_contacts"."row_id",
  jsonb_object_agg("old_contacts"."key", "found_contacts"."source") AS "by_key",
  coalesce(
    jsonb_object_agg("old_contacts"."field", "found_contacts"."source")
      FILTER (WHERE "old_contacts"."field" IN ('name', 'work_email', 'phone')),
    '{}'
  ) AS "by_field"
FROM "old_contacts"
JOIN "sheet_rows" ON "sheet_rows"."id" = "old_contacts"."row_id"
JOIN "found_contacts" ON "found_contacts"."workspace_id" = "old_contacts"."workspace_id"
  AND "found_contacts"."kind" = "old_contacts"."kind"::"found_contact_kind"
  AND "found_contacts"."value_hash" = "old_contacts"."value_hash"
  AND "found_contacts"."found_at" IS NULL
LEFT JOIN (
  SELECT "workspace_id", "value_hash", min("added_at") AS "added_at"
  FROM "old_contacts"
  WHERE "kind" = 'name' AND "source" IS NOT NULL
  GROUP BY "workspace_id", "value_hash"
) AS "first" ON "old_contacts"."kind" = 'name'
  AND "first"."workspace_id" = "old_contacts"."workspace_id"
  AND "first"."value_hash" = "old_contacts"."value_hash"
WHERE NOT "sheet_rows"."origins" ? "old_contacts"."key" AND NOT "old_contacts"."is_deleted"
  AND ("old_contacts"."kind" <> 'name' OR "first"."added_at" <= "old_contacts"."added_at")
  AND ("old_contacts"."kind" <> 'phone' OR "old_contacts"."is_international")
GROUP BY "old_contacts"."row_id";--> statement-breakpoint
UPDATE "sheet_rows" SET "origins" = "sheet_rows"."origins" || "new_origins"."by_key"
FROM "new_origins"
WHERE "sheet_rows"."id" = "new_origins"."row_id";--> statement-breakpoint
UPDATE "leads" SET "origins" = "leads"."origins" || "new_origins"."by_field"
FROM "new_origins"
WHERE "leads"."row_id" = "new_origins"."row_id";--> statement-breakpoint
INSERT INTO "lead_changes" ("sheet_id")
SELECT "id" FROM "sheets"
WHERE "deleted_at" IS NULL AND NOT EXISTS (
  SELECT 1 FROM "lead_changes"
  WHERE "lead_changes"."sheet_id" = "sheets"."id" AND "lead_changes"."row_id" IS NULL
);
