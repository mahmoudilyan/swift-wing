ALTER TABLE "list_builds" DROP CONSTRAINT "list_builds_source";--> statement-breakpoint
ALTER TABLE "list_builds" ADD COLUMN "sources" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
UPDATE "list_builds" SET "sources" = (
  SELECT jsonb_agg(
    jsonb_build_object(
      'page', CASE
        WHEN place = "list_builds"."branch" THEN "list_builds"."page"
        WHEN place = 0 THEN "list_builds"."pages_read" - "list_builds"."page" + 2
        ELSE 1
      END,
      'pageSize', 100,
      'cursor', CASE WHEN place = "list_builds"."branch" THEN "list_builds"."cursor" END,
      'isDone', place < "list_builds"."branch"
    ) ORDER BY place
  )
  FROM generate_series(0, CASE "list_builds"."query" ->> 'match'
    WHEN 'all' THEN 0
    ELSE jsonb_array_length("list_builds"."query" -> 'technologies') - 1
  END) AS place
) WHERE "kind" = 'companies';--> statement-breakpoint
ALTER TABLE "list_builds" DROP COLUMN "cursor";--> statement-breakpoint
ALTER TABLE "list_builds" ADD CONSTRAINT "list_builds_source" CHECK (case "list_builds"."kind" when 'people' then "list_builds"."rules" is not null and "list_builds"."query" is null and "list_builds"."sources" = '[]'::jsonb else "list_builds"."query" is not null and "list_builds"."rules" is null and "list_builds"."sources" <> '[]'::jsonb end);