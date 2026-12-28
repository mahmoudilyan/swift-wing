WITH "headers" ("header", "field") AS (
  VALUES
    ('name', 'name'),
    ('full name', 'name'),
    ('contact name', 'name'),
    ('company', 'company'),
    ('company name', 'company'),
    ('organization', 'company'),
    ('organisation', 'company'),
    ('employer', 'company'),
    ('title', 'job_title'),
    ('job title', 'job_title'),
    ('role', 'job_title'),
    ('domain', 'company_domain'),
    ('website', 'company_domain'),
    ('company domain', 'company_domain'),
    ('company website', 'company_domain'),
    ('country', 'country'),
    ('industry', 'industry'),
    ('company size', 'company_size'),
    ('employees', 'company_size'),
    ('headcount', 'company_size'),
    ('linkedin', 'linkedin_url'),
    ('linkedin url', 'linkedin_url'),
    ('linkedin profile', 'linkedin_url'),
    ('email', 'work_email'),
    ('e mail', 'work_email'),
    ('work email', 'work_email'),
    ('email address', 'work_email'),
    ('business email', 'work_email'),
    ('phone', 'phone'),
    ('phone number', 'phone'),
    ('mobile', 'phone'),
    ('telephone', 'phone')
), "old_sheets" AS (
  SELECT "sheets"."id"
  FROM "sheets"
  WHERE EXISTS (
    SELECT 1 FROM "imports"
    WHERE "imports"."sheet_id" = "sheets"."id" AND "imports"."columns" = '[]'::jsonb
  )
  AND NOT EXISTS (
    SELECT 1 FROM "sheet_columns"
    WHERE "sheet_columns"."sheet_id" = "sheets"."id" AND "sheet_columns"."field" IS NOT NULL
  )
), "chosen" AS (
  SELECT DISTINCT ON ("sheet_columns"."sheet_id", "headers"."field")
    "sheet_columns"."id", "headers"."field"
  FROM "sheet_columns"
  JOIN "old_sheets" ON "old_sheets"."id" = "sheet_columns"."sheet_id"
  JOIN "headers"
    ON "headers"."header" = trim(regexp_replace(lower("sheet_columns"."name"), '[^a-z0-9]+', ' ', 'g'))
  WHERE "sheet_columns"."deleted_at" IS NULL AND "sheet_columns"."kind" = 'text'
  ORDER BY "sheet_columns"."sheet_id", "headers"."field", "sheet_columns"."position"
)
UPDATE "sheet_columns"
SET "field" = "chosen"."field"::"lead_field"
FROM "chosen"
WHERE "sheet_columns"."id" = "chosen"."id";
