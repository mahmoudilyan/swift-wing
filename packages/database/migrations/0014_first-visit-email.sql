ALTER TYPE "public"."notice_kind" ADD VALUE 'first_visit';--> statement-breakpoint
ALTER TABLE "email_choices" ADD COLUMN "first_visit" boolean DEFAULT true NOT NULL;