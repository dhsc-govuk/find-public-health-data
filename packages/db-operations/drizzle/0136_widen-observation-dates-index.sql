-- The new index is built first, so that readers are only locked out while the old one is dropped.
CREATE INDEX "idx_observation_indicator_dates_dimension" ON "observation" USING btree ("indicator_id","from_date","to_date","dimension_key");--> statement-breakpoint
DROP INDEX "idx_observation_indicator_dates";