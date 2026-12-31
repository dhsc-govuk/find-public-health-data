# Live data migration

This tool builds the one-time Fingertips baseline and the ordered increments used while publishing
moves to this service. The operations image applies the packages with `db migrate-live-data`.

## Prerequisites

- Install the repository's Node and pnpm versions and run `pnpm install`.
- Use a `PHOLIO_CONNECTION_STRING` (SQL Server connection string) pointing at a restored Pholio
  backup that nothing else writes to. Set `--expected-database` to the restored database's name.
- Keep source exports, prepared snapshots and archives in private storage outside the repository.
  The archive command also requires `tar` on the host.

## Safety and provenance

- `export-pholio` reads the source through separate requests. Export from an immutable restored
  backup so every table belongs to the same cut of the data.
- Production `export-pholio` exports only the indicators approved for launch, read from
  `data/approved-indicators.json`: the ids whose final priority is "prioritise" in DHSC's indicator
  prioritisation workbook, committed with that provenance. Pass `--approved-indicators` with another
  JSON file (the same shape, or a bare array such as `[108, 241]`) to override it. Explicit
  exclusions can further narrow the list; a requested indicator missing from Pholio stops export.
  The source manifest records the selection, exported count and non-approved count.
- Six provisional names in `src/pholio/indicator-names.ts` distinguish the life-expectancy,
  chlamydia and fuel-poverty datasets without merging or excluding their source ids. Each mapping
  checks the original source name and is recorded in `indicator_name_mappings` in the source
  manifest. A changed source name stops export for review.
- Observation pre-flight counts each intentional exclusion: non-approved indicators, explicit
  exclusions, test indicator 94204, placeholder note 506, empty sentinel rows, years before 1900,
  period formats absent from the indicator's Grouping metadata, and resolved duplicate keys (see
  below). Unknown areas, notes, metadata and dimension values stop export with source-row
  diagnostics. Historical dates and future periods are not excluded by the current Grouping baseline
  or data point.
- Each exported `indicator_version` carries a nullable `published_from` date. It is the earliest
  convertible baseline across all of the indicator's Groupings, converted with the same source
  period and year-type logic as observation dates. It lives beside `time_periods` and `year_type`
  because a published version's metadata determines which of its batch's observations the public
  sees. Indicators without Groupings have a null date and show every retained observation. The
  export retains observations before the baseline. Public observation views and shared read-model
  builders filter on `from_date >= published_from`, covering tabs, downloads, API responses, period
  coverage, trends, year filters and topics. Bridge views follow the filtered observation view.
- The start date imposes no upper bound, gaps, period-format or cohort-specific visibility rules.
  For 90632, Academic year type and baseline 2021 produce `2021-09-01`, retaining 2021/22 onwards.
  For NHS Health Check indicators 91111, 91112 and 91116, cumulative financial year type and
  baseline 2022 Q1 produce `2022-04-01`. The 2022-baseline cumulative cohort stays visible,
  including quarters above four. Older cohorts and within-year rows starting before April 2022 stay
  stored and are hidden. Retained within-year 2022/23 and later rows also show, even when
  Fingertips' current Groupings select only the cumulative cohort. A single date cannot distinguish
  those series or hide future periods beyond the Groupings' latest data point.
- To update an environment, apply the schema migration, re-export Pholio, prepare and import a new
  package, then rebuild read models. Migration alone leaves existing versions' dates null and their
  rows visible. Incremental snapshots must use matching column headers, so regenerate the previous
  prepared snapshot with the new exporter before diffing it against the new snapshot.
- `scanned_observations` counts all source observations, including compound-age expansion. SQL
  Server counts the observations of unselected indicators, so only the selected indicators' rows
  stream into the export. `source_observations` counts the selected observations after the base
  filters (test id, unapproved ids, note 506, empty sentinel rows and years before 1900).
  `excluded_observations` totals the remaining explicit-indicator, publication-format and duplicate
  exclusions, each counted independently during pre-flight. Written observations plus those
  exclusions must equal `source_observations`; written observations plus every reason in
  `observation_exclusions` must equal `scanned_observations`. A mismatch fails export.
- Area codes retain their exact source spelling, including upper- and lower-case N prefixes. No
  prefix is stripped and no area identities are merged. `L_Areas.IsCurrent` supplies
  `area.is_current`; area and relationship validity dates stay null because Pholio does not supply
  them. Current-area queries use the explicit status rather than inferred dates. The core reference
  export takes area validity from the ONS Code History Database instead.
- Missing-value sentinels are nullified before confidence-limit validation. Present inverted limits
  stop export with the source uid and confidence level. Four verified vaccination upper-limit
  repairs require matching source identity, method and original measures. Applied repairs are
  retained as `observation_corrections` in package provenance and both development manifests.
  Numeric suppression follows the explicit source-note policy independently of the note's display
  category, so recategorising a note cannot expose a hidden count or denominator.
- Confidence intervals retain their raw source bounds, including Proportion bounds outside 0–100.
  The indicator version carries `fingertips_formatting`: the maximum nonmissing value across all
  source rows and `DecimalPlacesDisplayed`. The web display uses these to match Fingertips' cap and
  its formatter exceptions; CSV downloads retain the raw intervals.
- Preparation combines note types only when their tidied text and every other field match. It
  preserves every observation-note link, records the source-id aliases in `reference_name_aliases`,
  and updates the prepared file counts and hashes. Conflicting categories or other reference-name
  collisions stop preparation.
- Update frequency comes from `CIAReference.Frequency` and unambiguous frequency prose. Prose naming
  a number of years, such as "Every 3 years", becomes "Frequency of more than 1 year" with that
  number in `update_frequency_years`. Unrecognised prose becomes "Other", with the prose as plain
  text in `update_frequency_text`, whatever the structured value says. Without prose, the structured
  value gives the frequency, or it remains null. Both raw values are preserved in source provenance.
  Contradictory supported frequencies stop export with the indicator id. The lookup's Annual agrees
  with prose naming a number of years, because the lookup has no longer interval. Unrecognised
  structured lookup values stop export. Pholio holds no reason for "No fixed frequency" or "This
  indicator will no longer be updated", so `update_frequency_reason` is written empty.
- Creation and migration audit timestamps use the indicator's `DateEnteredInPHOLIO`, never the
  export time. `indicator.data_updated_at` uses the latest successful `UploadJob.DateCreated` whose
  batch is still referenced by that indicator's `CoreDataSet` rows (`Status = 1000`), matching
  Fingertips' `DataChange.LastUploadedAt`. Without a matching successful upload, the update date
  stays null. Both production and development exports use this rule. Re-exporting unchanged source
  data writes the same rows, so an increment carries only real changes. The export time appears only
  in the manifest.
- The expected live database name must match `DB_NAME()`.
- `export-pholio` logs how long each stage took as it finishes, such as
  `stage observations: 41m 12s`.
- Analytical settings use the owning profile's groupings. The verified 91871 and 93553
  reconciliations require an exact match against the recorded owner and source grouping settings.
  Their evidence and original settings are retained as `analytical_reconciliations` in package
  provenance and both development manifests. For other indicators, a missing owner, missing owner
  groupings or missing polarity stops export, and a missing comparator method stays null.
  Conflicting polarity or comparator methods stop export with the indicator and group ids. Polarity
  0 is lower-is-better. Neutral -1/99 polarities and their -1/15 comparator variants can be
  represented together without treating a directional disagreement as neutral.
- An indicator's target (`IndicatorMetadata.TargetID` to `L_Targets`) becomes its version's policy
  goal. The version file carries it in five goal columns, and the importer writes the goal row and
  replaces it on each import. The goal judges values as Fingertips does. With two limits, the bands
  are below the lower limit and at or above the upper limit. With one limit, a value at the limit
  meets it. The export leaves out a single-limit target that compares confidence intervals, because
  the goal has no "similar" result. It also leaves out a bespoke target, a polarity that isn't RAG,
  limits the goal can't hold, and a target ID that `L_Targets` doesn't hold. The source manifest's
  `policy_goals` counts the goals written and lists the targets left out, and the export logs both.
  A version file without the goal columns gives its versions no goal.
- UUIDs are deterministic from the source table and integer ID. The same source row keeps the same
  target ID across the baseline and every increment.
- The bridge tables `observation_dimension` and `observation_note` have no ID. A bridge row is keyed
  by its observation and its dimension type or note type: files are ordered by those columns, the
  increment compares rows by them, and its delete files name rows by them.
- The source manifest's `profile_metadata` preserves profile-specific names, including framework
  references, raw frequency prose and structured frequency labels. Preparation and increments retain
  that provenance independently of the generic display name. Development archives retain it as
  `profile_metadata` in both manifest files.
- Each package names its schema format, source snapshot time, predecessor, row counts and SHA-256
  digest for every file. The archive has a separate SHA-256 digest.
- An increment carries `ci_method`, `comparator_method` and `numerator_denominator_source` in full:
  the importer maps versions through them by name and stores none of their rows. When any reference
  list changes, the increment resends all remaining versions so their core methods and provider
  links are resolved again. Version files require both legacy source columns, and the
  `disclosure_control` and `disclosure_control_detail` Fingertips holds for the whole indicator. The
  importer gives a version with a numerator and a denominator both, a version with one of them that
  one side as its single data value, and the disclosure control to the numerator or the data value,
  with "no" as "not-applicable". Batches identify their owning version; versions point at their
  batch, and observation keys carry sorted dimension-value UUIDs. The receiver resolves the
  version/batch cycle inside its import transaction.
- The service lists neither of two Fingertips confidence interval methods. The export leaves a
  version on "Unknown" with no method, and writes "Byar's method (no small number correction)" as
  Byar's method, modified, with the detail "No small number correction".
- Fingertips never says whether a value type's standard calculation method was used. The export
  answers No for a version with a methodology, keeping its text as the indicator's own, and leaves
  the question unanswered for a version with no methodology or a value type with no standard method,
  such as Score (`src/standard-method.ts`).
- Deleting a version also deletes the topic, classification, source and data value rows the
  migration wrote for it. A version a publisher has added age ranges to is never deleted; the import
  stops and names the count.
- Each version's time periods answers come from its Fingertips year type and the shapes of period in
  the rows the observation export keeps, read through its own exclusion rules
  (`src/pholio/year-type.ts`). Yearly rows of one year are single years, of more than one year are
  periods of more than 1 year of that many years (the shortest, where there are several lengths),
  and quarterly and monthly rows are quarters and months, each of the year type Fingertips names.
  Rolling year types are single years rolling on by the quarter or the month. Periods of more than 1
  year roll on by the year where consecutive periods of the length kept start less than that length
  apart within one sex and age series. September-January and September-February are a specific date
  range from 1 September. Financial year end point is a year ending 31 March. The two cumulative
  quarter year types answer that values are cumulative; that answer is independent of
  `observation.period_type`.
- Financial cumulative-quarter data retains its cumulative date ranges. Repeated canonical
  observation keys stop the export with source-row diagnostics.
- Cumulative financial quarters retain a baseline-specific `observation.period_type`, such as
  `cumulative-quarter-2022-04-01`. This keeps a 12-month cumulative endpoint distinct from an annual
  observation on identical dates, and keeps longer endpoints in the same series. All exported
  observations remain stored with their source period identity. `observation.is_current_series`
  separates the baseline named by the published Fingertips Groupings from retained older and
  unpublished newer cycles; published and preview reads exclude those other cycles. Grouping-format
  exceptions retain only the matching indicator, sex, age and year range, plus annual observations
  whose year range is 1 or matches the grouping's year range. Display selection uses that series
  even if the source retains newer, unpublished baselines. Existing environments need a fresh Pholio
  export and import after migration 0108; the old date-only export has lost this identity.
- Financial and academic monthly periods count Month 1 from April, matching Fingertips.
  November-to-November annual periods run from 16 November to 15 November. Financial year-end
  snapshots retain their 31 March point date. Academic quarters and multi-year rolling periods
  require a verified date mapping if they pass the publication-format gate; the exporter refuses
  them rather than guessing dates.
- The importer resumes an interrupted package download from the bytes it already has.
- A baseline only applies when every canonical target table and the migration ledger are empty. An
  increment only applies after its named predecessor, with a later cutoff.
- The importer takes an advisory lock and applies canonical rows, reviewed relationships, read
  models and the ledger record in one transaction. Reapplying the same package is an idempotent
  no-op; reusing its ID for different bytes fails.
- Topic and classification assignments must be supplied as a separately reviewed file. The demo
  profile heuristic is never accepted implicitly.

## Refresh upload reference data

Restore the reviewed Pholio backup as a SQL Server database and point `PHOLIO_CONNECTION_STRING` at
it. Compute the SHA-256 of that backup. Download the ONS Code History Database (CSV collection) from
the Open Geography Portal and unzip it. From the repository root, run the export with the restore's
name, the backup digest, the Code History Database's `ChangeHistory.csv` and a new output directory.

```sh
pnpm --filter @fphd/data-migration data-migration export-core-reference-data \
  --expected-database pholio_live_b \
  --backup-sha256 "$PHOLIO_BACKUP_SHA256" \
  --code-history-csv /path/to/ChangeHistory.csv \
  --out-dir /path/to/core-reference-refresh
```

The command checks the database name. It uses the same lookup and geography exporters, name tidying
and UUID mapping as the baseline workflow. The output contains eight lookup JSON files, including
each age value's range and the public API's names for dimensions, and a `geography/` directory with
two gzipped CSVs and a manifest. The supplied digest records which backup was restored, and the
manifest records the row counts, sizes and SHA-256 digests of the CSVs.

Review the lookup changes and geography counts, then copy the eight JSON files and the three
geography files into the corresponding paths under `packages/db-operations/data/`. The new manifest
lists only the area files, so run the two refreshes below afterwards. The import skips the postcode
file while the manifest has no entry for it. Review any lookup rename against existing database
references and upload labels before deploying the refreshed catalog.

## Refresh peer groups and deprivation categories

`export-area-neighbours` and `export-area-categories` rebuild `area_neighbour.csv.gz` and
`area_category.csv.gz` in `packages/db-operations/data/geography/` from Pholio's
`L_AreaCodeNeighbourMapping` and `L_CategorisedAreas`, and update the geography manifest. Like
`export-core-reference-data`, they read a restored backup and name it in the manifest. See the
[db-operations README](../../packages/db-operations/README.md#upload-reference-data) for when to run
them.

## Refresh postcodes

Run from the repository root with the full, uncompressed ONS Postcode Directory CSV.

```sh
pnpm --filter @fphd/data-migration data-migration export-postcodes \
  --csv /path/to/ONSPD.csv --release "February 2026"
```

The exporter keeps live English postcodes, removes spaces and sorts by postcode. It writes
`postcode.csv.gz` and updates the manifest in `packages/db-operations/data/geography/`, recording
the release and source SHA-256. Live postcodes that ONS gives no areas are left out and counted. Use
`--data-dir` to target a staged data directory with its own `geography/manifest.json`.

Choose the release by its integrated care board codes, not its date, because the core import stops
on any code the catalogue lacks. February 2026 is the newest release that fits. The exporter maps
its codes for Surrey Heartlands and Sussex to the ones the catalogue holds. Releases from May 2026
use the boards' 2026 codes, so the catalogue needs those boards first.

The [ONS licence](https://www.ons.gov.uk/methodology/geography/licences) requires the credits shown
under the postcode results. When the release year changes, update `POSTCODE_DATA_YEAR` in
`packages/public-web-features/src/geography/find-page.tsx`.

## Confidence interval display

The export retains raw CI bounds at both confidence levels, including values above 100 and
floating-point noise. CSV downloads also retain those values. The web layer caps displayed
Proportion limits; it does not change stored observations or statistical comparisons.

Fingertips selects its formatter by value type, with no unit check:
[NumericFormatterFactory.cs, lines 56–67](https://github.com/ukhsa-collaboration/fingertips-open/blob/678089724a516138232d273c4c7f511ed3c5a338/PholioVisualisationWS/Formatting/NumericFormatterFactory.cs#L56-L67).
Its default Proportion formatter displays any limit at least 99.95 as 100, at 95% and 99.8%, with no
lower floor and no unitless cap at 1:
[ProportionFormatter.cs, lines 21–28](https://github.com/ukhsa-collaboration/fingertips-open/blob/678089724a516138232d273c4c7f511ed3c5a338/PholioVisualisationWS/Formatting/ProportionFormatter.cs#L21-L28)
and
[lines 70–77](https://github.com/ukhsa-collaboration/fingertips-open/blob/678089724a516138232d273c4c7f511ed3c5a338/PholioVisualisationWS/Formatting/ProportionFormatter.cs#L70-L77).
[Fixed-decimal overrides](https://github.com/ukhsa-collaboration/fingertips-open/blob/678089724a516138232d273c4c7f511ed3c5a338/PholioVisualisationWS/Formatting/NumericFormatterFactory.cs#L56-L60)
and a
[source-wide maximum below 10](https://github.com/ukhsa-collaboration/fingertips-open/blob/678089724a516138232d273c4c7f511ed3c5a338/PholioVisualisationWS/Formatting/ProportionFormatter.cs#L80-L110)
bypass that cap. The export retains these settings in `indicator_version.fingertips_formatting`, so
choosing a different area or period does not change the rule. The maximum includes all source rows
except nulls and the `-1` sentinel:
[GroupDataReader.cs, lines 765–783](https://github.com/ukhsa-collaboration/fingertips-open/blob/678089724a516138232d273c4c7f511ed3c5a338/PholioVisualisationWS/DataAccess/GroupDataReader.cs#L765-L783).
CSV export reads the raw CI fields:
[CoreDataSetExportFormatter.cs, lines 17–38](https://github.com/ukhsa-collaboration/fingertips-open/blob/678089724a516138232d273c4c7f511ed3c5a338/PholioVisualisationWS/Export/CoreDataSetExportFormatter.cs#L17-L38).
Re-export existing packages to populate this metadata; old packages and native indicators without it
use the default formatter's no-limits branch.

## Relationship file

The prepare step requires JSON accepted by the existing indicator relationship schema, plus the
package's indicator list:

```json
{
  "indicators": [108, 241],
  "indicatorTopics": [],
  "indicatorDataUpdatedAt": {},
  "classifications": [],
  "indicatorClassifications": []
}
```

`indicators` must exactly match the indicators in the package. Each needs a topic assignment or an
explicit entry in `areaContextIndicators`; an area-context indicator cannot also carry topics or
classifications. `indicatorSubtopics` contains `{ fingertipsId, topicId, subtopicId }` rows.
Packages use format version 15 and `canonical-v15`, with `indicator_grouping` tuples from Pholio for
published age choices. Existing packages must be re-exported to supply these tuples. The format also
includes explicit area status and nullable area validity dates. Every area file requires
`is_current`; missing status is rejected rather than filled from the database default. Every
`indicator_version` file requires `is_locked` in the same way, and a version whose `is_locked` is
false is refused, so a published version never arrives unlocked. Migrate the receiver's schema and
regenerate older packages before importing; the receiver refuses an older format rather than
applying different area or measure semantics. Preparation checks coverage before writing prepared
output; the importer verifies all applied topic, subtopic and classification links before
committing.

Generate draft relationships from the committed V2 workbook snapshot. The command maps the
workbook's topic, subtopic and tag names onto the core data's lists through the name maps in
`src/taxonomy.ts`, and stops on a name they don't cover or a topic-level placement under a topic
that has subtopics. A placement under a topic or subtopic that tagging framework v3 removed without
a single successor is replaced from `taxonomy-v3-placements.json`, which must cover each one and may
place an indicator at the level of a topic that has subtopics. A Cancer → All cancers placement goes
to Cancer with no subtopic and needs no entry there. Frameworks other than the Public Health
Outcomes Framework are dropped:

```sh
pnpm --filter @fphd/data-migration data-migration generate-taxonomy-relationships \
  --source ../../packages/db-operations/data/taxonomy-v2.json \
  --replacements ../../packages/db-operations/data/taxonomy-v3-placements.json \
  --topics ../../packages/db-operations/data/topics.json \
  --subtopics ../../packages/db-operations/data/subtopics.json \
  --classifications ../../packages/db-operations/data/classifications.json \
  --output /secure/draft-taxonomy-relationships.json
```

`--indicators /secure/indicator-ids.json` limits the output to an exact selection and refuses ids
outside the workbook's in-scope list, except the reviewed provisional Cancer → All cancers placement
for explicitly selected indicator 276, which goes to Cancer with no subtopic like the rest. That
exception checks the excluded source entry and carries a TODO for review before launch. It does not
change publication eligibility or supply approval metadata. Resolve differences with the launch list
during review. The workbook marks 15 indicators as area context and excludes other indicators;
neither status is replaced with a guessed assignment. The snapshot remains a proposal for iteration
and user testing, and its generated relationships require review before production use.

## Export pre-flight checks

Before streaming observations, `export-pholio` runs a slug check that cannot be retried cheaply
after a 29-million-row export:

- **Slug collisions**: no two exported indicator names may slugify to the same slug, since a slug
  belongs to exactly one indicator. The check names every colliding pair (source id and name) for an
  explicit naming decision before exporting again.

## Duplicate observation keys

Before comparing keys, pre-flight checks the period formats represented by each indicator's Grouping
rows: YearRange and annual, quarterly or monthly periodicity. A YearRange or format not represented
there is counted separately in the source manifest. The same check runs when writing observations.
Area type is not a publication gate: a grouping for England can support published trust data. Sex
and age do not filter inequality breakdowns, and the current baseline and data point do not restrict
historical coverage. Missing Grouping metadata does not cause observations to be discarded.

Pholio keys rows on SexID, AgeID and YearRange, and codes "not applicable" as -1 in each. FPHD maps
a -1 sex or age, like persons and all ages, to no dimension row, and a -1 year range to a one-year
period, so a not-applicable row and the coded row it duplicates share one observation key.
Pre-flight resolves a repeated key only when the choice is safe, and counts each dropped observation
in the manifest:

- `duplicate_placeholder`: only one row carries measures, and every candidate has the same
  geographic note; the populated row stays.
- `duplicate_not_in_grouping`: only one candidate matches the indicator's grouped sex and age for
  that period format; that series stays, including a suppressed observation.
- `duplicate_identical`: every row carries the same measures and note; the coded row stays.
- `duplicate_superseded`: the measures differ and the indicator is listed in
  `--superseded-sentinel-rows`, a JSON array of indicator ids whose not-applicable rows are a stale
  upload; the coded row stays. The manifest records the list.

Any other repeated key stops the export with the source uids, for review with the data owner.
Sentinel measures alone do not make a row safe to discard: they can carry the published suppression
instead of an ungrouped value. When a compound sex-and-age source row becomes two observations,
resolving a duplicate drops only the overlapping observation and retains its other half.

## Excluding indicators

Pass `--excluded-indicators` as a JSON array to omit specific approved indicators and their
observations, upload batches and bridge data from the export. The source manifest records
`excluded_indicators` and `excluded_observations` so the result is auditable.

```sh
# Apply an explicit decision to leave out an approved indicator:
pnpm --filter @fphd/data-migration data-migration export-pholio \
  --expected-database pholio_live_b \
  --out-dir /secure/fphd-snapshot-001 \
  --excluded-indicators '[108]'
```

The ids to exclude in production are a human decision documented alongside the reviewed
relationships file; the approved list itself is the committed `data/approved-indicators.json`.

## Grouping baseline diagnostics and profile state

Unsupported baseline periods do not stop indicator export. `source-manifest.json` records
`grouping_baseline_exclusions` with the indicator ID, grouping baseline fields, `GroupingID`, source
year type and conversion error. The earliest convertible baseline is used; if none converts,
`published_from` is null. A null source `YearTypeID` uses Calendar, as observation conversion does.
The publisher can edit or clear the date in the Period type task; clearing it shows all retained
periods after publication.

Baseline selection still reads every row of `dbo.Grouping`. The Fingertips source inspected at
[`67808972`](https://github.com/ukhsa-collaboration/fingertips-open/tree/678089724a516138232d273c4c7f511ed3c5a338)
does not establish a universal live-grouping predicate for this calculation:

- [`PholioObjects.hbm.xml:77–95`](https://github.com/ukhsa-collaboration/fingertips-open/blob/678089724a516138232d273c4c7f511ed3c5a338/PholioVisualisationWS/PholioObjects/PholioObjects.hbm.xml#L77-L95)
  maps `IsProfileLive` to `UI_Profiles.is_profile_live`, but the grouping and group metadata
  mappings at lines 482–534 have no published, disclosure-controlled or deleted marker.
- [`ProfileReader.cs:67–110`](https://github.com/ukhsa-collaboration/fingertips-open/blob/678089724a516138232d273c4c7f511ed3c5a338/PholioVisualisationWS/DataAccess/ProfileReader.cs#L67-L110)
  applies `exclude_indicators_from_search` when selecting search groups; `GetAllProfiles` at lines
  113–119 has no live filter. The indicator-profile SQL in
  [`PholioObjects.hbm.xml:879–901`](https://github.com/ukhsa-collaboration/fingertips-open/blob/678089724a516138232d273c4c7f511ed3c5a338/PholioVisualisationWS/PholioObjects/PholioObjects.hbm.xml#L879-L901)
  likewise joins profiles without filtering live state.
- [`ProfilesController.cs:28–40`](https://github.com/ukhsa-collaboration/fingertips-open/blob/678089724a516138232d273c4c7f511ed3c5a338/PholioVisualisationWS/ServicesWeb/Controllers/ProfilesController.cs#L28-L40)
  lists profiles except the Search profile.
  [`GroupDataReader.cs:263–267`](https://github.com/ukhsa-collaboration/fingertips-open/blob/678089724a516138232d273c4c7f511ed3c5a338/PholioVisualisationWS/DataAccess/GroupDataReader.cs#L263-L267)
  reads an indicator's groupings without a state filter.
- [`DataFileGenerator.cs:84–96`](https://github.com/ukhsa-collaboration/fingertips-open/blob/678089724a516138232d273c4c7f511ed3c5a338/PholioVisualisationWS/FingertipsDataExtractionTool/DataFileGenerator.cs#L84-L96)
  uses `(ShouldBuildExcel || IsProfileLive) && IsNational` for generating profile downloads. That
  permits non-live profiles with `ShouldBuildExcel`; it does not filter API grouping baselines.
- [`AccessControlHelper.cs:25–34`](https://github.com/ukhsa-collaboration/fingertips-open/blob/678089724a516138232d273c4c7f511ed3c5a338/IndicatorsUI/MainUI/Helpers/AccessControlHelper.cs#L25-L34)
  controls profile access through an environment setting and the user's access-control group, rather
  than a live or deleted flag.

These paths distinguish search visibility, profile access and stored live state; they do not show
that any one of those controls determines which baselines an indicator publishes. No additional
state filter is inferred. The export SQL is in `src/pholio/groupings.ts`; analytical owner-profile
selection in `src/pholio/indicators.ts` is independent of baseline selection.

## Build the baseline

Keep source credentials in the environment rather than a command argument.

```sh
export PHOLIO_CONNECTION_STRING='Server=…;Database=pholio_live_b;…'
pnpm --filter @fphd/data-migration data-migration export-pholio \
  --expected-database pholio_live_b \
  --out-dir /secure/fphd-snapshot-001

pnpm --filter @fphd/data-migration data-migration prepare-baseline \
  --directory /secure/fphd-snapshot-001 \
  --migration-id baseline-2026-09-22 \
  --relationships /secure/approved-indicator-relationships.json \
  --out-dir /secure/fphd-prepared-001

pnpm --filter @fphd/data-migration data-migration archive \
  --directory /secure/fphd-prepared-001 \
  --output /secure/baseline-2026-09-22.tar
```

Upload the archive to private migration storage. Pass a short-lived HTTPS URL and the digest from
the generated `.sha256` file to the operations job as `DATA_MIGRATION_URL` and
`DATA_MIGRATION_SHA256`.

Preparation never changes the source export. It tidies names, refuses ambiguous reference name
collisions and rekeys a staged copy, then renames the complete package into the new output
directory. Existing output is refused; a failed attempt removes its partial output, so the same
source can be retried or prepared under a different migration ID.

## Build transition increments

Export and prepare a new full snapshot with a new migration ID. Diff it against the full snapshot
used for the preceding package:

```sh
pnpm --filter @fphd/data-migration data-migration create-incremental \
  --previous /secure/fphd-prepared-001 \
  --current /secure/fphd-prepared-002 \
  --out-dir /secure/fphd-increment-002 \
  --migration-id increment-2026-09-23
```

The output must be a new directory. Increment preparation rejects existing paths, including symlink
aliases of either input, and stages the complete package before publishing it. Failures remove the
staged output and leave both full snapshots intact.

Archive and apply that output in the same way as the baseline. Retain each prepared full snapshot
until the next increment has been built. Comparing complete ordered snapshots captures inserts,
corrections and deletions without relying on source update timestamps.

The two snapshots can come from databases with different names, as each restored backup has.

The importer leaves alone any indicator a publisher has worked on and applies the rest. It records
the indicators that missed a change in `data_migration_held_indicator` and lists them as
`heldIndicators` in its result. A change to an indicator's topics, tags or update date alone counts.
They stay held in later increments, because an increment only holds what changed since the one
before.

Tagging or untagging an indicator from a topic's page does not hold it. Its topics and subtopics
then stay as the admin left them in every later package, and the rest of it follows Fingertips. The
importer finds these indicators through the audit log, so clearing that log would let the next
package replace their topics.

A held indicator catches up from the prepared full snapshot the last increment was built from.
Archive that snapshot as it is and apply it like any package: it has the increment's migration ID,
which tells the importer to rebuild only the held indicators no publisher is working on any more,
and nothing else. The increment names the snapshot it was built from by its manifest's SHA-256, and
the importer refuses any other, such as one prepared again for the same release. The result lists
them as `caughtUp`. An increment's `readyToCatchUp` says which held indicators were ready when it
was applied. One whose publisher has published their own version stays held. Each snapshot that
catches an indicator up is recorded in `data_migration_catch_up`, which also makes the public API's
clients fetch the data again.

## Apply and verify

Run schema migrations and core topic import before the first live data package:

```sh
pnpm db:migrate
pnpm db:import-core-data
DATA_MIGRATION_URL='https://…' DATA_MIGRATION_SHA256='…' pnpm db:migrate-live-data
```

The command logs the migration ID, package kind and per-table upsert and delete counts. Verify the
`data_migration` ledger, canonical counts, four read-model counts, search and a representative
indicator before directing traffic to the database.

## Test and structure

Run `pnpm vitest run --project @fphd/data-migration` and
`pnpm --filter @fphd/data-migration typecheck` from the repository root.

- `export-pholio.ts` reads Pholio (SQL Server) and writes the source export that `prepare-baseline`
  takes as input.
- `prepare-baseline.ts` verifies, normalises and deterministically rekeys that cut.
- `diff.ts` creates an ordered incremental package from two prepared full snapshots.
- `archive.ts` verifies package files before creating the private transport archive.
- `create-seed.ts` cuts the development seed from a prepared baseline (see below), with the
  indicators and years in `seed-selection.ts`.
- `area-neighbours.ts` and `area-categories.ts` build the geography peer groups and deprivation
  categories from Pholio.
- `taxonomy.ts` translates explicit workbook placements and tags without profile or name heuristics.

## Create the development seed

The committed seed in `packages/db-operations/data/seed/` is a baseline package cut from a prepared
baseline. `create-seed` keeps the indicators and first years listed in `seed-selection.ts`, their
observations for England and the current areas of five display groups, the areas those observations
name, and the rows that belong to them. It keeps each row's text exactly as the baseline has it, so
the seed holds the same rows the live migration loads.

```sh
mkdir /secure/baseline && tar -xf /secure/baseline-2026-12-04.tar -C /secure/baseline
pnpm --filter @fphd/data-migration data-migration create-seed \
  --directory /secure/baseline \
  --out-dir /secure/seed
```

The command checks the baseline's files against its manifest, refuses an existing `--out-dir`, and
stops if the baseline lacks one of the seed's indicators or the cut keeps no observations of one.
The output is a baseline package with the migration ID `seed` and its own manifest, which
`db seed-dummy-data` applies with the same importer as `db migrate-live-data`. Copy it into
`packages/db-operations/data/seed/`; never commit the baseline itself. The seed's README lists what
the seed holds and compares it with the live migration.

A database that holds the seed has a `data_migration` ledger row, so `db migrate-live-data` refuses
a live baseline there. Run `db reset` first.
