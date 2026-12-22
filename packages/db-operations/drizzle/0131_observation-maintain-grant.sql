-- The internal API analyzes observation after an upload, so the planner has fresh statistics when
-- publication rebuilds the read models from the new batch. Only the table's owner or a role with
-- MAINTAIN may analyze it. Without the grant Postgres skips the table with a warning and the
-- statement still succeeds, so nothing would fail.
GRANT MAINTAIN ON "observation" TO internal_api;--> statement-breakpoint
-- Batches uploaded before this migration were never analyzed by their upload.
ANALYZE "observation";
