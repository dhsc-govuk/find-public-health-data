import { z } from '@fphd/config/zod';
import { type Database, schema } from '@fphd/db';
import type { DataUpdateKind } from '@fphd/utils/data-update';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { draftJoin, draftVersion, publishedJoin } from '../indicator-repository-fragments.ts';
import { categoryKey, nameIndex, nameKey } from './data-table-names.ts';
import type {
  DataTableReferenceList,
  DataTableReferenceRows,
} from './data-table-reference-contract.ts';
import type { DataTableReferences } from './data-table-rows.ts';
import { type DataTableProblem, dataTableProblemSchema } from './data-upload-contract.ts';

const {
  area,
  areaType,
  currentPublishedVersion,
  dimensionType,
  dimensionValue,
  indicator,
  noteType,
  uploadBatch,
} = schema;

// Only a failed upload stores problems, as JSON in validation_result.
const storedProblemsSchema = z.array(dataTableProblemSchema);

// Sex and age have columns of their own, so a category never names them.
const SEX = nameKey('Sex');
const AGE = nameKey('Age');

export interface LatestDataUploadRow {
  id: string;
  status: 'processed' | 'failed';
  originalFilename: string;
  uploadedAt: Date;
  updateKinds: DataUpdateKind[] | null;
  problems: DataTableProblem[];
}

export interface UploadDraftRow {
  id: string;
  isLocked: boolean;
  /** True when the draft updates an indicator that has a published version. */
  isUpdate: boolean;
}

/** The indicator's draft version, null without a draft, undefined with no indicator. */
export async function findUploadDraftVersion(
  db: Database,
  indicatorId: string,
): Promise<UploadDraftRow | null | undefined> {
  const [row] = await db
    .select({
      id: draftVersion.id,
      isLocked: draftVersion.isLocked,
      publishedId: currentPublishedVersion.id,
    })
    .from(indicator)
    .leftJoin(draftVersion, draftJoin)
    .leftJoin(currentPublishedVersion, publishedJoin)
    .where(eq(indicator.id, indicatorId));

  if (row === undefined) return undefined;
  if (row.id === null || row.isLocked === null) return null;
  return { id: row.id, isLocked: row.isLocked, isUpdate: row.publishedId !== null };
}

/** The most recent upload to a draft that finished, whether it loaded or was refused. */
export async function getLatestDataUpload(
  db: Database,
  draftId: string,
): Promise<LatestDataUploadRow | undefined> {
  const [row] = await db
    .select({
      id: uploadBatch.id,
      status: uploadBatch.status,
      originalFilename: uploadBatch.originalFilename,
      uploadedAt: uploadBatch.uploadedAt,
      updateKinds: uploadBatch.updateKinds,
      validationResult: uploadBatch.validationResult,
    })
    .from(uploadBatch)
    .where(
      and(
        eq(uploadBatch.indicatorVersionId, draftId),
        inArray(uploadBatch.status, ['processed', 'failed']),
      ),
    )
    .orderBy(desc(uploadBatch.uploadedAt), desc(uploadBatch.id))
    .limit(1);

  if (row === undefined) return undefined;

  const { validationResult, status, ...upload } = row;
  return status === 'failed'
    ? { ...upload, status, problems: storedProblemsSchema.parse(validationResult) }
    : { ...upload, status: 'processed', problems: [] };
}

/**
 * Every code and name any data table can match, names keyed as the file's names are. An update can
 * also match the older areas its published data has, which `formerAreaIdsOf` finds.
 */
export async function loadDataTableReferences(db: Database): Promise<DataTableReferences> {
  const [areas, values, notes] = await Promise.all([
    db.select({ code: area.code, id: area.id }).from(area).where(eq(area.isCurrent, true)),
    db
      .select({ type: dimensionType.name, name: dimensionValue.name, id: dimensionValue.id })
      .from(dimensionValue)
      .innerJoin(dimensionType, eq(dimensionType.id, dimensionValue.dimensionTypeId)),
    db.select({ text: noteType.text, id: noteType.id }).from(noteType),
  ]);

  const valuesOf = (type: string) => values.filter((value) => nameKey(value.type) === type);

  return {
    areaIds: new Map(areas.map(({ code, id }) => [code, id])),
    sexIds: nameIndex(valuesOf(SEX).map(({ name, id }) => [nameKey(name), id])),
    ageIds: nameIndex(valuesOf(AGE).map(({ name, id }) => [nameKey(name), id])),
    categoryIds: nameIndex(
      values
        .filter(({ type }) => nameKey(type) !== SEX && nameKey(type) !== AGE)
        .map(({ type, name, id }) => [categoryKey(type, name), id]),
    ),
    noteTypeIds: nameIndex(notes.map(({ text, id }) => [nameKey(text), id])),
  };
}

/**
 * One list of the reference data a data table can match, as `loadDataTableReferences` reads it:
 * current areas only, and every dimension type other than sex and age as a category type.
 */
export async function listDataTableReferenceData(
  db: Database,
  list: DataTableReferenceList,
): Promise<DataTableReferenceRows> {
  if (list === 'areas') {
    const areas = await db
      .select({ code: area.code, name: area.name, type: areaType.name })
      .from(area)
      .innerJoin(areaType, eq(areaType.id, area.areaTypeId))
      .where(eq(area.isCurrent, true));

    return areas.map(({ code, name, type }) => [code, name, type]);
  }

  if (list === 'value-notes') {
    const notes = await db.select({ text: noteType.text }).from(noteType);

    return notes.map(({ text }) => [text]);
  }

  const values = await db
    .select({ type: dimensionType.name, name: dimensionValue.name })
    .from(dimensionValue)
    .innerJoin(dimensionType, eq(dimensionType.id, dimensionValue.dimensionTypeId));

  if (list === 'categories') {
    return values
      .filter(({ type }) => nameKey(type) !== SEX && nameKey(type) !== AGE)
      .map(({ type, name }) => [type, name]);
  }

  const wanted = list === 'sexes' ? SEX : AGE;

  return values.filter(({ type }) => nameKey(type) === wanted).map(({ name }) => [name]);
}
