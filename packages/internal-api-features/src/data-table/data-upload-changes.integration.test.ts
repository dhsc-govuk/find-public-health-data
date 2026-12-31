import { Readable } from 'node:stream';

import { schema } from '@fphd/db';
import { apiLogin, auditEntriesFor, createTestDb } from '@fphd/db/testing';
import type { DataUpdateKind } from '@fphd/utils/data-update';
import { and, asc, eq, notInArray, sql } from 'drizzle-orm';
import { v7 as randomUuidV7 } from 'uuid';
import { afterAll, describe, expect, it } from 'vitest';

import { getIndicatorDraftState } from '../indicator-draft-repository.ts';
import { historyEntries } from '../indicator-history-entries.ts';
import { findIndicatorHistory } from '../indicator-history-repository.ts';
import { createDraftFromPublished } from '../indicator-publish-repository.ts';
import { AS_ACTOR, newDraft } from '../indicator-repository.testing.ts';
import { versionBatchIdsOf } from '../indicator-version-batches-repository.ts';
import {
  AS_ADMIN,
  answerUpdate,
  completeDraft,
  draftUpdatedAt,
  submitIndicator,
} from '../indicator-workflow.testing.ts';
import { decideUpdate } from '../update-decision-repository.ts';
import {
  confirmDataTable,
  findDraftDataTable,
  readDataTablePage,
} from './data-table-check-repository.ts';
import { listDataTableValues } from './data-table-filter-repository.ts';
import { analyzeObservations, processDataUpload } from './data-upload-load-repository.ts';
import { getLatestDataUpload } from './data-upload-repository.ts';

const {
  area,
  dimensionType,
  dimensionValue,
  indicatorVersion,
  indicatorVersionSubmission,
  noteType,
  observation,
  observationNote,
  observationSuperseded,
  uploadBatch,
} = schema;

const testDb = await createTestDb({ template: 'core' });
// The uploads run as internal_api, so its grants are tested too; the checks read as the owner.
const internalDb = testDb.connectDb({ login: apiLogin('internal_api') });
const db = testDb.db;

afterAll(() => testDb.drop());

const NOTE = 'Aggregated from values for merged CCGs';
const SMALL_COUNT = 'Value suppressed for disclosure control due to small count';
const HEADER = 'area_code,period_start,period_end,value,denominator,sex,value_note,change_type';

/** A row of the full header for England in the year given. */
function row(
  year: number,
  cells: Partial<Record<'value' | 'denominator' | 'sex' | 'note' | 'change' | 'area', string>>,
) {
  const {
    area: code = 'E92000001',
    value = '',
    denominator = '',
    sex = '',
    note = '',
    change = '',
  } = cells;
  return [code, `${year}-01-01`, `${year}-12-31`, value, denominator, sex, note, change].join(',');
}

const file = (...rows: string[]) => [HEADER, ...rows].join('\n');

const PUBLISHED = file(
  row(2020, { value: '20', denominator: '200' }),
  row(2021, { value: '21', denominator: '210', note: NOTE }),
  row(2022, { value: '22', denominator: '220', sex: 'Female' }),
);

async function upload(indicatorId: string, content: string, updateKinds: DataUpdateKind[] | null) {
  const batchId = randomUuidV7();
  const result = await processDataUpload(
    internalDb,
    {
      batchId,
      indicatorId,
      blobName: `${indicatorId}/${batchId}.csv`,
      originalFilename: 'data.csv',
      byteSize: Buffer.byteLength(content),
      sha256: '0'.repeat(64),
      actor: AS_ACTOR,
      updateKinds,
    },
    async () => Readable.from([content]),
    new AbortController().signal,
  );
  return { batchId, result };
}

async function publish(versionId: string, values: { publishedFrom?: string } = {}) {
  await db
    .update(indicatorVersion)
    .set({ status: 'published', isLocked: true, publishedAt: sql`now()`, ...values })
    .where(eq(indicatorVersion.id, versionId));
}

async function openUpdate(indicatorId: string): Promise<string> {
  const opened = await createDraftFromPublished(internalDb, indicatorId, AS_ACTOR);
  if (!opened.ok) throw new Error('expected an update draft');
  return opened.versionId;
}

/** An indicator published with the rows above, and a draft open to update it. */
async function published(name: string, values?: { publishedFrom?: string }) {
  const { indicatorId, versionId } = await newDraft(db, name);
  const { batchId, result } = await upload(indicatorId, PUBLISHED, null);
  if (!result.ok) throw new Error('the published data was refused');
  await publish(versionId, values);
  return { indicatorId, batchId, draftId: await openUpdate(indicatorId) };
}

/** As `published`, with every task answered, so the update can be submitted. */
async function completePublished(name: string) {
  const created = await newDraft(db, name);
  await completeDraft(db, created);
  await upload(created.indicatorId, PUBLISHED, null);
  await publish(created.versionId);
  return { indicatorId: created.indicatorId, draftId: await openUpdate(created.indicatorId) };
}

async function confirmUpload(indicatorId: string, batchId: string) {
  expect(await confirmDataTable(internalDb, indicatorId, batchId, AS_ACTOR)).toMatchObject({
    ok: true,
  });
}

/** The figures of a batch's rows by year, with the text of their notes. */
async function rowsOf(batchId: string) {
  const rows = await db
    .select({
      id: observation.id,
      year: sql<number>`extract(year from ${observation.fromDate})::int`,
      value: observation.value,
      denominator: observation.denominator,
      denominator2: observation.denominator2,
      periodType: observation.periodType,
      isCurrentSeries: observation.isCurrentSeries,
      note: noteType.text,
    })
    .from(observation)
    .leftJoin(observationNote, eq(observationNote.observationId, observation.id))
    .leftJoin(noteType, eq(noteType.id, observationNote.noteTypeId))
    .where(eq(observation.uploadBatchId, batchId))
    .orderBy(asc(observation.fromDate), asc(observation.dimensionKey));
  return rows;
}

/** The rows a batch replaced, as the year and value each had. */
async function replacedBy(batchId: string) {
  return db
    .select({
      value: observation.value,
      changeType: observationSuperseded.changeType,
    })
    .from(observationSuperseded)
    .innerJoin(observation, eq(observation.id, observationSuperseded.observationId))
    .where(eq(observationSuperseded.supersededBy, batchId))
    .orderBy(asc(observation.fromDate));
}

/** The values the public can see for the indicator, by date. */
async function publicValues(indicatorId: string): Promise<number[]> {
  const rows = await db.execute<{ value: number }>(sql`
    SELECT value FROM published.observation WHERE indicator_id = ${indicatorId}
    ORDER BY from_date, value`);
  return rows.map(({ value }) => value);
}

async function batchOf(batchId: string) {
  const [batch] = await db.select().from(uploadBatch).where(eq(uploadBatch.id, batchId));
  return batch;
}

function problemsOf({ result }: Awaited<ReturnType<typeof upload>>) {
  return !result.ok && result.reason === 'invalid' ? result.problems : result;
}

const NO_COUNTS = {
  addedCount: 0,
  revisedCount: 0,
  correctedCount: 0,
  replacedCount: 0,
  removedCount: 0,
};

describe('an upload that changes part of the published data', () => {
  it('adds, revises and corrects rows, leaving out those that change nothing', async () => {
    const { indicatorId, batchId: first, draftId } = await published('Add, revise and correct');

    const { batchId, result } = await upload(
      indicatorId,
      file(
        // Unchanged, so its change type is ignored.
        row(2020, { value: '20.0', denominator: '200', change: 'corrected' }),
        row(2021, { value: '21.5', denominator: '210', note: NOTE, change: 'Revised' }),
        row(2022, { value: '2.2', denominator: '220', sex: 'Female', change: 'corrected' }),
        row(2023, { value: '23' }),
      ),
      ['add', 'revise', 'correct'],
    );

    const counts = { ...NO_COUNTS, addedCount: 1, revisedCount: 1, correctedCount: 1 };
    expect(result).toMatchObject({ ok: true, rowCount: 3, counts });
    expect(await batchOf(batchId)).toMatchObject({
      status: 'processed',
      rowCount: 3,
      updateKinds: ['add', 'revise', 'correct'],
      ...counts,
    });
    expect((await rowsOf(batchId)).map(({ year, value }) => [year, value])).toEqual([
      [2021, 21.5],
      [2022, 2.2],
      [2023, 23],
    ]);
    expect(await replacedBy(batchId)).toEqual([
      { value: 21, changeType: 'revised' },
      { value: 22, changeType: 'corrected' },
    ]);
    expect(await versionBatchIdsOf(db, draftId)).toEqual([first, batchId]);
    expect(await rowsOf(first)).toHaveLength(3);
  });

  it.each([
    ['revise', 'revised', { revisedCount: 1 }],
    ['correct', 'corrected', { correctedCount: 1 }],
  ] as const)(
    'takes every changed row as the only kind chosen, %s',
    async (kind, changeType, count) => {
      const { indicatorId } = await published(`Only ${kind}`);

      const { batchId, result } = await upload(
        indicatorId,
        file(row(2020, { value: '20.5', denominator: '200' })),
        [kind],
      );

      expect(result).toMatchObject({ ok: true, counts: { ...NO_COUNTS, ...count } });
      expect(await replacedBy(batchId)).toEqual([{ value: 20, changeType }]);
    },
  );

  it.each([
    ['a denominator', row(2020, { value: '20', denominator: '201' })],
    ['a value emptied', row(2020, { denominator: '200' })],
    ['a note added', row(2020, { value: '20', denominator: '200', note: NOTE })],
    ['a note removed', row(2021, { value: '21', denominator: '210' })],
  ])('counts %s as a change', async (name, changed) => {
    const { indicatorId } = await published(`Changes ${name}`);

    const { result } = await upload(indicatorId, file(changed), ['revise']);

    expect(result).toMatchObject({ ok: true, rowCount: 1, counts: { revisedCount: 1 } });
  });

  it('keeps what the file leaves out of a row it replaces', async () => {
    const { indicatorId, batchId: first } = await published('Keeps what is left out');
    await db
      .update(observation)
      .set({ denominator2: 7, isCurrentSeries: false })
      .where(and(eq(observation.uploadBatchId, first), eq(observation.value, 21)));

    const { batchId, result } = await upload(
      indicatorId,
      [
        'area_code,period_start,period_end,value',
        // Unchanged: its denominator and note are not in the file, so they are not compared.
        'E92000001,2020-01-01,2020-12-31,20',
        'E92000001,2021-01-01,2021-12-31,21.5',
        'E92000001,2023-01-01,2023-12-31,23',
      ].join('\n'),
      ['add', 'revise'],
    );

    expect(result).toMatchObject({ ok: true, rowCount: 2 });
    expect(await rowsOf(batchId)).toEqual([
      expect.objectContaining({
        value: 21.5,
        denominator: 210,
        denominator2: 7,
        isCurrentSeries: false,
        note: NOTE,
      }),
      expect.objectContaining({
        value: 23,
        denominator: null,
        denominator2: null,
        isCurrentSeries: true,
        note: null,
      }),
    ]);
  });

  const DENOMINATOR_WITHHELD =
    'Value presented but numerator and denominator suppressed to avoid disclosure by differencing';

  /** An indicator published with counts, and its row for 2020 after a revision by the file. */
  async function revisedCounts(name: string, content: string) {
    const { indicatorId, versionId } = await newDraft(db, name);
    const first = await upload(
      indicatorId,
      [
        'area_code,period_start,period_end,value,count,numerator,denominator',
        'E92000001,2020-01-01,2020-12-31,20,3,3,15',
      ].join('\n'),
      null,
    );
    await db
      .update(observation)
      .set({ denominator2: 7, isCurrentSeries: false })
      .where(eq(observation.uploadBatchId, first.batchId));
    await publish(versionId);
    await openUpdate(indicatorId);

    const { batchId, result } = await upload(indicatorId, content, ['revise']);
    expect(result).toMatchObject({ ok: true, counts: { revisedCount: 1 } });
    const [revised] = await db
      .select()
      .from(observation)
      .where(eq(observation.uploadBatchId, batchId));
    return revised;
  }

  it.each([
    ['a value emptied with a disclosure note', 'value,value_note', `,${SMALL_COUNT}`, null],
    ['a value emptied with no note', 'value', '', null],
    ['a disclosure note beside a value', 'value,value_note', `20,${DENOMINATOR_WITHHELD}`, 20],
  ])('keeps no published figure of a row with %s', async (name, columns, cells, value) => {
    const revised = await revisedCounts(
      `Withholds ${name}`,
      [
        `area_code,period_start,period_end,${columns}`,
        `E92000001,2020-01-01,2020-12-31,${cells}`,
      ].join('\n'),
    );

    expect(revised).toMatchObject({
      value,
      count: null,
      numerator: null,
      denominator: null,
      denominator2: null,
      // Not a figure, so it is still kept.
      isCurrentSeries: false,
    });
  });

  it('takes the figures the file gives for a row with a disclosure note', async () => {
    const revised = await revisedCounts(
      'Withholds all but the file’s own',
      [
        'area_code,period_start,period_end,value,denominator,value_note',
        `E92000001,2020-01-01,2020-12-31,,20,${SMALL_COUNT}`,
      ].join('\n'),
    );

    expect(revised).toMatchObject({ value: null, count: null, numerator: null, denominator: 20 });
  });

  it('keeps the published figures of a row given a note that is not for disclosure', async () => {
    const revised = await revisedCounts(
      'Keeps figures beside another note',
      [
        'area_code,period_start,period_end,value,value_note',
        `E92000001,2020-01-01,2020-12-31,20,${NOTE}`,
      ].join('\n'),
    );

    expect(revised).toMatchObject({ value: 20, count: 3, numerator: 3, denominator: 15 });
  });

  it('loads an empty batch when nothing changes', async () => {
    const { indicatorId, batchId: first, draftId } = await published('Nothing changes');

    const { batchId, result } = await upload(indicatorId, PUBLISHED, ['revise']);

    expect(result).toMatchObject({ ok: true, rowCount: 0, counts: NO_COUNTS });
    expect(await versionBatchIdsOf(db, draftId)).toEqual([first, batchId]);
  });

  it("starts again from the published data, replacing the draft's earlier upload", async () => {
    const { indicatorId, batchId: first, draftId } = await published('Uploads twice');
    const revision = file(row(2020, { value: '20.5', denominator: '200' }));

    const earlier = await upload(indicatorId, revision, ['revise']);
    const later = await upload(
      indicatorId,
      file(row(2020, { value: '20.7', denominator: '200' }), row(2023, { value: '23' })),
      ['add', 'revise'],
    );

    // Compared with the published 20, and 2023 is new to the published data.
    expect(later.result).toMatchObject({ ok: true, counts: { addedCount: 1, revisedCount: 1 } });
    expect(await versionBatchIdsOf(db, draftId)).toEqual([first, later.batchId]);
    expect(await batchOf(earlier.batchId)).toBeUndefined();
    expect(await replacedBy(earlier.batchId)).toEqual([]);
    expect(await replacedBy(later.batchId)).toEqual([{ value: 20, changeType: 'revised' }]);
  });

  it('matches the latest of the rows that earlier updates replaced', async () => {
    const { indicatorId, batchId: first, draftId } = await published('Updates twice');
    const second = await upload(
      indicatorId,
      file(row(2020, { value: '20.5', denominator: '200' })),
      ['revise'],
    );
    await publish(draftId);
    const nextDraftId = await openUpdate(indicatorId);

    // 20 was the value before the first update, so putting it back is a change.
    const third = await upload(indicatorId, file(row(2020, { value: '20', denominator: '200' })), [
      'correct',
    ]);

    expect(third.result).toMatchObject({ ok: true, counts: { correctedCount: 1 } });
    expect(await replacedBy(third.batchId)).toEqual([{ value: 20.5, changeType: 'corrected' }]);
    expect(await versionBatchIdsOf(db, nextDraftId)).toEqual([
      first,
      second.batchId,
      third.batchId,
    ]);
  });

  it('is public only once published, with the rows it changed', async () => {
    const { indicatorId, draftId } = await published('Seen by the public');

    await upload(
      indicatorId,
      file(row(2020, { value: '20.5', denominator: '200' }), row(2023, { value: '23' })),
      ['add', 'revise'],
    );

    expect(await publicValues(indicatorId)).toEqual([20, 21, 22]);
    await publish(draftId);
    expect(await publicValues(indicatorId)).toEqual([20.5, 21, 22, 23]);
  });

  it('keeps an earlier upload, and the rows it changes, when a later file is refused', async () => {
    const { indicatorId, batchId: first, draftId } = await published('Refused after a revision');
    const kept = await upload(indicatorId, file(row(2020, { value: '20.5', denominator: '200' })), [
      'revise',
    ]);

    const refused = await upload(indicatorId, file(row(2023, { value: '23' })), ['revise']);

    expect(problemsOf(refused)).toMatchObject([{ code: 'new_rows' }]);
    expect(await versionBatchIdsOf(db, draftId)).toEqual([first, kept.batchId]);
    expect(await replacedBy(kept.batchId)).toEqual([{ value: 20, changeType: 'revised' }]);
    expect(await replacedBy(refused.batchId)).toEqual([]);
  });

  it('keeps one of two uploads sent at once', async () => {
    const { indicatorId, batchId: first, draftId } = await published('Two at once');

    const uploads = await Promise.all(
      ['20.5', '20.7'].map((value) =>
        upload(indicatorId, file(row(2020, { value, denominator: '200' })), ['revise']),
      ),
    );

    expect(uploads.map(({ result }) => result.ok)).toEqual([true, true]);
    const [listed, last, ...rest] = await versionBatchIdsOf(db, draftId);
    expect([listed, rest]).toEqual([first, []]);
    const other = uploads.find(({ batchId }) => batchId !== last);
    expect(await replacedBy(last ?? '')).toEqual([{ value: 20, changeType: 'revised' }]);
    expect(await batchOf(other?.batchId ?? '')).toBeUndefined();
    expect(await replacedBy(other?.batchId ?? '')).toEqual([]);
  });

  it('matches a row by its age and category as well as its sex', async () => {
    const [category] = await db
      .select({ type: dimensionType.name, name: dimensionValue.name })
      .from(dimensionValue)
      .innerJoin(dimensionType, eq(dimensionType.id, dimensionValue.dimensionTypeId))
      .where(notInArray(sql`lower(${dimensionType.name})`, ['sex', 'age']))
      .orderBy(asc(dimensionType.name), asc(dimensionValue.name))
      .limit(1);
    const inequality = `"${category?.type}","${category?.name}"`;
    const dimensioned = (...lines: string[]) =>
      ['area_code,period_start,period_end,value,sex,age,category_type,category', ...lines].join(
        '\n',
      );
    const cells = (value: string, dimensions: string) =>
      `E92000001,2020-01-01,2020-12-31,${value},${dimensions}`;
    const { indicatorId, versionId } = await newDraft(db, 'Several dimensions');
    await upload(
      indicatorId,
      dimensioned(
        cells('1', ',,,'),
        cells('2', 'Female,,,'),
        cells('3', ',<75 yrs,,'),
        cells('4', `,,${inequality}`),
        cells('5', `Female,<75 yrs,${inequality}`),
      ),
      null,
    );
    await publish(versionId);
    await openUpdate(indicatorId);

    const { batchId, result } = await upload(
      indicatorId,
      dimensioned(
        cells('3.5', ',<75 yrs,,'),
        cells('4.5', `,,${inequality}`),
        cells('5.5', `female,<75 YRS,${inequality}`),
      ),
      ['revise'],
    );

    expect(result).toMatchObject({ ok: true, counts: { revisedCount: 3 } });
    expect((await replacedBy(batchId)).map(({ value }) => value).sort()).toEqual([3, 4, 5]);
  });

  it('changes a row from before the start date, which stays hidden by it', async () => {
    const { indicatorId, draftId } = await published('Hidden rows', {
      publishedFrom: '2021-01-01',
    });

    const { result } = await upload(
      indicatorId,
      file(row(2020, { value: '20.5', denominator: '200' })),
      ['revise'],
    );

    expect(result).toMatchObject({ ok: true, counts: { revisedCount: 1 } });
    await publish(draftId);
    expect(await publicValues(indicatorId)).toEqual([21, 22]);
  });

  it('counts the new and changed rows its start date hides, as the draft has the date now', async () => {
    const { indicatorId, draftId } = await published('Counts hidden rows', {
      publishedFrom: '2021-01-01',
    });
    await upload(
      indicatorId,
      file(
        row(2019, { value: '19' }),
        row(2020, { value: '20.5', denominator: '200' }),
        row(2022, { value: '22.5', denominator: '220', sex: 'Female' }),
      ),
      ['add', 'revise'],
    );
    const changes = async () => {
      const found = await findDraftDataTable(internalDb, indicatorId);
      return found.found ? found.dataTable?.changes : found;
    };

    expect(await changes()).toEqual({
      kinds: ['add', 'revise'],
      added: 1,
      revised: 2,
      corrected: 0,
      replaced: 0,
      removed: 0,
      hidden: 2,
    });

    await db
      .update(indicatorVersion)
      .set({ publishedFrom: null })
      .where(eq(indicatorVersion.id, draftId));
    expect(await changes()).toMatchObject({ hidden: 0 });
  });

  it("keeps the published version's formatting unless a replacement changes the data", async () => {
    const { indicatorId, versionId } = await newDraft(db, 'Keeps formatting');
    await upload(indicatorId, PUBLISHED, null);
    const fingertipsFormatting = { maximum: 90, decimalPlaces: 2 };
    await db
      .update(indicatorVersion)
      .set({ fingertipsFormatting })
      .where(eq(indicatorVersion.id, versionId));
    await publish(versionId);
    const draftId = await openUpdate(indicatorId);
    const formattingOf = async () => {
      const [draft] = await db
        .select({ formatting: indicatorVersion.fingertipsFormatting })
        .from(indicatorVersion)
        .where(eq(indicatorVersion.id, draftId));
      return draft?.formatting;
    };

    await upload(indicatorId, PUBLISHED, ['replace']);
    expect(await formattingOf()).toEqual(fingertipsFormatting);

    await upload(indicatorId, file(row(2020, { value: '20' })), ['replace']);
    expect(await formattingOf()).toBeNull();

    await upload(indicatorId, file(row(2023, { value: '23' })), ['add']);
    expect(await formattingOf()).toEqual(fingertipsFormatting);
  });

  it('records the kinds, the counts and the new list in the audit log', async () => {
    const { indicatorId, batchId: first } = await published('Audited update');

    const { batchId } = await upload(indicatorId, file(row(2023, { value: '23' })), ['add']);

    expect(await auditEntriesFor(db, batchId)).toEqual([
      expect.objectContaining({
        action: 'upload_batch.loaded',
        changes: expect.objectContaining({
          updateKinds: { before: null, after: ['add'] },
          addedCount: { before: null, after: 1 },
          uploadBatchIds: { before: [first], after: [first, batchId] },
        }),
      }),
    ]);
  });
});

describe('an upload with rows for areas that are no longer current', () => {
  /** An indicator whose 2020 row is for a former area, and the codes of it and another. */
  async function withFormerArea(name: string) {
    const indicator = await published(name);
    const [former, other] = await db
      .select({ id: area.id, code: area.code })
      .from(area)
      .where(eq(area.isCurrent, false))
      .orderBy(asc(area.code))
      .limit(2);
    if (!former || !other) throw new Error('The core data holds no former areas');
    await db
      .update(observation)
      .set({ areaId: former.id })
      .where(and(eq(observation.uploadBatchId, indicator.batchId), eq(observation.value, 20)));
    return { ...indicator, former: former.code, other: other.code };
  }

  it('corrects one the published data has', async () => {
    const { indicatorId, former } = await withFormerArea('Corrects a former area');

    const { batchId, result } = await upload(
      indicatorId,
      file(row(2020, { area: former, value: '20.5', denominator: '200' })),
      ['correct'],
    );

    expect(result).toMatchObject({ ok: true, counts: { correctedCount: 1 } });
    expect(await replacedBy(batchId)).toEqual([{ value: 20, changeType: 'corrected' }]);
  });

  it('adds a new row for one the published data has', async () => {
    const { indicatorId, former } = await withFormerArea('Adds to a former area');

    const { result } = await upload(indicatorId, file(row(2019, { area: former, value: '19' })), [
      'add',
    ]);

    expect(result).toMatchObject({ ok: true, counts: { addedCount: 1 } });
  });

  it('includes one in a replacement', async () => {
    const { indicatorId, former } = await withFormerArea('Replaces with a former area');

    const { result } = await upload(
      indicatorId,
      PUBLISHED.replace(row(2020, { value: '20', denominator: '200' }), () =>
        row(2020, { area: former, value: '20.5', denominator: '200' }),
      ),
      ['replace'],
    );

    expect(result).toMatchObject({ ok: true, counts: { replacedCount: 1, removedCount: 0 } });
  });

  it.each<DataUpdateKind>(['add', 'revise', 'replace'])(
    'refuses one the published data does not have, to %s data',
    async (kind) => {
      const { indicatorId, other } = await withFormerArea(`Refuses a former area to ${kind}`);

      const refused = await upload(indicatorId, file(row(2023, { area: other, value: '23' })), [
        kind,
      ]);

      expect(problemsOf(refused)).toEqual([
        { code: 'unmatched_area_codes', items: [other], count: 1 },
      ]);
    },
  );

  it('refuses every one for an indicator with nothing published', async () => {
    const { former } = await withFormerArea('Has a former area');
    const { indicatorId } = await newDraft(db, 'Never published');

    const refused = await upload(indicatorId, file(row(2020, { area: former, value: '20' })), null);

    expect(problemsOf(refused)).toEqual([
      { code: 'unmatched_area_codes', items: [former], count: 1 },
    ]);
  });
});

describe('an upload that does not fit the kinds of update chosen', () => {
  it('refuses rows the indicator has when only adding, apart from those it hides', async () => {
    const {
      indicatorId,
      batchId: first,
      draftId,
    } = await published('Only adds', {
      publishedFrom: '2021-01-01',
    });

    const refused = await upload(
      indicatorId,
      file(
        row(2020, { value: '20', denominator: '200' }),
        row(2021, { value: '21', denominator: '210', note: NOTE }),
        row(2022, { value: '5', sex: 'Female' }),
        row(2023, { value: '23' }),
      ),
      ['add'],
    );

    expect(problemsOf(refused)).toEqual([
      {
        code: 'existing_rows',
        items: ['E92000001, 2021, Persons, All ages', 'E92000001, 2022, Female, All ages'],
        count: 2,
      },
      { code: 'hidden_existing_rows', items: ['E92000001, 2020, Persons, All ages'], count: 1 },
    ]);
    expect(await batchOf(refused.batchId)).toMatchObject({
      status: 'failed',
      updateKinds: ['add'],
    });
    expect(await rowsOf(refused.batchId)).toEqual([]);
    expect(await versionBatchIdsOf(db, draftId)).toEqual([first]);
  });

  it('keeps the kinds chosen for a refused file', async () => {
    const { indicatorId, draftId } = await published('Refused kinds');

    await upload(indicatorId, file(row(2020, { value: '20.5' })), ['add']);

    expect(await getLatestDataUpload(internalDb, draftId)).toMatchObject({
      status: 'failed',
      updateKinds: ['add'],
      problems: [{ code: 'existing_rows' }],
    });
  });

  it('refuses rows the indicator does not have when not adding, naming the first ten', async () => {
    const { indicatorId } = await published('Only revises');
    const years = Array.from({ length: 12 }, (_, index) => 2030 + index);

    const refused = await upload(
      indicatorId,
      file(...years.map((year) => row(year, { value: '1' }))),
      ['revise', 'correct'],
    );

    expect(problemsOf(refused)).toEqual([
      {
        code: 'new_rows',
        items: years.slice(0, 10).map((year) => `E92000001, ${year}, Persons, All ages`),
        count: 12,
      },
    ]);
  });

  it('refuses a changed row that does not say how, when both kinds of change are chosen', async () => {
    const { indicatorId } = await published('Missing change types');

    const refused = await upload(
      indicatorId,
      file(
        row(2020, { value: '20', denominator: '200' }),
        row(2021, { value: '21.5', denominator: '210', note: NOTE }),
      ),
      ['revise', 'correct'],
    );

    // Line 2 changes nothing, so it needs no change type.
    expect(problemsOf(refused)).toEqual([{ code: 'missing_change_types', items: ['3'], count: 1 }]);
  });

  it.each([
    ['another kind of change is chosen', ['revise']],
    ['all the data is replaced', ['replace']],
  ] as const)('refuses a change type when %s', async (name, kinds) => {
    const { indicatorId } = await published(`Not chosen: ${name}`);

    const refused = await upload(
      indicatorId,
      file(row(2020, { value: '20.5', denominator: '200', change: 'corrected' })),
      [...kinds],
    );

    expect(problemsOf(refused)).toEqual([
      { code: 'change_types_not_chosen', items: ['2'], count: 1 },
    ]);
  });

  it('refuses a new row marked as a change, which may have a mistyped area or period', async () => {
    const { indicatorId } = await published('Unmatched change type');

    const refused = await upload(
      indicatorId,
      file(row(2023, { value: '23' }), row(2002, { value: '20', change: 'revised' })),
      ['add', 'revise'],
    );

    expect(problemsOf(refused)).toEqual([
      { code: 'unmatched_change_types', items: ['3'], count: 1 },
    ]);
  });

  it('refuses a change type in the first upload of an indicator', async () => {
    const { indicatorId } = await newDraft(db, 'Nothing to change');

    const refused = await upload(
      indicatorId,
      file(row(2020, { value: '20', change: 'revised' })),
      null,
    );

    expect(problemsOf(refused)).toEqual([
      { code: 'unmatched_change_types', items: ['2'], count: 1 },
    ]);
  });

  describe('for an indicator of cumulative quarters', () => {
    const periodType = 'cumulative-quarter-2020-01-01' as const;

    async function cumulative(name: string) {
      const indicator = await published(name);
      await db
        .update(observation)
        .set({ periodType })
        .where(and(eq(observation.uploadBatchId, indicator.batchId), eq(observation.value, 20)));
      return indicator;
    }

    it('refuses new rows', async () => {
      const { indicatorId } = await cumulative('Adds cumulative quarters');

      const refused = await upload(indicatorId, file(row(2023, { value: '23' })), ['add']);

      expect(problemsOf(refused)).toEqual([
        { code: 'added_cumulative_quarters', items: ['2'], count: 1 },
      ]);
    });

    it('revises a row, keeping its period type', async () => {
      const { indicatorId } = await cumulative('Revises cumulative quarters');

      const { batchId } = await upload(
        indicatorId,
        file(row(2020, { value: '20.5', denominator: '200' })),
        ['add', 'revise'],
      );

      expect(await rowsOf(batchId)).toEqual([expect.objectContaining({ value: 20.5, periodType })]);
    });

    it('replaces all the data, losing the period type', async () => {
      const { indicatorId } = await cumulative('Replaces cumulative quarters');

      const { batchId, result } = await upload(
        indicatorId,
        file(row(2020, { value: '20', denominator: '200' }), row(2023, { value: '23' })),
        ['replace'],
      );

      expect(result).toMatchObject({ ok: true });
      expect((await rowsOf(batchId)).map((loaded) => loaded.periodType)).toEqual([null, null]);
    });
  });
});

describe('an upload that replaces all the published data', () => {
  it('counts what it changes, storing every row in a batch of its own', async () => {
    const { indicatorId, draftId } = await published('Replaces all');

    const { batchId, result } = await upload(
      indicatorId,
      file(
        row(2020, { value: '20', denominator: '200' }),
        row(2021, { value: '21', denominator: '210' }),
        row(2023, { value: '23' }),
        row(2024, { value: '24' }),
      ),
      ['replace'],
    );

    // 2021 loses its note, and 2022 is left out.
    const counts = { ...NO_COUNTS, addedCount: 2, replacedCount: 1, removedCount: 1 };
    expect(result).toMatchObject({ ok: true, rowCount: 4, counts });
    expect(await batchOf(batchId)).toMatchObject({ updateKinds: ['replace'], ...counts });
    expect(await rowsOf(batchId)).toHaveLength(4);
    expect(await replacedBy(batchId)).toEqual([]);
    expect(await versionBatchIdsOf(db, draftId)).toEqual([batchId]);
  });

  it('counts a figure as changed when the file leaves its column out', async () => {
    const { indicatorId } = await published('Replaces without a column');

    const { result } = await upload(
      indicatorId,
      'area_code,period_start,period_end,value\nE92000001,2020-01-01,2020-12-31,20',
      ['replace'],
    );

    expect(result).toMatchObject({ ok: true, counts: { replacedCount: 1, removedCount: 2 } });
  });

  it('counts nothing for the same data, and compares with every published batch', async () => {
    const { indicatorId, draftId } = await published('Replaces with the same');
    await upload(indicatorId, file(row(2020, { value: '20.5', denominator: '200' })), ['revise']);
    await publish(draftId);
    await openUpdate(indicatorId);

    const { result } = await upload(
      indicatorId,
      PUBLISHED.replace(
        row(2020, { value: '20', denominator: '200' }),
        row(2020, { value: '20.5', denominator: '200' }),
      ),
      ['replace'],
    );

    expect(result).toMatchObject({ ok: true, rowCount: 3, counts: NO_COUNTS });
  });

  it('keeps what a file cannot hold when the data is the same', async () => {
    const { indicatorId, batchId: first } = await published('Keeps details of the same data');
    const details = {
      denominator2: 2000,
      isCurrentSeries: false,
      periodType: 'cumulative-quarter-2020-01-01' as const,
    };
    await db
      .update(observation)
      .set(details)
      .where(and(eq(observation.uploadBatchId, first), eq(observation.value, 20)));

    const { batchId, result } = await upload(indicatorId, PUBLISHED, ['replace']);

    expect(result).toMatchObject({ ok: true, rowCount: 3, counts: NO_COUNTS });
    const withoutIds = async (id: string) =>
      (await rowsOf(id)).map(({ id: _id, ...figures }) => figures);
    expect(await withoutIds(batchId)).toEqual(await withoutIds(first));
    expect((await rowsOf(batchId))[0]).toMatchObject(details);
  });

  it('keeps the second denominator of a suppressed row in the same data', async () => {
    const { indicatorId, versionId } = await newDraft(db, 'Keeps a suppressed row');
    const content = file(row(2020, { note: SMALL_COUNT }));
    const { batchId: first } = await upload(indicatorId, content, null);
    await db
      .update(observation)
      .set({ denominator2: 2000 })
      .where(eq(observation.uploadBatchId, first));
    await publish(versionId);
    await openUpdate(indicatorId);

    const { batchId, result } = await upload(indicatorId, content, ['replace']);

    expect(result).toMatchObject({ ok: true, rowCount: 1, counts: NO_COUNTS });
    expect(await rowsOf(batchId)).toMatchObject([{ value: null, denominator2: 2000 }]);
  });

  const SAME = row(2020, { value: '20', denominator: '200' });
  const CHANGED = row(2020, { value: '20.5', denominator: '200' });

  // Each change is the only one, so a kind of change missing from the rule would fail its case.
  it.each<[string, DataUpdateKind[], string, boolean]>([
    ['the same rows as a replacement', ['replace'], PUBLISHED, false],
    ['the same row as a revision', ['revise'], file(SAME), false],
    ['a new row', ['add'], file(row(2023, { value: '23' })), true],
    ['a revised row', ['revise'], file(CHANGED), true],
    ['a corrected row', ['correct'], file(CHANGED), true],
    ['a changed row in a replacement', ['replace'], PUBLISHED.replace(SAME, CHANGED), true],
    ['a row left out of a replacement', ['replace'], PUBLISHED.replace(`${SAME}\n`, ''), true],
  ])('says whether %s changes the draft’s data', async (name, kinds, content, changes) => {
    const { indicatorId } = await published(`Says whether ${name}`);

    const { batchId } = await upload(indicatorId, content, kinds);

    const draft = (await getIndicatorDraftState(internalDb, indicatorId))?.draft;
    expect(draft).toMatchObject({ uploadBatchId: batchId, uploadChangesData: changes });
    expect(await findDraftDataTable(internalDb, indicatorId)).toMatchObject({
      dataTable: { batchId, replacesPublished: changes },
    });
  });

  it('leaves the counts of the first upload of an indicator empty', async () => {
    const { indicatorId } = await newDraft(db, 'First upload');

    const { batchId, result } = await upload(indicatorId, PUBLISHED, null);

    expect(result).toMatchObject({ ok: true, counts: null });
    expect(await batchOf(batchId)).toMatchObject({ updateKinds: null, addedCount: null });
  });
});

it('describes a row by its category and its draft’s kind of year', async () => {
  const { indicatorId, draftId } = await published('Rolling years');
  await db
    .update(indicatorVersion)
    .set({ periodsRolling: true, rollingFrequency: 'quarters' })
    .where(eq(indicatorVersion.id, draftId));

  const refused = await upload(
    indicatorId,
    [
      'area_code,period_start,period_end,value,category_type,category',
      'E08000035,2019-04-01,2020-03-31,1,Ethnic groups [4],White',
    ].join('\n'),
    ['revise'],
  );

  expect(problemsOf(refused)).toEqual([
    {
      code: 'new_rows',
      items: ['E08000035, April 2019 to March 2020, Persons, All ages, Ethnic groups [4]: White'],
      count: 1,
    },
  ]);
});

it('analyzes the records of replaced rows as internal_api', async () => {
  // The count only rises if the analyze really ran: without MAINTAIN, Postgres skips the table with
  // a warning and the statement still succeeds.
  const analyzed = async () => {
    const [table] = await db.execute<{ count: string }>(sql`
      SELECT analyze_count AS count
      FROM pg_stat_user_tables WHERE relid = 'public.observation_superseded'::regclass`);
    return Number(table?.count);
  };
  const before = await analyzed();

  await analyzeObservations(internalDb);

  expect(await analyzed()).toBeGreaterThan(before);
});

describe("an update's data table that a reviewer asked for revisions to", () => {
  /** An update of data two uploads make up, sent back with its data table flagged. */
  async function flaggedUpdate(name: string) {
    const { indicatorId, draftId } = await completePublished(name);
    const revision = await upload(
      indicatorId,
      file(row(2020, { value: '20.5', denominator: '200' }), row(2023, { value: '23' })),
      ['add', 'revise'],
    );
    await confirmUpload(indicatorId, revision.batchId);
    await publish(draftId);
    const versionId = await openUpdate(indicatorId);
    const shown = await answerUpdate(db, { indicatorId, versionId }, { polarity: 'no-polarity' });
    expect(await submitIndicator(db, indicatorId, shown, AS_ACTOR)).toEqual({ ok: true });
    expect(
      await decideUpdate(
        db,
        indicatorId,
        {
          submissionNumber: 1,
          decision: 'request_revisions',
          clarificationRequest: null,
          flags: [{ task: 'data-table', notes: 'Check the 2020 value' }],
        },
        AS_ADMIN,
      ),
    ).toEqual({ ok: true });
    return { indicatorId, versionId, batchId: revision.batchId };
  }

  async function dataTableOf(indicatorId: string) {
    const found = await findDraftDataTable(internalDb, indicatorId);
    if (!found.found || found.dataTable === null) throw new Error('expected a data table');
    return found.dataTable;
  }

  const valuesOf = async (
    table: Awaited<ReturnType<typeof dataTableOf>>,
    { page = 1, rowsPerPage = 10, filterIds = [] as string[] } = {},
  ) => {
    const read = await readDataTablePage(internalDb, table, { page, rowsPerPage, filterIds });
    return { count: read.matchingRowCount, values: read.rows.map(({ value }) => value) };
  };

  it('shows every published row once, with those a later upload replaced left out', async () => {
    const { indicatorId, batchId } = await flaggedUpdate('Flagged rows');

    const table = await dataTableOf(indicatorId);

    expect(table).toMatchObject({
      batchId,
      rowCount: 4,
      isPublishedData: true,
      isFlagged: true,
      changes: null,
    });
    expect(await valuesOf(table)).toEqual({ count: 4, values: [20.5, 21, 22, 23] });
    expect(await valuesOf(table, { rowsPerPage: 3, page: 2 })).toEqual({ count: 4, values: [23] });
  });

  it('lists and filters by the values of every published row, but not a replaced one', async () => {
    const { indicatorId } = await flaggedUpdate('Flagged filters');
    const table = await dataTableOf(indicatorId);

    const [listed] = await listDataTableValues(internalDb, table, { column: 'value', search: '' });

    expect(listed?.values.map(({ label }) => label)).toEqual(['23', '22', '21', '20.5']);
    const filterIds = (listed?.values ?? [])
      .filter(({ label }) => label === '21' || label === '20.5')
      .map(({ id }) => id);
    expect(await valuesOf(table, { filterIds })).toEqual({ count: 2, values: [20.5, 21] });
  });

  it('can be confirmed without another upload, and the update submitted again', async () => {
    const { indicatorId, versionId, batchId } = await flaggedUpdate('Flagged then confirmed');
    await db
      .update(indicatorVersionSubmission)
      .set({ revisionResponse: 'The value is right.' })
      .where(eq(indicatorVersionSubmission.indicatorVersionId, versionId));
    const resubmit = async () =>
      submitIndicator(internalDb, indicatorId, await draftUpdatedAt(db, versionId), AS_ACTOR);
    expect(await resubmit()).toMatchObject({ ok: false });

    await confirmUpload(indicatorId, batchId);

    expect(await dataTableOf(indicatorId)).toMatchObject({
      isPublishedData: true,
      isFlagged: false,
    });
    expect(await resubmit()).toEqual({ ok: true });
  });
});

describe('the History entry of a submitted update', () => {
  it.each([
    {
      name: 'every kind of change to part of the data',
      kinds: ['add', 'revise', 'correct'],
      rows: [
        row(2020, { value: '20.5', denominator: '200', change: 'revised' }),
        row(2021, { value: '21.5', denominator: '210', note: NOTE, change: 'corrected' }),
        row(2023, { value: '23' }),
        row(2024, { value: '24' }),
      ],
      parts: [
        { kind: 'data_values_added', count: 2 },
        { kind: 'data_values_revised', count: 1 },
        { kind: 'data_values_corrected', count: 1 },
      ],
    },
    {
      name: 'a replacement',
      kinds: ['replace'],
      rows: [row(2020, { value: '20.5', denominator: '200' }), row(2023, { value: '23' })],
      parts: [
        { kind: 'data_values_replaced', count: 1 },
        { kind: 'data_values_added', count: 1 },
        { kind: 'data_values_removed', count: 2 },
      ],
    },
  ] as const)('counts the data values changed by $name', async ({ name, kinds, rows, parts }) => {
    const { indicatorId, draftId } = await completePublished(`History of ${name}`);
    const { batchId } = await upload(indicatorId, file(...rows), [...kinds]);
    await confirmUpload(indicatorId, batchId);
    const shown = await answerUpdate(db, { indicatorId, versionId: draftId }, {});

    expect(await submitIndicator(internalDb, indicatorId, shown, AS_ACTOR)).toEqual({ ok: true });

    const history = await findIndicatorHistory(internalDb, indicatorId);
    if (history === undefined) throw new Error('expected a history');
    expect(historyEntries(history)[0]).toMatchObject({
      changes: expect.arrayContaining([{ task: 'data-table', parts }]),
    });
  });
});
