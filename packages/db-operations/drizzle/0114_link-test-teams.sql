-- Teams A, B and C, which an earlier migration inserted in every environment, become the test
-- teams that identity/ creates in the Entra tenant, nested in Test publishers. Without the link,
-- a test team member's first sign-in would add a second team of the same name. In tst and prd,
-- Test publishers isn't one of TEAM_PARENT_GROUPS, so they don't count as teams there. A team
-- that already has a group keeps it, and a group another row already has stays with that row.
UPDATE "team" AS t
SET "entra_group_id" = linked.group_id::uuid,
  "parent_group_id" = '044a6430-5ef2-41d7-848c-fb86fa47bcd3',
  "type" = 'publishing',
  "updated_at" = now()
FROM (VALUES
  ('01a13c69-96aa-70af-81f9-10856a4023b2', '7823dfdc-e30b-43fe-b9c9-9471d52525c3'),
  ('01a13c69-96ab-7598-9ce0-eae589a6c7e7', 'ffc4d385-2be5-4ea9-8eb6-a4c01dea7463'),
  ('01a13c69-96ab-7598-9ce0-ef35bcca9627', 'e8efe9cb-3395-4b4e-af70-83003ba08984')
) AS linked (team_id, group_id)
WHERE t."id" = linked.team_id::uuid
  AND t."entra_group_id" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "team" WHERE "entra_group_id" = linked.group_id::uuid);
