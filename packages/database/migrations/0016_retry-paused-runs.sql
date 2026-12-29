ALTER TABLE "data_source" ADD COLUMN "retry_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "data_source" ADD COLUMN "retry_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "retried_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "data_source" ADD CONSTRAINT "data_source_retries" CHECK ("data_source"."retry_count" >= 0);