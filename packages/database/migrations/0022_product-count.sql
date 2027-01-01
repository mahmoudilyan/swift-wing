ALTER TYPE "public"."lead_field" ADD VALUE 'product_count' BEFORE 'instagram_followers';--> statement-breakpoint
ALTER TYPE "public"."output_kind" ADD VALUE 'product_count' BEFORE 'industry';--> statement-breakpoint
ALTER TABLE "site_checks" ADD COLUMN "product_count" integer;