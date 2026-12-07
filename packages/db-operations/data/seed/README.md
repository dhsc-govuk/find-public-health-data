# Seed data

The development and test seed is a cut of the live data migration's baseline: 14 approved
indicators, the areas they have data for, and some or all of their years. `pnpm db:seed-dummy-data`
loads it with the same importer that `db migrate-live-data` uses on tst and prd, so its rows are the
live data's own rows, in the same shape.

The files here are a baseline package: `manifest.json`, `indicator-relationships.json` and one
gzipped CSV per table. The manifest records each file's rows, bytes and SHA-256, and
`../../src/seed-package.test.ts` checks the committed files against it.

## What is in it

| ID    | Indicator                                           | Why it is in the seed                                                                           |
| ----- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| 108   | Under 75 mortality rate from all causes             | Directly standardised rate; sex, age and IMD 2019 and 2025 deciles; 3-year periods beside years |
| 241   | Diabetes: QOF prevalence                            | GP practice data; financial years, with 2007/08 and 2008/09 rows before its published start     |
| 30309 | MMR vaccination coverage, one dose (2 years old)    | A policy goal from its Fingertips target: below 90, 90 to 95, and 95 or more                    |
| 40501 | Under 75 mortality rate from cancer                 | Same shapes as 108, so the two pair for comparisons                                             |
| 92026 | Reception prevalence of obesity                     | Proportion over 5-year academic periods; an "Other" update frequency                            |
| 92031 | Inequality in healthy life expectancy at birth      | No England value; one period; compared by quintiles; a data source over 100 characters          |
| 92033 | Year 6 prevalence of obesity                        | Pairs with 92026                                                                                |
| 92443 | Smoking prevalence in adults (current smokers)      | Many dimension types: country of birth, tenure, religion, sexuality and more                    |
| 92708 | Resident population                                 | Count, with no comparison possible; sex and age bands; no NHS region data                       |
| 93279 | Older people in poverty (IDAOPI, aged 60 and over)  | No update frequency; a long slug                                                                |
| 93622 | Community mental health contacts                    | No polarity; deprivation quintiles within area                                                  |
| 93861 | Mortality attributable to particulate air pollution | No comparator; values without confidence intervals                                              |
| 93995 | Mortality rate for deaths involving diabetes        | Annual and 3-year trends from 2001                                                              |
| 94194 | Emergency admissions for gastroenteritis (0 to 4)   | Crude rate; age bands within 0 to 4                                                             |

The test suites name these indicators, so a change to the list is a change to the tests too.

- **Areas**: England and the current areas of the seed's indicators in five display groups: 9
  statistical regions, 317 local authorities, 6,168 GP practices, 42 integrated care boards and 7
  NHS regions. That is 6,544 areas and the 14,870 relationships between them.
- **Years**: 108, 40501, 92026, 92033, 92443, 93622 and 94194 keep their periods from 2015, and
  resident population (92708) from 2021. The others keep every year, including any before their
  published start date.
- **Rows**: 519,593 observations, 799,064 observation dimensions and 81,485 observation notes, about
  20 MB in all.
- **Reference lists**: the CI methods, comparator methods, data sources, numerator and denominator
  sources, dimension types and values, area types and note types are the baseline's complete lists.
  The importer stores the data sources and reads the others only to map onto core data, storing none
  of their rows.
- **Relationships**: `indicator-relationships.json` is the baseline's topics, subtopics and tags,
  cut to the 14 indicators.

Every indicator loads as one locked published version in the Fingertips team, written by the Pholio
migration user. An observation with no sex or age dimension is the Persons or all-ages value: the
aggregate is the absence of a dimension, not a dimension value of its own.

## How it loads

`db seed-dummy-data` refuses to run outside dev-class environments. It empties the dummy tables and
the `data_migration` ledger, applies the package as the baseline `seed`, then rebuilds the read
models. Seeding a seeded database again gives the same result, with one ledger row.

A live baseline applies only to a database that no data migration has touched, so
`db migrate-live-data` refuses a seeded database. Run `db reset` (then migrate and import core data
again) before applying a live package to a database that holds the seed.

## Recreating it

The seed is cut from an extracted baseline package with the migration tool's `create-seed` command.
The indicators and their first years are `SEED_INDICATORS` in
`tools/data-migration/src/seed-selection.ts`.

```sh
mkdir /secure/baseline && tar -xf /secure/baseline-2026-12-04.tar -C /secure/baseline
pnpm --filter @fphd/data-migration data-migration create-seed \
  --directory /secure/baseline \
  --out-dir /secure/seed
cp /secure/seed/* packages/db-operations/data/seed/
```

The baseline is private: never commit it or copy it anywhere else. Only the cut goes in the
repository. The cut keeps each row's text exactly as the baseline has it, so the same baseline gives
the same files. A newer baseline gives new rows and may change values the tests assert.

The committed seed comes from baseline `baseline-2026-12-04`, exported from `PHOLIO_LIVE_B_291026`.
The manifest keeps the baseline's source times and provenance, with the lists that name indicators
cut to the seed's.

## The seed compared with the live migration

The seed goes through every step the live data goes through: `export-pholio` and `prepare-baseline`
made the baseline it is cut from, and `applyDataMigration` loads both. These are the differences,
each with its reason.

Steps only the seed has:

- **The environment check.** `db seed-dummy-data` refuses to run outside dev-class environments,
  because it empties tables. `db migrate-live-data` runs anywhere, prd included.
- **The cut.** `create-seed` keeps 14 indicators, their observations for England and the current
  areas of five display groups in the years above, the areas those observations name, and the area
  relationships between kept areas. A full baseline is far too large for a repository and a test
  database.
- **Emptying before loading.** The seed empties the dummy tables and the ledger first, so it can be
  loaded again on a database it has already filled. So the seed applies in full every time, where
  the live command finds a package with the same id and digest already recorded and applies nothing.
  The live command never empties anything.
- **The ledger id and digest.** Every seed is applied as `seed`, and its digest is the SHA-256 of
  `manifest.json`, because there is no archive. A live package is recorded under its own migration
  id with the archive's digest.

Steps the seed skips:

- **The archive download and its digest check.** The seed is read from the repository, not
  downloaded, so there is no archive digest to check.
- **The file checks after extraction.** `db migrate-live-data` checks each extracted file's bytes
  and SHA-256 against the manifest before importing. `db seed-dummy-data` does not, because
  `../../src/seed-package.test.ts` makes the same check on the committed files in every CI run.

The seed generates no data. Every edge case the tests need is in the real rows of the 14 indicators.

## The `export` scripts

The Python scripts in `export/` made the previous seed from a Pholio clone and the public Fingertips
API. Nothing runs them for this seed.
