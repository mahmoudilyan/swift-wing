CREATE TYPE "public"."attempt_outcome" AS ENUM('accepted', 'rejected', 'not_found', 'failed', 'opted_out', 'missing_input', 'over_row_limit');--> statement-breakpoint
CREATE TYPE "public"."cell_status" AS ENUM('queued', 'running', 'found', 'not_found', 'error', 'skipped');--> statement-breakpoint
CREATE TYPE "public"."cost_source" AS ENUM('treg', 'assumed');--> statement-breakpoint
CREATE TYPE "public"."lookup_status" AS ENUM('waiting', 'in_progress', 'found', 'not_found', 'failed', 'unknown');--> statement-breakpoint
CREATE TYPE "public"."pause_reason" AS ENUM('spending_limit', 'workspace_allowance', 'provider_price', 'provider_unavailable', 'service_unavailable');--> statement-breakpoint
CREATE TYPE "public"."run_kind" AS ENUM('full', 'test');--> statement-breakpoint
CREATE TYPE "public"."run_status" AS ENUM('starting', 'running', 'paused', 'stopping', 'stopped', 'ending', 'ended', 'finished');--> statement-breakpoint
CREATE TYPE "public"."verification" AS ENUM('verified', 'unverified', 'no_status');--> statement-breakpoint
CREATE TYPE "public"."charge_basis" AS ENUM('lookup', 'result');--> statement-breakpoint
CREATE TYPE "public"."condition_operator" AS ENUM('is_empty', 'is_not_empty', 'equals', 'contains');--> statement-breakpoint
CREATE TYPE "public"."output_kind" AS ENUM('work_email', 'phone_number', 'company_domain', 'job_title');--> statement-breakpoint
CREATE TABLE "attempts" (
	"run_id" uuid NOT NULL,
	"row_id" uuid NOT NULL,
	"pass" integer NOT NULL,
	"position" integer NOT NULL,
	"lookup_id" uuid,
	"reused" boolean DEFAULT false NOT NULL,
	"outcome" "attempt_outcome",
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attempts_run_id_row_id_pass_position_pk" PRIMARY KEY("run_id","row_id","pass","position"),
	CONSTRAINT "attempts_lookup" CHECK (coalesce("attempts"."outcome" in ('missing_input', 'over_row_limit'), false) = ("attempts"."lookup_id" is null))
);
--> statement-breakpoint
CREATE TABLE "enriched_cells" (
	"sheet_id" uuid NOT NULL,
	"row_id" uuid NOT NULL,
	"column_id" uuid NOT NULL,
	"status" "cell_status",
	"run_id" uuid,
	"value_run_id" uuid,
	"value_endpoint_id" text,
	"edited_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "enriched_cells_row_id_column_id_pk" PRIMARY KEY("row_id","column_id"),
	CONSTRAINT "enriched_cells_final" CHECK ("enriched_cells"."status" is null or "enriched_cells"."status" not in ('queued', 'running')),
	CONSTRAINT "enriched_cells_reason" CHECK ("enriched_cells"."status" is not null or "enriched_cells"."edited_at" is not null)
);
--> statement-breakpoint
CREATE TABLE "lookups" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"run_id" uuid NOT NULL,
	"endpoint_id" text NOT NULL,
	"input_hash" text NOT NULL,
	"pass" integer NOT NULL,
	"status" "lookup_status" NOT NULL,
	"owner_row_id" uuid NOT NULL,
	"usage_month" date NOT NULL,
	"token_fingerprint" text NOT NULL,
	"send_count" integer DEFAULT 0 NOT NULL,
	"sent_at" timestamp with time zone,
	"rate_limited_until" timestamp with time zone,
	"reserved_micros" bigint NOT NULL,
	"cost_micros" bigint,
	"cost_source" "cost_source",
	"served_via" text,
	"treg_call_id" text,
	"value" text,
	"verification" "verification",
	"failure_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "lookups_runId_id_unique" UNIQUE("run_id","id"),
	CONSTRAINT "lookups_runId_endpointId_inputHash_pass_unique" UNIQUE("run_id","endpoint_id","input_hash","pass"),
	CONSTRAINT "lookups_reserved" CHECK ("lookups"."reserved_micros" >= 0 and ("lookups"."status" = 'in_progress' or "lookups"."reserved_micros" = 0)),
	CONSTRAINT "lookups_settled" CHECK (("lookups"."status" in ('waiting', 'in_progress')) = ("lookups"."cost_micros" is null)),
	CONSTRAINT "lookups_cost_source" CHECK (("lookups"."cost_micros" is null) = ("lookups"."cost_source" is null))
);
--> statement-breakpoint
CREATE TABLE "run_cells" (
	"sheet_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"row_id" uuid NOT NULL,
	"held_column_id" uuid,
	"ordinal" integer NOT NULL,
	"pass" integer DEFAULT 1 NOT NULL,
	"status" "cell_status" DEFAULT 'queued' NOT NULL,
	"inputs" jsonb,
	"needed_micros" bigint,
	"edited_at" timestamp with time zone,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "run_cells_run_id_row_id_pk" PRIMARY KEY("run_id","row_id")
);
--> statement-breakpoint
CREATE TABLE "run_prices" (
	"run_id" uuid NOT NULL,
	"endpoint_id" text NOT NULL,
	"price_micros" bigint NOT NULL,
	CONSTRAINT "run_prices_run_id_endpoint_id_pk" PRIMARY KEY("run_id","endpoint_id")
);
--> statement-breakpoint
CREATE TABLE "runs" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"sheet_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"column_id" uuid,
	"column_name" text NOT NULL,
	"kind" "run_kind" NOT NULL,
	"status" "run_status" DEFAULT 'starting' NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"pause_reason" "pause_reason",
	"blocked_endpoint_id" text,
	"blocked_price_micros" bigint,
	"skipped_endpoint_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"spending_limit_micros" bigint,
	"reserved_micros" bigint DEFAULT 0 NOT NULL,
	"spent_micros" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "runs_sheetId_id_unique" UNIQUE("sheet_id","id"),
	CONSTRAINT "runs_money" CHECK ("runs"."reserved_micros" >= 0 and "runs"."spent_micros" >= 0),
	CONSTRAINT "runs_pause" CHECK (("runs"."status" = 'paused') = ("runs"."pause_reason" is not null))
);
--> statement-breakpoint
CREATE TABLE "waterfall_inputs" (
	"sheet_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"name" text NOT NULL,
	"column_id" uuid NOT NULL,
	CONSTRAINT "waterfall_inputs_version_id_name_pk" PRIMARY KEY("version_id","name")
);
--> statement-breakpoint
CREATE TABLE "waterfall_steps" (
	"version_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"endpoint_id" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"require_verified" boolean DEFAULT false NOT NULL,
	"price_micros" bigint NOT NULL,
	"charge_basis" charge_basis NOT NULL,
	CONSTRAINT "waterfall_steps_version_id_position_pk" PRIMARY KEY("version_id","position"),
	CONSTRAINT "waterfall_steps_versionId_endpointId_unique" UNIQUE("version_id","endpoint_id"),
	CONSTRAINT "waterfall_steps_price" CHECK ("waterfall_steps"."price_micros" >= 0)
);
--> statement-breakpoint
CREATE TABLE "waterfall_versions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"sheet_id" uuid NOT NULL,
	"column_id" uuid,
	"number" integer,
	"output" "output_kind" NOT NULL,
	"row_limit_micros" bigint,
	"condition_column_id" uuid,
	"condition_operator" "condition_operator",
	"condition_operand" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "waterfall_versions_sheetId_id_unique" UNIQUE("sheet_id","id"),
	CONSTRAINT "waterfall_versions_columnId_number_unique" UNIQUE("column_id","number"),
	CONSTRAINT "waterfall_versions_saved" CHECK (("waterfall_versions"."column_id" is null) = ("waterfall_versions"."number" is null)),
	CONSTRAINT "waterfall_versions_condition" CHECK (("waterfall_versions"."condition_column_id" is null) = ("waterfall_versions"."condition_operator" is null))
);
--> statement-breakpoint
CREATE TABLE "workspace_usage" (
	"workspace_id" uuid NOT NULL,
	"month" date NOT NULL,
	"reserved_micros" bigint DEFAULT 0 NOT NULL,
	"spent_micros" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "workspace_usage_workspace_id_month_pk" PRIMARY KEY("workspace_id","month"),
	CONSTRAINT "workspace_usage_money" CHECK ("workspace_usage"."reserved_micros" >= 0 and "workspace_usage"."spent_micros" >= 0),
	CONSTRAINT "workspace_usage_month" CHECK (extract(day from "workspace_usage"."month") = 1)
);
--> statement-breakpoint
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_run_id_row_id_run_cells_run_id_row_id_fk" FOREIGN KEY ("run_id","row_id") REFERENCES "public"."run_cells"("run_id","row_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_run_id_lookup_id_lookups_run_id_id_fk" FOREIGN KEY ("run_id","lookup_id") REFERENCES "public"."lookups"("run_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enriched_cells" ADD CONSTRAINT "enriched_cells_sheet_id_row_id_sheet_rows_sheet_id_id_fk" FOREIGN KEY ("sheet_id","row_id") REFERENCES "public"."sheet_rows"("sheet_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enriched_cells" ADD CONSTRAINT "enriched_cells_sheet_id_column_id_sheet_columns_sheet_id_id_fk" FOREIGN KEY ("sheet_id","column_id") REFERENCES "public"."sheet_columns"("sheet_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enriched_cells" ADD CONSTRAINT "enriched_cells_sheet_id_run_id_runs_sheet_id_id_fk" FOREIGN KEY ("sheet_id","run_id") REFERENCES "public"."runs"("sheet_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enriched_cells" ADD CONSTRAINT "enriched_cells_sheet_id_value_run_id_runs_sheet_id_id_fk" FOREIGN KEY ("sheet_id","value_run_id") REFERENCES "public"."runs"("sheet_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lookups" ADD CONSTRAINT "lookups_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_cells" ADD CONSTRAINT "run_cells_sheet_id_run_id_runs_sheet_id_id_fk" FOREIGN KEY ("sheet_id","run_id") REFERENCES "public"."runs"("sheet_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_cells" ADD CONSTRAINT "run_cells_sheet_id_row_id_sheet_rows_sheet_id_id_fk" FOREIGN KEY ("sheet_id","row_id") REFERENCES "public"."sheet_rows"("sheet_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_cells" ADD CONSTRAINT "run_cells_sheet_id_held_column_id_sheet_columns_sheet_id_id_fk" FOREIGN KEY ("sheet_id","held_column_id") REFERENCES "public"."sheet_columns"("sheet_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_prices" ADD CONSTRAINT "run_prices_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_sheet_id_sheets_id_fk" FOREIGN KEY ("sheet_id") REFERENCES "public"."sheets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_sheet_id_version_id_waterfall_versions_sheet_id_id_fk" FOREIGN KEY ("sheet_id","version_id") REFERENCES "public"."waterfall_versions"("sheet_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_sheet_id_column_id_sheet_columns_sheet_id_id_fk" FOREIGN KEY ("sheet_id","column_id") REFERENCES "public"."sheet_columns"("sheet_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waterfall_inputs" ADD CONSTRAINT "waterfall_inputs_sheet_id_version_id_waterfall_versions_sheet_id_id_fk" FOREIGN KEY ("sheet_id","version_id") REFERENCES "public"."waterfall_versions"("sheet_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waterfall_inputs" ADD CONSTRAINT "waterfall_inputs_sheet_id_column_id_sheet_columns_sheet_id_id_fk" FOREIGN KEY ("sheet_id","column_id") REFERENCES "public"."sheet_columns"("sheet_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waterfall_steps" ADD CONSTRAINT "waterfall_steps_version_id_waterfall_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."waterfall_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waterfall_versions" ADD CONSTRAINT "waterfall_versions_sheet_id_sheets_id_fk" FOREIGN KEY ("sheet_id") REFERENCES "public"."sheets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waterfall_versions" ADD CONSTRAINT "waterfall_versions_sheet_id_column_id_sheet_columns_sheet_id_id_fk" FOREIGN KEY ("sheet_id","column_id") REFERENCES "public"."sheet_columns"("sheet_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waterfall_versions" ADD CONSTRAINT "waterfall_versions_sheet_id_condition_column_id_sheet_columns_sheet_id_id_fk" FOREIGN KEY ("sheet_id","condition_column_id") REFERENCES "public"."sheet_columns"("sheet_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_usage" ADD CONSTRAINT "workspace_usage_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attempts_lookup_id_index" ON "attempts" USING btree ("lookup_id");--> statement-breakpoint
CREATE INDEX "enriched_cells_column_id_status_index" ON "enriched_cells" USING btree ("column_id","status");--> statement-breakpoint
CREATE INDEX "enriched_cells_run_id_index" ON "enriched_cells" USING btree ("run_id");--> statement-breakpoint
CREATE INDEX "enriched_cells_value_run_id_index" ON "enriched_cells" USING btree ("value_run_id");--> statement-breakpoint
CREATE INDEX "lookups_open" ON "lookups" USING btree ("run_id") WHERE "lookups"."status" in ('waiting', 'in_progress');--> statement-breakpoint
CREATE UNIQUE INDEX "run_cells_one_unfinished_run" ON "run_cells" USING btree ("row_id","held_column_id") WHERE "run_cells"."held_column_id" is not null;--> statement-breakpoint
CREATE INDEX "run_cells_row_id_index" ON "run_cells" USING btree ("row_id");--> statement-breakpoint
CREATE INDEX "run_cells_run_id_status_ordinal_index" ON "run_cells" USING btree ("run_id","status","ordinal");--> statement-breakpoint
CREATE INDEX "run_cells_run_id_changed_at_index" ON "run_cells" USING btree ("run_id","changed_at");--> statement-breakpoint
CREATE INDEX "runs_sheet_id_created_at_index" ON "runs" USING btree ("sheet_id","created_at");--> statement-breakpoint
CREATE INDEX "runs_version_id_index" ON "runs" USING btree ("version_id");--> statement-breakpoint
CREATE INDEX "runs_active" ON "runs" USING btree ("status") WHERE "runs"."status" in ('starting', 'running', 'stopping', 'ending');--> statement-breakpoint
CREATE INDEX "waterfall_inputs_column_id_index" ON "waterfall_inputs" USING btree ("column_id");