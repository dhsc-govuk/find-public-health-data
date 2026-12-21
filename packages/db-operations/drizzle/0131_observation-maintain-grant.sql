-- An upload analyzes observation once its batch has loaded, so the planner knows the new batch
-- before the check pages and the read-model rebuild at publication read it. Only the table's
-- owner or a role with MAINTAIN may analyze it. Without the grant Postgres skips the table with
-- a warning and the statement still succeeds, so nothing would fail.
GRANT MAINTAIN ON "observation" TO internal_api;--> statement-breakpoint
-- Batches uploaded before this migration were never analyzed by their upload.
ANALYZE "observation";
