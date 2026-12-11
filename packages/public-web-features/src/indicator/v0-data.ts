import type { IndicatorAreaData, IndicatorObservation } from '@fphd/public-api-features/contract';
import type { V0DataRow, V0Dimension } from '@fphd/public-api-features/v0/contract';

type Breakdown = IndicatorObservation['dimensions'][number];

// The scheme column of each standard dimension that has schemes, and the value column beside it.
const SCHEMED = [
  ['deprivation', 'deprivationScheme', 'deprivation'],
  ['ethnicity', 'ethnicityScheme', 'ethnicity'],
  ['socioeconomic-group', 'socioeconomicGroupScheme', 'socioeconomicGroup'],
  ['religion', 'religionScheme', 'religion'],
  ['sexuality', 'sexualityScheme', 'sexuality'],
] as const;

/** The dimensions whose names and values a client needs to read `rows`, by v0 slug. */
export function dimensionSlugsOf(rows: readonly V0DataRow[]): string[] {
  const slugs = new Set<string>();
  for (const row of rows) {
    if (row.sex !== null) slugs.add('sex');
    if (row.age !== null) slugs.add('age');
    for (const [dimension, scheme] of SCHEMED) if (row[scheme] !== null) slugs.add(dimension);
    if (row.category1Type !== null) slugs.add(row.category1Type);
  }
  return [...slugs].sort();
}

/**
 * Names each row's breakdowns as the page does, from the dimensions v0 describes. A breakdown is
 * named by its type and value, and placed among its type's values by its position in v0's list.
 */
function createBreakdownNamer(dimensions: readonly V0Dimension[], rows: readonly V0DataRow[]) {
  const bySlug = new Map(dimensions.map((dimension) => [dimension.slug, dimension]));
  // Two schemes can share a name, as two ethnic group lists do. A breakdown's type is the key the
  // page groups its values by, so where rows use both, each type also names its scheme's slug.
  const used = new Set(rows.flatMap((row) => SCHEMED.map(([, scheme]) => row[scheme])));
  const schemeNames = dimensions.flatMap(({ schemes }) =>
    schemes.filter(({ slug }) => used.has(slug)).map(({ name }) => name),
  );
  const shared = new Set(schemeNames.filter((name, i) => schemeNames.indexOf(name) !== i));

  const breakdown = (
    type: string,
    values: V0Dimension['values'],
    slug: string,
    sortOrder?: number,
  ): Breakdown | undefined => {
    const index = values.findIndex((value) => value.slug === slug);
    const value = values[index];
    if (value === undefined) return undefined;
    return {
      type,
      value: value.name,
      // Sex and age are the core breakdowns. Every other one is an inequality.
      dimensionClass: type === 'Sex' || type === 'Age' ? 'core' : 'inequality',
      sortOrder: sortOrder ?? index + 1,
      ...(value.ageFrom === undefined ? {} : { ageFrom: value.ageFrom }),
      ...(value.ageUnder === undefined || value.ageUnder === null
        ? {}
        : { ageUnder: value.ageUnder }),
    };
  };

  return (row: V0DataRow): Breakdown[] => {
    const breakdowns: (Breakdown | undefined)[] = [];
    const sex = bySlug.get('sex');
    if (row.sex !== null && sex) breakdowns.push(breakdown(sex.name, sex.values, row.sex));
    const age = bySlug.get('age');
    if (row.age !== null && age) breakdowns.push(breakdown(age.name, age.values, row.age));
    for (const [dimension, schemeColumn, valueColumn] of SCHEMED) {
      const schemeSlug = row[schemeColumn];
      const scheme = bySlug
        .get(dimension)
        ?.schemes.find((candidate) => candidate.slug === schemeSlug);
      const value = row[valueColumn];
      if (scheme === undefined || value === null) continue;
      const type = shared.has(scheme.name) ? `${scheme.name} (${scheme.slug})` : scheme.name;
      // A deprivation group's slug is its number, which is also its place: decile 1 is first.
      breakdowns.push(
        typeof value === 'number'
          ? breakdown(type, scheme.values, String(value), value)
          : breakdown(type, scheme.values, value),
      );
    }
    const custom = row.category1Type === null ? undefined : bySlug.get(row.category1Type);
    if (custom && row.category1 !== null) {
      breakdowns.push(breakdown(custom.name, custom.values, row.category1));
    }
    return breakdowns
      .filter((found) => found !== undefined)
      .sort((a, b) => a.type.localeCompare(b.type));
  };
}

/**
 * v0's rows as the page's observations, grouped by area in the order `areas` gives them. An area
 * with no rows has no observations. A cumulative row's period type names the quarter it starts,
 * as the page tells a cumulative series from the annual one that shares its dates.
 */
export function v0AreaData(
  rows: readonly V0DataRow[],
  {
    areas,
    dimensions,
    noteTexts,
  }: {
    areas: readonly { code: string; name: string }[];
    dimensions: readonly V0Dimension[];
    noteTexts: ReadonlyMap<string, string>;
  },
): IndicatorAreaData[] {
  const breakdownsOf = createBreakdownNamer(dimensions, rows);
  const byArea = Map.groupBy(rows, (row) => row.area.code);
  return areas.map(({ code, name }) => ({
    areaCode: code,
    areaName: name,
    observations: (byArea.get(code) ?? []).map((row): IndicatorObservation => {
      const noteText = row.note === null ? undefined : noteTexts.get(row.note);
      return {
        fromDate: row.fromDate,
        toDate: row.toDate,
        ...(row.cumulative ? { periodType: `cumulative-quarter-${row.fromDate}` as const } : {}),
        value: row.value,
        lowerCi95: row.lowerCi95,
        upperCi95: row.upperCi95,
        lowerCi998: row.lowerCi998,
        upperCi998: row.upperCi998,
        count: row.count ?? row.numerator,
        denominator: row.denominator,
        notes:
          row.note === null || noteText === undefined
            ? []
            : [{ text: noteText, category: row.note }],
        dimensions: breakdownsOf(row),
      };
    }),
  }));
}
