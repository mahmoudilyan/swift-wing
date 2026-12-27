CREATE FUNCTION "track_sheet_rows_insert"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "lead_changes" ("sheet_id", "row_id")
  SELECT "sheet_id", "id" FROM new_rows;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "track_sheet_rows_insert" AFTER INSERT ON "sheet_rows"
REFERENCING NEW TABLE AS new_rows
FOR EACH STATEMENT EXECUTE FUNCTION "track_sheet_rows_insert"();--> statement-breakpoint
CREATE FUNCTION "track_sheet_rows_update"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "lead_changes" ("sheet_id", "row_id")
  SELECT new_rows."sheet_id", new_rows."id"
  FROM new_rows
  JOIN old_rows ON old_rows."id" = new_rows."id"
  WHERE old_rows."values" IS DISTINCT FROM new_rows."values"
    OR old_rows."deleted_at" IS DISTINCT FROM new_rows."deleted_at";
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "track_sheet_rows_update" AFTER UPDATE ON "sheet_rows"
REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows
FOR EACH STATEMENT EXECUTE FUNCTION "track_sheet_rows_update"();--> statement-breakpoint
CREATE FUNCTION "track_enriched_cells_insert"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "lead_changes" ("sheet_id", "row_id")
  SELECT DISTINCT "sheet_id", "row_id" FROM new_rows;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "track_enriched_cells_insert" AFTER INSERT ON "enriched_cells"
REFERENCING NEW TABLE AS new_rows
FOR EACH STATEMENT EXECUTE FUNCTION "track_enriched_cells_insert"();--> statement-breakpoint
CREATE FUNCTION "track_enriched_cells_update"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "lead_changes" ("sheet_id", "row_id")
  SELECT DISTINCT new_rows."sheet_id", new_rows."row_id"
  FROM new_rows
  JOIN old_rows ON old_rows."row_id" = new_rows."row_id"
    AND old_rows."column_id" = new_rows."column_id"
  WHERE old_rows."value_run_id" IS DISTINCT FROM new_rows."value_run_id"
    OR old_rows."edited_at" IS DISTINCT FROM new_rows."edited_at";
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "track_enriched_cells_update" AFTER UPDATE ON "enriched_cells"
REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows
FOR EACH STATEMENT EXECUTE FUNCTION "track_enriched_cells_update"();--> statement-breakpoint
CREATE FUNCTION "track_sheet_columns_insert"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "lead_changes" ("sheet_id")
  SELECT DISTINCT "sheet_id" FROM new_rows WHERE "field" IS NOT NULL;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "track_sheet_columns_insert" AFTER INSERT ON "sheet_columns"
REFERENCING NEW TABLE AS new_rows
FOR EACH STATEMENT EXECUTE FUNCTION "track_sheet_columns_insert"();--> statement-breakpoint
CREATE FUNCTION "track_sheet_columns_update"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "lead_changes" ("sheet_id")
  SELECT DISTINCT new_rows."sheet_id"
  FROM new_rows
  JOIN old_rows ON old_rows."id" = new_rows."id"
  WHERE old_rows."field" IS DISTINCT FROM new_rows."field"
    OR old_rows."deleted_at" IS DISTINCT FROM new_rows."deleted_at";
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "track_sheet_columns_update" AFTER UPDATE ON "sheet_columns"
REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows
FOR EACH STATEMENT EXECUTE FUNCTION "track_sheet_columns_update"();--> statement-breakpoint
CREATE FUNCTION "track_sheets_update"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "lead_changes" ("sheet_id")
  SELECT new_rows."id"
  FROM new_rows
  JOIN old_rows ON old_rows."id" = new_rows."id"
  WHERE old_rows."deleted_at" IS DISTINCT FROM new_rows."deleted_at";
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "track_sheets_update" AFTER UPDATE ON "sheets"
REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows
FOR EACH STATEMENT EXECUTE FUNCTION "track_sheets_update"();--> statement-breakpoint
INSERT INTO "lead_changes" ("sheet_id")
SELECT "id" FROM "sheets" WHERE "deleted_at" IS NULL;--> statement-breakpoint
INSERT INTO "credit_months" ("workspace_id", "month", "monthly_micros")
SELECT "workspace_usage"."workspace_id", "workspace_usage"."month", "workspaces"."monthly_allowance_micros"
FROM "workspace_usage"
JOIN "workspaces" ON "workspaces"."id" = "workspace_usage"."workspace_id";
