CREATE VIEW published.postcode_area AS
SELECT postcode, msoa_area_id, icb_area_id FROM public.postcode_area;
--> statement-breakpoint
GRANT SELECT ON published.postcode_area TO public_api, internal_api;
