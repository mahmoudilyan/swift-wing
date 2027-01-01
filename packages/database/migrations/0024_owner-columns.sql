ALTER TYPE "public"."lead_field" ADD VALUE 'monthly_visits';--> statement-breakpoint
ALTER TYPE "public"."lead_field" ADD VALUE 'team_tools';--> statement-breakpoint
ALTER TYPE "public"."lead_field" ADD VALUE 'founder_name';--> statement-breakpoint
ALTER TYPE "public"."lead_field" ADD VALUE 'founder_linkedin';--> statement-breakpoint
ALTER TYPE "public"."lead_field" ADD VALUE 'personal_email';--> statement-breakpoint
ALTER TYPE "public"."output_kind" ADD VALUE 'personal_email' BEFORE 'whatsapp';--> statement-breakpoint
ALTER TYPE "public"."output_kind" ADD VALUE 'founder_name' BEFORE 'instagram_followers';--> statement-breakpoint
ALTER TYPE "public"."output_kind" ADD VALUE 'founder_linkedin' BEFORE 'instagram_followers';--> statement-breakpoint
ALTER TYPE "public"."output_kind" ADD VALUE 'monthly_visits';--> statement-breakpoint
ALTER TYPE "public"."output_kind" ADD VALUE 'team_tools';--> statement-breakpoint
ALTER TABLE "attempts" DROP CONSTRAINT "attempts_lookup";--> statement-breakpoint
ALTER TABLE "workspaces" ALTER COLUMN "default_lead_limit_micros" SET DEFAULT 100000;--> statement-breakpoint
ALTER TABLE "site_checks" ADD COLUMN "tools" text[];--> statement-breakpoint
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_lookup" CHECK (coalesce("attempts"."outcome" = 'opted_out', false) or coalesce("attempts"."outcome" in ('missing_input', 'over_row_limit'), false) = ("attempts"."lookup_id" is null));