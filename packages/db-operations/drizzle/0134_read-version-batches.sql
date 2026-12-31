-- Starting an update copies the published version's list. The lock makes a new draft wait until the
-- lists are repaired, or the repair wait for the draft. Otherwise the draft could copy a missing list
-- that the repair then never saw, and publishing it would hide the indicator's data.
LOCK TABLE "indicator_version" IN SHARE ROW EXCLUSIVE MODE;--> statement-breakpoint
-- Every version whose list of batches is missing or does not end with its batch gets a list holding
-- that batch alone. These are the drafts from before the lists, and versions written by the app that
-- ran while the lists were being added. Every upload so far holds the whole of its version's data.
DELETE FROM "indicator_version_batch" l
USING "indicator_version" v
WHERE v."id" = l."indicator_version_id"
  AND v."upload_batch_id" IS DISTINCT FROM (
    SELECT newest."upload_batch_id" FROM "indicator_version_batch" newest
    WHERE newest."indicator_version_id" = v."id"
    ORDER BY newest."position" DESC
    LIMIT 1
  );--> statement-breakpoint
INSERT INTO "indicator_version_batch"
  ("indicator_version_id", "position", "upload_batch_id", "indicator_id")
SELECT v."id", 0, v."upload_batch_id", v."indicator_id"
FROM "indicator_version" v
WHERE v."upload_batch_id" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM "indicator_version_batch" l WHERE l."indicator_version_id" = v."id"
  );--> statement-breakpoint
-- Replacing a view keeps its grants.
CREATE OR REPLACE VIEW "published"."observation" AS (SELECT o.id, o.indicator_id, o.area_id, o.from_date, o.to_date, o.value,
        o.count, o.denominator, o.denominator_2, o.lower_ci_95, o.upper_ci_95,
        o.lower_ci_998, o.upper_ci_998, o.created_at, o.numerator, o.dimension_key, o.period_type
      FROM public.observation o
      WHERE o.is_current_series
        AND o.from_date >= ((
        SELECT jsonb_object_agg(b.upload_batch_id, COALESCE(v.published_from, '-infinity'::date))
        FROM public.current_published_version cpv
        JOIN public.indicator_version v ON v.id = cpv.id
        JOIN public.indicator_version_batch b ON b.indicator_version_id = cpv.id
      ) ->> o.upload_batch_id::text)::date
        AND NOT EXISTS (
          SELECT 1 FROM public.observation_superseded s
          WHERE s.observation_id = o.id AND (
        SELECT jsonb_object_agg(b.upload_batch_id, COALESCE(v.published_from, '-infinity'::date))
        FROM public.current_published_version cpv
        JOIN public.indicator_version v ON v.id = cpv.id
        JOIN public.indicator_version_batch b ON b.indicator_version_id = cpv.id
      ) ? s.superseded_by::text
        ));--> statement-breakpoint
-- The dimension and note views show the rows of every published batch. They don't leave out the rows
-- of replaced observations, because readers find those rows by the ids in published.observation.
CREATE OR REPLACE VIEW published.observation_dimension AS
SELECT od.observation_id, od.dimension_value_id, od.dimension_type_id
FROM public.observation_dimension od
WHERE EXISTS (
  SELECT 1 FROM public.observation o
  WHERE o.id = od.observation_id
    AND o.is_current_series
    AND o.from_date >= ((
      SELECT jsonb_object_agg(b.upload_batch_id, COALESCE(v.published_from, '-infinity'::date))
      FROM public.current_published_version cpv
      JOIN public.indicator_version v ON v.id = cpv.id
      JOIN public.indicator_version_batch b ON b.indicator_version_id = cpv.id
    ) ->> o.upload_batch_id::text)::date
);
--> statement-breakpoint
CREATE OR REPLACE VIEW published.observation_note AS
SELECT onote.observation_id, onote.note_type_id
FROM public.observation_note onote
WHERE EXISTS (
  SELECT 1 FROM public.observation o
  WHERE o.id = onote.observation_id
    AND o.is_current_series
    AND o.from_date >= ((
      SELECT jsonb_object_agg(b.upload_batch_id, COALESCE(v.published_from, '-infinity'::date))
      FROM public.current_published_version cpv
      JOIN public.indicator_version v ON v.id = cpv.id
      JOIN public.indicator_version_batch b ON b.indicator_version_id = cpv.id
    ) ->> o.upload_batch_id::text)::date
);
