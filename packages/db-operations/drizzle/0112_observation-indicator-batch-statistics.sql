-- Each indicator's observations belong to its own upload batches, so a filter on both columns
-- keeps the rows a filter on indicator_id alone does. Without these statistics the planner
-- multiplies the two selectivities and expects a handful of rows. The read-model series insert
-- then picks a plan that never finishes for an indicator with thousands of observations.
CREATE STATISTICS "observation_indicator_batch_stats" (dependencies)
  ON "indicator_id", "upload_batch_id" FROM "observation";--> statement-breakpoint
-- The statistics are empty until the table is next analyzed.
ANALYZE "observation";
