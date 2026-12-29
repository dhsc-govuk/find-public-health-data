-- Two sub-topics take new names. The core data import only inserts sub-topics, so a database that
-- already holds them changes here; a new database gets the same names from the import. Each is
-- renamed only while it still has the name the import gave it, so an admin's rename is kept. It is
-- also left alone if its topic already has a sub-topic with the new slug, which must be unique
-- within the topic. Each rename marks the topic as edited by the core data import, as a rename made
-- in the service marks it as edited by the admin.
WITH renamed AS (
  UPDATE subtopic
  SET title = 'Other cardiovascular disease',
    slug = 'other-cardiovascular-disease',
    updated_at = now()
  WHERE id = '01a15bd8-dac0-7004-9175-39f8569ea390'
    AND title = 'All cardiovascular disease'
    AND NOT EXISTS (
      SELECT 1 FROM subtopic AS sibling
      WHERE sibling.topic_id = subtopic.topic_id
        AND sibling.slug = 'other-cardiovascular-disease'
    )
  RETURNING topic_id
)
UPDATE topic
SET updated_at = now(),
  updated_by = '01a154fb-1a99-7705-9016-05db53119b93'
WHERE id IN (SELECT topic_id FROM renamed);--> statement-breakpoint
WITH renamed AS (
  UPDATE subtopic
  SET title = 'Chronic obstructive pulmonary disease (COPD)',
    slug = 'chronic-obstructive-pulmonary-disease',
    updated_at = now()
  WHERE id = '01a15bd8-dac0-7004-9175-3a0e6472035a'
    AND title = 'COPD'
    AND NOT EXISTS (
      SELECT 1 FROM subtopic AS sibling
      WHERE sibling.topic_id = subtopic.topic_id
        AND sibling.slug = 'chronic-obstructive-pulmonary-disease'
    )
  RETURNING topic_id
)
UPDATE topic
SET updated_at = now(),
  updated_by = '01a154fb-1a99-7705-9016-05db53119b93'
WHERE id IN (SELECT topic_id FROM renamed);
