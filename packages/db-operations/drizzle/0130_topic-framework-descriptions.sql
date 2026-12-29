-- Three topics take the tagging framework document's descriptions. The core data import only
-- inserts topics, so a database that already holds them changes here; a new database gets the
-- same descriptions from the import. Each description changes only while it is still the one the
-- core data import gave it, so an edit an admin has made is kept. Each change is recorded as an
-- edit by the core data import, so the topic dashboard's Last edited columns show it.
UPDATE topic
SET description = 'Liver disease, including disease linked to alcohol.',
  updated_at = now(),
  updated_by = '01a154fb-1a99-7705-9016-05db53119b93'
WHERE id = '019f93b8-2b47-75d0-b03a-edc26d6344d9'
  AND description = 'Liver disease, including disease linked to alcohol and fatty liver.';--> statement-breakpoint
UPDATE topic
SET description = 'How infections are prevented, detected and controlled, including vaccination (health protection).',
  updated_at = now(),
  updated_by = '01a154fb-1a99-7705-9016-05db53119b93'
WHERE id = '01a15bd5-b819-7198-9a23-2c2c9834e0f9'
  AND description = 'How infections are prevented, detected and controlled, including vaccination, healthcare-associated infections and antibiotic resistance (health protection).';--> statement-breakpoint
UPDATE topic
SET description = 'Differences in health and inequalities between areas and groups, and the health of groups at greater risk of poor health.',
  updated_at = now(),
  updated_by = '01a154fb-1a99-7705-9016-05db53119b93'
WHERE id = '01a15bd5-b819-7198-9a23-2c32f52ed884'
  AND description = 'Differences in health between areas and groups, and the health of groups at greater risk of poor health.';
