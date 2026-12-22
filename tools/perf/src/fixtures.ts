import type postgres from 'postgres';

/**
 * A draft with an uploaded data table for every current seeded area across eight years,
 * for Female and Male. Its old dates put it last on the dashboard during measurement.
 * The fixture is deleted afterwards.
 */
export const DATA_TABLE_DRAFT = {
  indicatorId: '01a00000-0000-7000-8000-0000000f4040',
  versionId: '01a00000-0000-7000-8000-0000000f4041',
  batchId: '01a00000-0000-7000-8000-0000000f4042',
  /** The seed's 6,544 current areas, 8 years and 2 sexes. */
  rowCount: 104_704,
};

const YEARS = 8;
// Sam Taylor, the publisher the routes are requested as (FAKE_USER_IDS in @fphd/auth).
const PUBLISHER = '01a13c69-96ab-7598-9ce0-f84dbec3d5dd';

/** Creates the draft, replacing any left behind by an interrupted run. */
export async function createDataTableDraft(sql: postgres.Sql): Promise<void> {
  const { indicatorId, versionId, batchId, rowCount } = DATA_TABLE_DRAFT;
  await deleteDataTableDraft(sql);

  await sql.begin(async (tx) => {
    // Team A, Sam Taylor's, so the publisher the routes are requested as may edit it.
    await tx`
      insert into indicator (id, created_at, team_id)
      values (${indicatorId}, '2000-01-01', '01a13c69-96aa-70af-81f9-10856a4023b2')`;
    await tx`
      insert into indicator_version
        (id, indicator_id, name, slug, created_at, updated_at, created_by, updated_by)
      values (${versionId}, ${indicatorId}, 'Route budget data table', 'route-budget-data-table',
        '2000-01-01', '2000-01-01', ${PUBLISHER}, ${PUBLISHER})`;
    await tx`
      insert into upload_batch
        (id, indicator_id, indicator_version_id, original_filename, uploaded_by, uploaded_at,
         status, row_count, column_names)
      values (${batchId}, ${indicatorId}, ${versionId}, 'data.csv', ${PUBLISHER}, '2000-01-01',
        'processed', ${rowCount}, ${['area_code', 'period_start', 'period_end', 'value', 'sex']})`;
    const loaded = await tx`
      with sex as (
        select dv.id, dv.dimension_type_id
        from dimension_value dv
        join dimension_type dt on dt.id = dv.dimension_type_id
        where dt.name = 'Sex' and dv.name in ('Female', 'Male')
      ),
      inserted as (
        insert into observation (
          id, indicator_id, area_id, from_date, to_date, value, upload_batch_id, dimension_key
        )
        select uuidv7(), ${indicatorId}, a.id, make_date(2015 + y, 1, 1),
          make_date(2015 + y, 12, 31),
          (row_number() over (order by a.code, y, sex.id) % 1000) / 10.0,
          ${batchId}, lower(sex.id::text)
        from area a
        cross join generate_series(1, ${YEARS}) y
        cross join sex
        where a.is_current = true
          and exists (select 1 from observation seeded where seeded.area_id = a.id)
        returning id, dimension_key
      )
      insert into observation_dimension (observation_id, dimension_value_id, dimension_type_id)
      select inserted.id, sex.id, sex.dimension_type_id
      from inserted
      join sex on lower(sex.id::text) = inserted.dimension_key`;
    if (loaded.count !== rowCount) {
      throw new Error(`The data table fixture made ${loaded.count} rows, not ${rowCount}`);
    }
    await tx`
      update indicator_version set upload_batch_id = ${batchId} where id = ${versionId}`;
    await tx`
      insert into indicator_version_batch
        (indicator_version_id, position, upload_batch_id, indicator_id)
      values (${versionId}, 0, ${batchId}, ${indicatorId})`;
  });
}

/** Removes the draft and its rows, so a local run leaves the database as the seed made it. */
export async function deleteDataTableDraft(sql: postgres.Sql): Promise<void> {
  const { indicatorId, versionId, batchId } = DATA_TABLE_DRAFT;
  await sql.begin(async (tx) => {
    await tx`update indicator_version set upload_batch_id = null where id = ${versionId}`;
    await tx`delete from indicator_version_batch where indicator_version_id = ${versionId}`;
    await tx`delete from observation where upload_batch_id = ${batchId}`;
    await tx`delete from upload_batch where id = ${batchId}`;
    await tx`delete from indicator_version where id = ${versionId}`;
    await tx`delete from indicator where id = ${indicatorId}`;
  });
}

/** The seeded indicators whose data is split, each with the ids of the two batches added to it. */
const SPLIT_INDICATORS = [
  // Under 75 mortality rate from all causes.
  {
    shortId: 108,
    earlier: ['01a00000-0000-7000-8000-0000000f4051', '01a00000-0000-7000-8000-0000000f4052'],
  },
  // Diabetes QOF prevalence.
  {
    shortId: 241,
    earlier: ['01a00000-0000-7000-8000-0000000f4053', '01a00000-0000-7000-8000-0000000f4054'],
  },
] as const;

/**
 * Splits the published data of two seeded indicators over three batches, as two updates that each
 * added and revised rows would leave it. The older half of the periods goes to the first batch and
 * the rest, except the latest, to the second. The second also gets a copy of the latest period's
 * rows, recorded as replaced by the published batch. The public data stays as it was, and so do the
 * read models, because every published observation keeps its id.
 */
export async function splitPublishedData(sql: postgres.Sql): Promise<void> {
  await restorePublishedData(sql);
  for (const { shortId, earlier } of SPLIT_INDICATORS) {
    const [first, second] = earlier;
    await sql.begin(async (tx) => {
      const [version] = await tx<{ id: string; indicatorId: string; batchId: string }[]>`
        select v.id, v.indicator_id as "indicatorId", v.upload_batch_id as "batchId"
        from indicator i
        join current_published_version cpv on cpv.indicator_id = i.id
        join indicator_version v on v.id = cpv.id
        where i.short_id = ${shortId}`;
      if (!version) throw new Error(`The seed has no published indicator ${shortId}`);
      const { id, indicatorId, batchId } = version;

      await tx`
        insert into upload_batch
          (id, indicator_id, indicator_version_id, original_filename, uploaded_by, status)
        select unnest(${[first, second]}::uuid[]), ${indicatorId}, ${id}, 'data.csv', ${PUBLISHER},
          'processed'`;
      await tx`
        update indicator_version_batch set position = 2 where indicator_version_id = ${id}`;
      await tx`
        insert into indicator_version_batch
          (indicator_version_id, position, upload_batch_id, indicator_id)
        values (${id}, 0, ${first}, ${indicatorId}), (${id}, 1, ${second}, ${indicatorId})`;
      await tx`
        with period as (
          select to_date, percent_rank() over (order by to_date) as place
          from (select distinct to_date from observation where upload_batch_id = ${batchId}) d
        )
        update observation o
        set upload_batch_id = case when period.place < 0.5 then ${first}::uuid else ${second}::uuid end
        from period
        where o.upload_batch_id = ${batchId} and period.to_date = o.to_date and period.place < 1`;
      const replaced = await tx`
        with copied as (
          insert into observation (indicator_id, area_id, from_date, to_date, value,
            upload_batch_id, dimension_key, period_type, is_current_series)
          select indicator_id, area_id, from_date, to_date, value + 1, ${second}, dimension_key,
            period_type, is_current_series
          from observation where upload_batch_id = ${batchId}
          returning id
        )
        insert into observation_superseded (observation_id, superseded_by, change_type)
        select id, ${batchId}, 'revised' from copied`;
      if (replaced.count === 0) throw new Error(`Indicator ${shortId} has no rows to replace`);
    });
  }
}

/** Puts the split indicators' data back in one batch, so a local run leaves it as the seed did. */
export async function restorePublishedData(sql: postgres.Sql): Promise<void> {
  for (const { earlier } of SPLIT_INDICATORS) {
    await sql.begin(async (tx) => {
      await tx`
        delete from observation o using observation_superseded s
        where s.observation_id = o.id and o.upload_batch_id = any(${earlier}::uuid[])`;
      await tx`
        update observation o set upload_batch_id = v.upload_batch_id
        from upload_batch b join indicator_version v on v.id = b.indicator_version_id
        where b.id = any(${earlier}::uuid[]) and o.upload_batch_id = b.id`;
      await tx`delete from indicator_version_batch where upload_batch_id = any(${earlier}::uuid[])`;
      await tx`
        update indicator_version_batch l set position = 0
        from upload_batch b
        where b.id = any(${earlier}::uuid[]) and l.indicator_version_id = b.indicator_version_id`;
      await tx`delete from upload_batch where id = any(${earlier}::uuid[])`;
    });
  }
}
