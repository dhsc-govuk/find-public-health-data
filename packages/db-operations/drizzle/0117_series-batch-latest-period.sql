-- The published view lists its columns, so it comes back reading the new one. `db migrate`
-- recreates the preview views from it afterwards.
DROP VIEW published.observation_series_batch;--> statement-breakpoint
ALTER TABLE "observation_series_batch" ADD COLUMN "latest_period" date;--> statement-breakpoint
-- Filled here as the read-model rebuild works it out, so the sort is right before the next
-- rebuild: the latest period end of each published batch's published observations.
UPDATE observation_series_batch b SET latest_period = latest.period
FROM (
  SELECT o.upload_batch_id, max(o.to_date) AS period
  FROM observation o
  JOIN indicator_version v ON v.upload_batch_id = o.upload_batch_id
  JOIN current_published_version cpv ON cpv.id = v.id
  WHERE o.is_current_series AND o.from_date >= coalesce(v.published_from, '-infinity')
  GROUP BY o.upload_batch_id
) latest
WHERE latest.upload_batch_id = b.upload_batch_id;--> statement-breakpoint
CREATE VIEW published.observation_series_batch AS
SELECT b.indicator_id, b.trend, b.latest_period, b.version FROM observation_series_batch b
JOIN current_published_version cpv ON cpv.indicator_id = b.indicator_id
JOIN indicator_version v ON v.id = cpv.id AND v.upload_batch_id = b.upload_batch_id;
--> statement-breakpoint
GRANT SELECT ON published.observation_series_batch TO public_api, internal_api;
