import { countIsNumerator as countIsNumeratorOf } from '@fphd/utils/value-type-and-unit';

import { translatePolarity } from '../fingertips-lookups.ts';
import { notesAndCaveats } from '../notes-and-caveats.ts';
import { plainTextFromHtml } from '../plain-text.ts';
import { standardMethodUsed } from '../standard-method.ts';
import { indicatorAnalyticalSettings, type SourceGroupingSetting } from './analytical-settings.ts';
import { ciMethodAnswers, type PholioCiMethod } from './ci-method.ts';
import type { PholioExportOptions } from './context.ts';
import { sourceUpdateFrequency } from './frequency.ts';
import { type GroupingBaselineExclusion, loadObservationGroupings } from './groupings.ts';
import { uploadBatchId } from './ids.ts';
import { INDICATOR_NAME_MAPPINGS, reviewedIndicatorName } from './indicator-names.ts';
import {
  type ObservationExclusionRow,
  exclusionReason as observationExclusionReason,
} from './observations.ts';
import type { PholioRow } from './source.ts';
import { queryPholio, streamPholio } from './source.ts';
import { TableWriter } from './table-writer.ts';
import { type PholioTarget, type TargetExclusion, targetColumns } from './targets.ts';
import {
  countsAndValuesColumns,
  unknownValueTypes,
  unreadableUnits,
  valueTypeId,
} from './value-type-and-unit.ts';
import { NO_TIME_PERIODS, PeriodShapes, timePeriodColumns, YEAR_TYPES } from './year-type.ts';

interface CiLevelRow extends PholioRow {
  IndicatorID: number;
  ci_confidence_level: string | null;
  FormattingMaximum: number | null;
}

interface IndicatorMetaRow extends PholioRow {
  IndicatorID: number;
  Name: string | null;
  ValueTypeName: string | null;
  UnitName: string | null;
  YearTypeName: string | null;
  YearTypeID: number | null;
  CIMethodID: number | null;
  DecimalPlacesDisplayed: number | null;
  EnteredAt: Date;
  OwnerProfileId: number | null;
}

interface TextValuesRow extends PholioRow {
  IndicatorID: number;
  Definition: string | null;
  Rationale: string | null;
  Methodology: string | null;
  NumeratorDefinition: string | null;
  DenominatorDefinition: string | null;
  DataSourceID: number | null;
  NumeratorSourceID: number | null;
  DenominatorSourceID: number | null;
  DisclosureControl: string | null;
  Caveats: string | null;
  Notes: string | null;
  Frequency: string | null;
}

/** Exports indicator, indicator_version and upload_batch from Pholio. */
export async function exportIndicators(context: PholioExportOptions) {
  const { pool, outDir, excludedIndicators } = context;
  const indicatorIds = new Set<number>();
  const indicatorNames = new Map<number, string>();
  const indicatorEnteredAt = new Map<number, string>();
  const countIsNumerator = new Set<number>();

  const selected = new Set(
    context.indicatorSelection.kind === 'approved' ? context.indicatorSelection.indicators : [],
  );
  const excluded = new Set(excludedIndicators);
  // Always exclude the one test indicator the alpha migration hard-coded.
  excluded.add(94204);
  // Each query of CoreDataSet reads only the rows of the selected indicators, because the table
  // holds tens of millions of rows.
  const selectedIds = [...selected].map((id) => Number(id)).join(',') || 'NULL';

  const analyticalRows = await queryPholio<SourceGroupingSetting>(
    pool,
    `
    SELECT g.IndicatorID,g.GroupID,gm.ProfileId,g.PolarityID,g.ComparatorMethodID
    FROM dbo.[Grouping] g LEFT JOIN dbo.GroupingMetadata gm ON gm.GroupID=g.GroupID
  `,
  );
  const polarityNames = await queryPholio<{ id: number; name: string }>(
    pool,
    'SELECT PolarityID AS id, Polarity AS name FROM dbo.L_Polarity',
  );
  const polarityNameById = new Map<number, string>();
  for (const row of polarityNames) polarityNameById.set(row.id, row.name);

  const frequencyRows = await queryPholio<{
    IndicatorID: number;
    FrequencyID: number | null;
    Name: string | null;
  }>(
    pool,
    `
    SELECT r.IndicatorID,r.Frequency AS FrequencyID,f.Name
    FROM dbo.CIAReference r LEFT JOIN dbo.CIA_L_Frequency f ON f.FrequencyID=r.Frequency
  `,
  );
  const frequencyById = new Map(frequencyRows.map((row) => [row.IndicatorID, row]));

  // Fingertips selects its formatter from all source values, including undisplayed rows.
  // GroupDataReader.cs:765–783 and NumericFormatterFactory.cs:38–41 in fingertips-open.
  const ciLevelRows = await queryPholio<CiLevelRow>(
    pool,
    `SELECT IndicatorID, MAX(NULLIF(Value, -1)) AS FormattingMaximum,
       CASE
         WHEN MAX(CASE WHEN LowerCI95 != -1 OR UpperCI95 != -1 THEN 1 ELSE 0 END) = 1
          AND MAX(CASE WHEN LowerCI99_8 != -1 OR UpperCI99_8 != -1 THEN 1 ELSE 0 END) = 1 THEN 'both'
         WHEN MAX(CASE WHEN LowerCI99_8 != -1 OR UpperCI99_8 != -1 THEN 1 ELSE 0 END) = 1 THEN '99.8'
         WHEN MAX(CASE WHEN LowerCI95 != -1 OR UpperCI95 != -1 THEN 1 ELSE 0 END) = 1 THEN '95'
         ELSE NULL
       END AS ci_confidence_level
     FROM dbo.CoreDataSet
     WHERE IndicatorID IN (${selectedIds})
     GROUP BY IndicatorID`,
  );
  const formattingMaximumById = new Map(
    ciLevelRows.map((row) => [row.IndicatorID, row.FormattingMaximum]),
  );
  const ciLevelById = new Map<number, string>();
  for (const row of ciLevelRows) {
    if (row.ci_confidence_level) ciLevelById.set(row.IndicatorID, row.ci_confidence_level);
  }

  const ciMethods = await queryPholio<PholioCiMethod>(
    pool,
    'SELECT CIMethodID AS id, Name AS name FROM dbo.L_CIMethods',
  );

  // Load indicator metadata base columns.
  const metaRows = await queryPholio<IndicatorMetaRow>(
    pool,
    `SELECT
       im.IndicatorID,
       im.OwnerProfileId,
       imtv.[1_Name] AS Name,
       ISNULL(vt.ValueType, CONCAT('Unknown value type ', im.ValueTypeID)) AS ValueTypeName,
       ISNULL(u.Unit, CONCAT('Unknown unit ', im.UnitID)) AS UnitName,
       yt.YearType AS YearTypeName,
       im.YearTypeID,
       im.CIMethodID,
       im.DecimalPlacesDisplayed,
       im.DateEnteredInPHOLIO AS EnteredAt
     FROM dbo.IndicatorMetadata im
     LEFT JOIN dbo.IndicatorMetadataTextValues imtv
       ON im.IndicatorID = imtv.IndicatorID AND imtv.ProfileId IS NULL
     LEFT JOIN dbo.L_ValueTypes vt ON vt.ValueTypeID = im.ValueTypeID
     LEFT JOIN dbo.L_Units u ON u.UnitID = im.UnitID
     LEFT JOIN dbo.L_YearTypes yt ON yt.YearTypeID = im.YearTypeID
     WHERE im.IndicatorID != 94204`,
  );

  const targetRows = await queryPholio<PholioTarget>(
    pool,
    `SELECT im.IndicatorID, im.TargetID, t.TargetID AS FoundTargetID, t.LowerLimit, t.UpperLimit,
       t.BespokeTargetKey, t.PolarityId, t.use_cis_for_limit_comparison AS UseCIsForLimitComparison
     FROM dbo.IndicatorMetadata im
     LEFT JOIN dbo.L_Targets t ON t.TargetID = im.TargetID
     WHERE im.TargetID IS NOT NULL`,
  );
  const targetById = new Map(targetRows.map((row) => [row.IndicatorID, row]));
  const targetExclusions: TargetExclusion[] = [];
  let exportedGoals = 0;

  const groupings = await loadObservationGroupings(pool);
  const groupingBaselineExclusions: GroupingBaselineExclusion[] = [];

  const selectedRows = metaRows.filter(
    (row) => !excluded.has(row.IndicatorID) && selected.has(row.IndicatorID),
  );
  for (const row of selectedRows)
    indicatorNames.set(
      row.IndicatorID,
      reviewedIndicatorName(row.IndicatorID, row.Name ?? `Indicator ${row.IndicatorID}`),
    );
  const unmappableValueTypes = unknownValueTypes(
    selectedRows.map((row) => row.ValueTypeName ?? 'Count'),
  );
  if (unmappableValueTypes.length)
    throw new Error(`Cannot translate value types: ${unmappableValueTypes.join(', ')}`);
  const unmappableUnits = unreadableUnits(selectedRows.map((row) => row.UnitName ?? 'No unit'));
  if (unmappableUnits.length)
    throw new Error(`Cannot translate units: ${unmappableUnits.join(', ')}`);
  const unmappableYearTypes = selectedRows
    .map((row) => row.YearTypeName)
    .filter((name) => name !== null && !(name in YEAR_TYPES));
  if (unmappableYearTypes.length)
    throw new Error(`Cannot translate year types: ${unmappableYearTypes.join(', ')}`);

  // The shapes of period each indicator's data has, in each of its sex and age series, among the
  // rows the observation export keeps. The measures are read only as far as its rules read them:
  // whether each is -1, the placeholder an empty row holds. A duplicate it resolves keeps one row
  // with the same period, so duplicates change no shape. CoreDataSet holds tens of millions of
  // rows, so the distinct shapes stream in and only what judging the time periods needs is kept.
  const shapesById = new Map<number, PeriodShapes>();
  await streamPholio<ObservationExclusionRow>(
    pool,
    `SELECT DISTINCT c.IndicatorID, c.SexID, c.AgeID, c.Year, c.YearRange, c.Quarter, c.Month,
       im.YearTypeID, c.ValueNoteId,
       CASE WHEN c.Value = -1 THEN -1 END AS Value,
       CASE WHEN c.Count = -1 THEN -1 END AS Count,
       CASE WHEN c.Denominator = -1 THEN -1 END AS Denominator
     FROM dbo.CoreDataSet c
     LEFT JOIN dbo.IndicatorMetadata im ON c.IndicatorID = im.IndicatorID
     WHERE c.IndicatorID IN (${selectedIds})`,
    (row) => {
      const reason = observationExclusionReason(
        row,
        excluded,
        context.indicatorSelection,
        selected,
        groupings,
      );
      if (reason !== undefined) return;
      const shapes = shapesById.get(row.IndicatorID) ?? new PeriodShapes();
      shapes.add({
        series: `${row.SexID}|${row.AgeID}`,
        year: row.Year,
        yearRange: row.YearRange,
        quarter: row.Quarter > 0,
        month: row.Month > 0,
      });
      shapesById.set(row.IndicatorID, shapes);
    },
  );

  const uploadRows = await queryPholio<{ IndicatorID: number; LastUploadedAt: Date }>(
    pool,
    `SELECT d.IndicatorID, MAX(u.DateCreated) AS LastUploadedAt
     FROM (
       SELECT DISTINCT IndicatorID, UploadBatchId
       FROM dbo.CoreDataSet
       WHERE UploadBatchId IS NOT NULL AND IndicatorID IN (${selectedIds})
     ) d
     INNER JOIN dbo.UploadJob u ON u.Guid = CONVERT(varchar(36), d.UploadBatchId)
     WHERE u.Status = 1000
     GROUP BY d.IndicatorID`,
  );
  const dataUpdatedAtById = new Map(
    uploadRows.map((row) => [row.IndicatorID, row.LastUploadedAt.toISOString()]),
  );

  // Load prose text values for indicator_metadata (ProfileId IS NULL rows).
  const textRows = await queryPholio<TextValuesRow>(
    pool,
    `SELECT
       imtv.IndicatorID,
       CAST(imtv.[3_Definition] AS nvarchar(max)) AS Definition,
       CAST(imtv.[4_Rationale] AS nvarchar(max)) AS Rationale,
       CAST(imtv.[9_IndMethod] AS nvarchar(max)) AS Methodology,
       CAST(imtv.[13_CountDefinition] AS nvarchar(max)) AS NumeratorDefinition,
       CAST(imtv.[15_DenomDefinition] AS nvarchar(max)) AS DenominatorDefinition,
       imtv.[41_DataSourceID] AS DataSourceID,
       imtv.[42_CountSourceID] AS NumeratorSourceID,
       imtv.[43_DenomSourceID] AS DenominatorSourceID,
       CAST(imtv.[16_DiscControl] AS nvarchar(max)) AS DisclosureControl,
       CAST(imtv.[17_Caveats] AS nvarchar(max)) AS Caveats,
       CAST(imtv.[22_Notes] AS nvarchar(max)) AS Notes,
       CAST(imtv.[23_Frequency] AS nvarchar(max)) AS Frequency
     FROM dbo.IndicatorMetadataTextValues imtv
     WHERE imtv.ProfileId IS NULL`,
  );
  const textById = new Map<number, TextValuesRow>();
  for (const row of textRows) textById.set(row.IndicatorID, row);

  const profileMetadata = await queryPholio<{
    IndicatorID: number;
    ProfileId: number | null;
    Name: string | null;
    Frequency: string | null;
    StructuredFrequency: string | null;
  }>(
    pool,
    `SELECT t.IndicatorID,t.ProfileId,CAST(t.[1_Name] AS nvarchar(max)) AS Name,
    CAST(t.[23_Frequency] AS nvarchar(max)) AS Frequency,f.Name AS StructuredFrequency
    FROM dbo.IndicatorMetadataTextValues t
    LEFT JOIN dbo.CIAReference r ON r.IndicatorID=t.IndicatorID
    LEFT JOIN dbo.CIA_L_Frequency f ON f.FrequencyID=r.Frequency
    ORDER BY t.IndicatorID,t.ProfileId`,
  );

  const sourceIds = new Set(metaRows.map((row) => row.IndicatorID));
  if (context.indicatorSelection.kind === 'approved') {
    const missing = [...selected].filter((id) => !sourceIds.has(id) || id === 94204);
    if (missing.length)
      throw new Error(
        `Approved indicators missing from Pholio or reserved for tests: ${missing.join(', ')}`,
      );
  }
  const excludedNonApprovedIndicators =
    context.indicatorSelection.kind === 'approved'
      ? metaRows.filter((row) => row.IndicatorID !== 94204 && !selected.has(row.IndicatorID)).length
      : 0;
  const updateFrequencyByIndicator = new Map(
    selectedRows.map((row) => {
      const id = row.IndicatorID;
      const frequency = frequencyById.get(id);
      if (frequency?.FrequencyID != null && frequency.Name === null)
        throw new Error(`Indicator ${id}: unknown frequency ${frequency.FrequencyID}`);
      try {
        return [
          id,
          sourceUpdateFrequency(
            frequency?.FrequencyID == null ? null : frequency.Name,
            textById.get(id)?.Frequency ?? null,
          ),
        ] as const;
      } catch (cause) {
        throw new Error(
          `Indicator ${id}: ${cause instanceof Error ? cause.message : String(cause)}`,
          { cause },
        );
      }
    }),
  );
  const analyticalById = new Map(
    selectedRows.map((row) => {
      const id = row.IndicatorID;
      const { polarityId, comparatorMethodId, reconciliation } = indicatorAnalyticalSettings(
        id,
        row.OwnerProfileId,
        analyticalRows,
      );
      const polarityName = polarityNameById.get(polarityId);
      if (polarityName === undefined)
        throw new Error(`Indicator ${id}: no polarity name for polarity_id ${polarityId}`);
      const polarity = translatePolarity(polarityName);
      return [id, { polarity, comparatorMethodId, reconciliation }] as const;
    }),
  );
  await using indicatorWriter = new TableWriter(outDir, 'indicator');
  await using versionWriter = new TableWriter(outDir, 'indicator_version');
  await using batchWriter = new TableWriter(outDir, 'upload_batch');

  // Sort by IndicatorID ascending so TableWriter id-order check passes.
  metaRows.sort((a, b) => a.IndicatorID - b.IndicatorID);

  for (const row of metaRows) {
    const id = row.IndicatorID;
    if (excluded.has(id)) continue;
    if (context.indicatorSelection.kind === 'approved' && !selected.has(id)) continue;

    const name = indicatorNames.get(id);
    if (name === undefined) throw new Error(`Indicator ${id}: missing reviewed name`);
    const analytical = analyticalById.get(id);
    if (analytical === undefined)
      throw new Error(`Indicator ${id}: missing validated analytical settings`);
    const { polarity, comparatorMethodId } = analytical;
    const updateFrequency = updateFrequencyByIndicator.get(id);
    if (updateFrequency === undefined)
      throw new Error(`Indicator ${id}: missing validated frequency`);

    const vtName = row.ValueTypeName ?? 'Count';
    const resolvedValueTypeId = valueTypeId(vtName);
    const countsAndValues = countsAndValuesColumns(vtName, row.UnitName ?? 'No unit', id);
    if (countsAndValues === undefined) throw new Error(`Indicator ${id}: unit not translated`);
    const timePeriods = row.YearTypeName
      ? timePeriodColumns(row.YearTypeName, shapesById.get(id))
      : NO_TIME_PERIODS;
    const ciLevel = ciLevelById.get(id) ?? null;
    const text = textById.get(id) ?? null;
    const definition = text?.Definition == null ? null : plainTextFromHtml(text.Definition);
    const rationale = text?.Rationale == null ? null : plainTextFromHtml(text.Rationale);
    const methodology = text?.Methodology == null ? null : plainTextFromHtml(text.Methodology);
    const numeratorDefinition =
      text?.NumeratorDefinition == null ? null : plainTextFromHtml(text.NumeratorDefinition);
    const denominatorDefinition =
      text?.DenominatorDefinition == null ? null : plainTextFromHtml(text.DenominatorDefinition);
    const dataSourceId = text?.DataSourceID ?? null;
    const numeratorSourceId = text?.NumeratorSourceID ?? null;
    const denominatorSourceId = text?.DenominatorSourceID ?? null;
    const nc = notesAndCaveats({
      disclosureControl: text?.DisclosureControl ?? null,
      caveats: text?.Caveats ?? null,
      notes: text?.Notes ?? null,
    });
    const target = targetColumns(targetById.get(id));
    if (target.exclusion) targetExclusions.push(target.exclusion);
    if (target.columns.has_goal_benchmark) exportedGoals += 1;

    const enteredAt = row.EnteredAt.toISOString();
    await indicatorWriter.write({
      id,
      created_at: enteredAt,
      data_updated_at: dataUpdatedAtById.get(id) ?? null,
    });

    await versionWriter.write({
      id,
      indicator_id: id,
      status: 'published',
      is_locked: true,
      published_at: enteredAt,
      scheduled_publish_at: null,
      fast_track_reason: null,
      upload_batch_id: uploadBatchId(id),
      data_table_confirmed_at: enteredAt,
      name,
      slug: null,
      value_type_id: resolvedValueTypeId,
      standard_population: null,
      standard_population_detail: null,
      ...countsAndValues,
      demographics: null,
      sexes: null,
      genders: null,
      ethnic_groups: null,
      age_type: null,
      specific_age: null,
      specific_age_unit: null,
      age_detail: null,
      ...timePeriods,
      published_from: groupings.publishedFrom(id, row.YearTypeID, (entry) =>
        groupingBaselineExclusions.push(entry),
      ),
      polarity,
      has_data_quality_issues: null,
      definition,
      rationale,
      numerator_definition: numeratorDefinition,
      denominator_definition: denominatorDefinition,
      data_source_id: dataSourceId,
      standard_method_used: standardMethodUsed(resolvedValueTypeId, methodology),
      methodology,
      calculated_by: null,
      calculated_by_detail: null,
      ...ciMethodAnswers(row.CIMethodID ?? null, ciMethods),
      ci_method_detail: null,
      ci_confidence_level: ciLevel,
      fingertips_formatting: JSON.stringify({
        maximum: formattingMaximumById.get(id) ?? null,
        decimalPlaces: row.DecimalPlacesDisplayed ?? null,
      }),
      comparator_method_id: comparatorMethodId,
      has_goal_benchmark: target.columns.has_goal_benchmark,
      disclosure_control: nc.disclosure_control,
      disclosure_control_detail: nc.disclosure_control_detail,
      has_caveats: nc.has_caveats,
      caveats_detail: nc.caveats_detail,
      has_other_notes: nc.has_other_notes,
      other_notes_detail: nc.other_notes_detail,
      has_risk_factor: null,
      has_framework: null,
      update_frequency: updateFrequency.updateFrequency,
      update_frequency_years: updateFrequency.updateFrequencyYears,
      // Fingertips holds no reason for an update frequency.
      update_frequency_reason: null,
      update_frequency_text: updateFrequency.updateFrequencyText,
      variation: null,
      quality_assurance: null,
      source_data_issues_detail: null,
      ci_method_justification: null,
      data_sources_justification: null,
      inequalities_included: null,
      has_exclusions: null,
      exclusions_detail: null,
      has_automation: null,
      automation_detail: null,
      no_automation_reason: null,
      sponsors_and_stakeholders: null,
      has_reviewer_comments: null,
      reviewer_comments_detail: null,
      update_summary: null,
      update_summary_for_reviewers: null,
      created_at: enteredAt,
      updated_at: enteredAt,
      created_by: 'pholio-migration',
      updated_by: 'pholio-migration',
      numerator_source_id: numeratorSourceId,
      denominator_source_id: denominatorSourceId,
      goal_lower_comparison: target.columns.goal_lower_comparison,
      goal_lower_value: target.columns.goal_lower_value,
      goal_upper_comparison: target.columns.goal_upper_comparison,
      goal_upper_value: target.columns.goal_upper_value,
      goal_polarity: target.columns.goal_polarity,
    });

    const batchId = uploadBatchId(id);
    await batchWriter.write({
      id: batchId,
      indicator_id: id,
      indicator_version_id: id,
      original_filename: 'pholio-migration',
      uploaded_by: 'pholio-migration',
      uploaded_at: enteredAt,
      status: 'processed',
      validation_result: null,
    });

    indicatorIds.add(id);
    indicatorEnteredAt.set(id, enteredAt);
    if (countIsNumeratorOf(resolvedValueTypeId, id)) countIsNumerator.add(id);
  }

  return {
    groupingBaselineExclusions,
    policyGoals: { exported: exportedGoals, excluded: targetExclusions },
    analyticalReconciliations: [...analyticalById.values()].flatMap(({ reconciliation }) =>
      reconciliation ? [reconciliation] : [],
    ),
    profileMetadata: profileMetadata
      .filter((row) => indicatorIds.has(row.IndicatorID))
      .map((row) => ({
        indicator_id: row.IndicatorID,
        profile_id: row.ProfileId,
        name: row.Name,
        frequency: row.Frequency,
        structured_frequency: row.StructuredFrequency ?? null,
      })),
    indicatorIds,
    indicatorNames,
    indicatorNameMappings: INDICATOR_NAME_MAPPINGS.filter(({ fingertipsId }) =>
      indicatorIds.has(fingertipsId),
    ),
    indicatorEnteredAt,
    countIsNumerator,
    excludedNonApprovedIndicators,
    tables: {
      indicator: await indicatorWriter.close(),
      indicator_version: await versionWriter.close(),
      upload_batch: await batchWriter.close(),
    },
  };
}
