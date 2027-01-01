ALTER TYPE "public"."lead_field" ADD VALUE 'whatsapp';--> statement-breakpoint
ALTER TYPE "public"."lead_field" ADD VALUE 'instagram';--> statement-breakpoint
ALTER TYPE "public"."lead_field" ADD VALUE 'tiktok';--> statement-breakpoint
ALTER TYPE "public"."lead_field" ADD VALUE 'snapchat';--> statement-breakpoint
ALTER TYPE "public"."lead_field" ADD VALUE 'commercial_registration';--> statement-breakpoint
ALTER TYPE "public"."lead_field" ADD VALUE 'tools';--> statement-breakpoint
ALTER TYPE "public"."output_kind" ADD VALUE 'whatsapp';--> statement-breakpoint
ALTER TYPE "public"."output_kind" ADD VALUE 'instagram';--> statement-breakpoint
ALTER TYPE "public"."output_kind" ADD VALUE 'tiktok';--> statement-breakpoint
ALTER TYPE "public"."output_kind" ADD VALUE 'snapchat';--> statement-breakpoint
ALTER TYPE "public"."output_kind" ADD VALUE 'commercial_registration';--> statement-breakpoint
ALTER TYPE "public"."output_kind" ADD VALUE 'tools';--> statement-breakpoint
ALTER TABLE "site_checks" ADD COLUMN "tiktok" text;--> statement-breakpoint
ALTER TABLE "site_checks" ADD COLUMN "snapchat" text;--> statement-breakpoint
ALTER TABLE "site_checks" ADD COLUMN "commercial_registration" text;--> statement-breakpoint
ALTER TABLE "site_checks" ADD COLUMN "reading" integer DEFAULT 1 NOT NULL;