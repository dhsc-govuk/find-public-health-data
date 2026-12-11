import type { IndicatorAreaData, IndicatorObservation } from '@fphd/public-api-features/contract';
import type { V0DataRow, V0Dimension } from '@fphd/public-api-features/v0/contract';
import { slugify } from '@fphd/utils/slug';
import type { FakeApiAnswer, FakeApiCall, FakeApiStubs } from '@fphd/web-server/testing';

import { DISPLAY_GROUP_AREA_TYPES } from './v0-areas.ts';

type Breakdown = IndicatorObservation['dimensions'][number];

/** Each indicator's data for the areas a call names, in the shape the page reads. */
export type AreaDataFor = (
  codes: string[],
  call: FakeApiCall,
) => IndicatorAreaData[] | Exclude<FakeApiAnswer, unknown[]>;

// The display group of each v0 area type, for answering a list of one type's areas.
const DISPLAY_GROUP_OF: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(DISPLAY_GROUP_AREA_TYPES).flatMap(([group, types]) =>
    types.map((type) => [type, group]),
  ),
);

// A test's breakdowns other than sex and age, which the stubs give v0 as custom dimensions.
const CUSTOM_TYPES = ['Deprivation decile', 'Disability', 'Ethnic groups'];

function query(call: FakeApiCall): URLSearchParams {
  return new URL(call.path, 'http://api').searchParams;
}

function listParam(call: FakeApiCall, name: string): string[] {
  return (query(call).get(name) ?? '').split(',').filter((item) => item !== '');
}

/** A deprivation decile, which v0 gives as a number within a scheme rather than a custom value. */
function isDeprivation({ type }: Breakdown): boolean {
  return type.includes('deprivation deciles');
}

function valueSlug({ type, value }: Breakdown): string {
  if (type === 'Sex') return value === 'Male' ? 'm' : 'f';
  return slugify(value);
}

/** An indicator's areas by display group, as the page lists them. */
export type AreaGroups = readonly {
  displayGroup: string;
  areas: readonly { code: string; name: string; parent?: { code: string; name: string } | null }[];
}[];

/**
 * Stubs for the v0 reads the indicator page makes, so a test can state an indicator's data and
 * areas in the shapes the page reads:
 * - each indicator's `/v0/data`, from observations, with the dimensions and value notes they need
 * - each indicator's area types and `/v0/areas` lists, from its areas by display group
 */
export function v0Stubs(
  byIndicator: Readonly<Record<number, AreaDataFor>>,
  areaGroups: Readonly<Record<number, AreaGroups>> = {},
): FakeApiStubs {
  const values = new Map<string, Map<string, Breakdown>>();
  const notes = new Map<string, string>();
  // Each deprivation scheme's deciles by number, named as the scheme's type.
  const deprivationSchemes = new Map<string, Map<number, string>>();
  // The names of the areas `/v0/data` was asked for, which `/v0/areas` gives back.
  const areaNames = new Map<string, string>();

  const rowsOf = (shortId: number, area: IndicatorAreaData): V0DataRow[] =>
    area.observations.map((observation) => {
      const sex = observation.dimensions.find(({ type }) => type === 'Sex');
      const age = observation.dimensions.find(({ type }) => type === 'Age');
      const deprivation = observation.dimensions.find(isDeprivation);
      const custom = observation.dimensions.filter(
        (breakdown) =>
          breakdown.type !== 'Sex' && breakdown.type !== 'Age' && !isDeprivation(breakdown),
      );
      if (custom.length > 1 || observation.notes.length > 1) {
        throw new Error('A v0 row has one custom breakdown and one note at most');
      }
      if (deprivation) {
        const byDecile = deprivationSchemes.get(deprivation.type) ?? new Map<number, string>();
        byDecile.set(deprivation.sortOrder, deprivation.value);
        deprivationSchemes.set(deprivation.type, byDecile);
      }
      for (const breakdown of observation.dimensions) {
        if (isDeprivation(breakdown)) continue;
        const slug =
          breakdown.type === 'Sex' || breakdown.type === 'Age'
            ? breakdown.type
            : slugify(breakdown.type);
        const byValue = values.get(slug) ?? new Map<string, Breakdown>();
        byValue.set(valueSlug(breakdown), breakdown);
        values.set(slug, byValue);
      }
      const [note] = observation.notes;
      if (note) notes.set(note.category, note.text);
      const [other] = custom;
      return {
        indicator: { shortId, slug: `indicator-${shortId}`, name: `Indicator ${shortId}` },
        area: {
          code: area.areaCode,
          name: area.areaName,
          type: 'regions',
          validFrom: null,
          validTo: null,
        },
        fromDate: observation.fromDate,
        toDate: observation.toDate,
        cumulative: observation.periodType?.startsWith('cumulative-quarter-') ?? false,
        sex: sex === undefined ? null : (valueSlug(sex) as 'm' | 'f'),
        age: age === undefined ? null : valueSlug(age),
        ageFrom: age?.ageFrom ?? null,
        ageUnder: age?.ageUnder ?? null,
        deprivation: deprivation?.sortOrder ?? null,
        deprivationGroups: deprivation === undefined ? null : 10,
        deprivationScheme: deprivation === undefined ? null : slugify(deprivation.type),
        ethnicity: null,
        ethnicityScheme: null,
        socioeconomicGroup: null,
        socioeconomicGroupScheme: null,
        religion: null,
        religionScheme: null,
        sexuality: null,
        sexualityScheme: null,
        category1Type: other === undefined ? null : slugify(other.type),
        category1: other === undefined ? null : valueSlug(other),
        value: observation.value,
        lowerCi95: observation.lowerCi95,
        upperCi95: observation.upperCi95,
        lowerCi998: observation.lowerCi998,
        upperCi998: observation.upperCi998,
        count: observation.count,
        numerator: null,
        denominator: observation.denominator,
        note: note?.category ?? null,
        benchmark: { code: null },
        comparedToBenchmark: null,
      };
    });

  const areasFor = (call: FakeApiCall) => {
    const shortId = Number(query(call).get('indicator'));
    const dataFor = byIndicator[shortId];
    if (dataFor === undefined) throw new Error(`No data is stubbed for indicator ${shortId}`);
    const areas = dataFor(listParam(call, 'area'), call);
    if (!Array.isArray(areas)) return { shortId, areas: [], failure: areas };
    for (const { areaCode, areaName } of areas) areaNames.set(areaCode, areaName);
    return { shortId, areas };
  };

  const dimension = (slug: string, name: string): FakeApiAnswer => {
    const known = [...(values.get(slug) ?? new Map<string, Breakdown>())].sort(
      ([, a], [, b]) => a.sortOrder - b.sortOrder,
    );
    const answer: V0Dimension = {
      slug: slug === 'Sex' ? 'sex' : slug === 'Age' ? 'age' : slug,
      name,
      standard: slug === 'Sex' || slug === 'Age',
      hasSchemes: false,
      schemes: [],
      values: known.map(([valueSlugOf, { value, ageFrom, ageUnder }]) => ({
        slug: valueSlugOf,
        name: value,
        ...(ageFrom === undefined ? {} : { ageFrom, ageUnder: ageUnder ?? null }),
      })),
    };
    return answer;
  };

  return {
    'GET /v0/data': (call) => {
      const { shortId, areas, failure } = areasFor(call);
      return failure ?? { data: areas.flatMap((area) => rowsOf(shortId, area)) };
    },
    'GET /v0/areas': (call) => {
      const params = query(call);
      const areaType = params.get('area_type');
      const ref = ({ code, name }: { code: string; name: string }) => ({
        code,
        name,
        type: areaType ?? 'regions',
        validFrom: null,
        validTo: null,
      });
      if (areaType === null) {
        return {
          data: listParam(call, 'area').flatMap((code) => {
            const name = areaNames.get(code);
            return name === undefined ? [] : [ref({ code, name })];
          }),
        };
      }
      const groups = Object.values(areaGroups).flat();
      const indicator = params.get('indicator');
      if (indicator === null) {
        // A parent type's areas: every parent a test's areas name.
        const parents = new Map(
          groups.flatMap(({ areas }) =>
            areas.flatMap(({ parent }) => (parent ? [[parent.code, parent]] : [])),
          ),
        );
        return { data: [...parents.values()].map(ref) };
      }
      const parent = params.get('parent');
      const group = DISPLAY_GROUP_OF[areaType];
      return {
        data: (areaGroups[Number(indicator)] ?? [])
          .filter(({ displayGroup }) => displayGroup === group)
          .flatMap(({ areas }) => areas)
          .filter((area) => parent === null || area.parent?.code === parent)
          .map(ref),
      };
    },
    'GET /v0/dimensions/deprivation': () => ({
      slug: 'deprivation',
      name: 'Deprivation',
      standard: true,
      hasSchemes: true,
      schemes: [...deprivationSchemes].map(([type, deciles]) => ({
        slug: slugify(type),
        name: type,
        values: [...deciles]
          .sort(([a], [b]) => a - b)
          .map(([decile, name]) => ({ slug: String(decile), name })),
      })),
      values: [],
    }),
    'GET /v0/dimensions/sex': () => dimension('Sex', 'Sex'),
    'GET /v0/dimensions/age': () => dimension('Age', 'Age'),
    ...Object.fromEntries(
      CUSTOM_TYPES.map((type) => [
        `GET /v0/dimensions/${slugify(type)}`,
        () => dimension(slugify(type), type),
      ]),
    ),
    ...Object.fromEntries(
      [...new Set([...Object.keys(byIndicator), ...Object.keys(areaGroups)])].map((shortId) => [
        `GET /v0/indicators/${shortId}`,
        () => ({
          shortId: Number(shortId),
          slug: `indicator-${shortId}`,
          name: `Indicator ${shortId}`,
          areaTypes: (areaGroups[Number(shortId)] ?? []).flatMap(({ displayGroup, areas }) =>
            (DISPLAY_GROUP_AREA_TYPES[displayGroup] ?? []).map((slug) => ({
              slug,
              name: slug,
              areaCount: areas.length,
            })),
          ),
          valueNotes: [...notes].map(([code, text]) => ({ code, text })),
        }),
      ]),
    ),
  };
}

/** Stubs for each area's v0 detail, naming its statistical neighbours by code. */
export function v0AreaDetailStubs(
  neighbours: Readonly<Record<string, readonly string[]>>,
): FakeApiStubs {
  const ref = (code: string) => ({
    code,
    name: `Area ${code}`,
    type: 'counties-and-unitary-authorities',
    validFrom: null,
    validTo: null,
  });
  return Object.fromEntries(
    Object.entries(neighbours).map(([code, codes]) => [
      `GET /v0/areas/${code}`,
      {
        ...ref(code),
        parents: [],
        statisticalNeighbours: { model: 'NHS England peer groups (2024)', areas: codes.map(ref) },
      },
    ]),
  );
}
