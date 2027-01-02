ALTER TABLE "imports" ADD COLUMN "unanswered_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "imports" ADD COLUMN "refused_count" integer DEFAULT 0 NOT NULL;