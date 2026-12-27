CREATE TYPE "public"."column_kind" AS ENUM('text', 'waterfall');--> statement-breakpoint
CREATE TABLE "import_rejections" (
	"import_id" uuid NOT NULL,
	"line_number" integer NOT NULL,
	"reason" text NOT NULL,
	CONSTRAINT "import_rejections_import_id_line_number_pk" PRIMARY KEY("import_id","line_number")
);
--> statement-breakpoint
CREATE TABLE "imports" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"sheet_id" uuid NOT NULL,
	"file_name" text NOT NULL,
	"imported_count" integer NOT NULL,
	"rejected_count" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sheet_columns" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"sheet_id" uuid NOT NULL,
	"key" integer NOT NULL,
	"kind" "column_kind" NOT NULL,
	"name" text NOT NULL,
	"position" integer NOT NULL,
	"width" integer DEFAULT 180 NOT NULL,
	"hidden" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "sheet_columns_sheetId_key_unique" UNIQUE("sheet_id","key"),
	CONSTRAINT "sheet_columns_sheetId_id_unique" UNIQUE("sheet_id","id")
);
--> statement-breakpoint
CREATE TABLE "sheet_rows" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"sheet_id" uuid NOT NULL,
	"position" bigint NOT NULL,
	"values" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "sheet_rows_sheetId_id_unique" UNIQUE("sheet_id","id")
);
--> statement-breakpoint
CREATE TABLE "sheets" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"next_column_key" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "workspaces" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clerk_organization_id" text,
	"name" text NOT NULL,
	"monthly_allowance_micros" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspaces_clerkOrganizationId_unique" UNIQUE("clerk_organization_id"),
	CONSTRAINT "workspaces_allowance" CHECK ("workspaces"."monthly_allowance_micros" >= 0)
);
--> statement-breakpoint
ALTER TABLE "import_rejections" ADD CONSTRAINT "import_rejections_import_id_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."imports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imports" ADD CONSTRAINT "imports_sheet_id_sheets_id_fk" FOREIGN KEY ("sheet_id") REFERENCES "public"."sheets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheet_columns" ADD CONSTRAINT "sheet_columns_sheet_id_sheets_id_fk" FOREIGN KEY ("sheet_id") REFERENCES "public"."sheets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheet_rows" ADD CONSTRAINT "sheet_rows_sheet_id_sheets_id_fk" FOREIGN KEY ("sheet_id") REFERENCES "public"."sheets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheets" ADD CONSTRAINT "sheets_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "imports_sheet_id_index" ON "imports" USING btree ("sheet_id");--> statement-breakpoint
CREATE INDEX "sheet_rows_live" ON "sheet_rows" USING btree ("sheet_id","position","id") WHERE "sheet_rows"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "sheets_workspace_id_created_at_index" ON "sheets" USING btree ("workspace_id","created_at");