import type {
  AreaLookup,
  IndicatorAreaData,
  IndicatorObservation,
} from '@fphd/public-api-features/contract';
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
 * - each indicator's first and last years of data, from `years`
 *
 * A row's area type is that of the first display group listing the area, or `regions`.
 */
export function v0Stubs(
  byIndicator: Readonly<Record<number, AreaDataFor>>,
  areaGroups: Readonly<Record<number, AreaGroups>> = {},
  years: Readonly<Record<number, readonly [number, number]>> = {},
): FakeApiStubs {
  const values = new Map<string, Map<string, Breakdown>>();
  const notes = new Map<string, string>();
  // Each deprivation scheme's deciles by number, named as the scheme's type.
  const deprivationSchemes = new Map<string, Map<number, string>>();
  // The names of the areas `/v0/data` was asked for, which `/v0/areas` gives back.
  const areaNames = new Map<string, string>();

  const groupTypeOf = (group: string) => DISPLAY_GROUP_AREA_TYPES[group]?.[0] ?? slugify(group);
  const typeNames = new Map<string, string>();
  const typeOf = (shortId: number, code: string) => {
    const group = (areaGroups[shortId] ?? []).find(({ areas }) =>
      areas.some((area) => area.code === code),
    )?.displayGroup;
    if (group === undefined) return 'regions';
    typeNames.set(groupTypeOf(group), group);
    return groupTypeOf(group);
  };

  const rowsOf = (shortId: number, area: IndicatorAreaData, call: FakeApiCall): V0DataRow[] => {
    const from = query(call).get('from');
    const to = query(call).get('to');
    return area.observations
      .filter(
        ({ toDate }) =>
          (from === null || toDate >= from) && (to === null || toDate.slice(0, 4) <= to),
      )
      .map((observation) => {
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
            type: typeOf(shortId, area.areaCode),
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
  };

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
      return failure ?? { data: areas.flatMap((area) => rowsOf(shortId, area, call)) };
    },
    'GET /v0/area-types': (call) => ({
      data: listParam(call, 'slug').map((slug) => ({
        slug,
        name: typeNames.get(slug) ?? slug,
        hierarchy: null,
        parentTypes: [],
      })),
    }),
    'GET /v0/areas': (call) => {
      const params = query(call);
      const areaType = params.get('area_type');
      const ref = ({ code, name }: { code: string; name: string }, type = 'regions') => ({
        code,
        name,
        type,
        validFrom: null,
        validTo: null,
      });
      const summary = (area: AreaGroups[number]['areas'][number]) => ({
        ...ref(area, areaType ?? 'regions'),
        parents: area.parent ? [ref(area.parent)] : [],
      });
      if (areaType === null) {
        return {
          data: listParam(call, 'area').flatMap((code) => {
            const name = areaNames.get(code);
            return name === undefined ? [] : [summary({ code, name })];
          }),
        };
      }
      const group = DISPLAY_GROUP_OF[areaType];
      return {
        data: (areaGroups[Number(params.get('indicator'))] ?? [])
          .filter(({ displayGroup }) => displayGroup === group)
          .flatMap(({ areas }) => areas)
          .map(summary),
      };
    },
    'GET /v0/dimensions': (call) => {
      const dimensions: Record<string, () => FakeApiAnswer> = {
        deprivation: () => ({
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
        sex: () => dimension('Sex', 'Sex'),
        age: () => dimension('Age', 'Age'),
        ...Object.fromEntries(
          CUSTOM_TYPES.map((type) => [slugify(type), () => dimension(slugify(type), type)]),
        ),
      };
      return {
        data: listParam(call, 'slug').flatMap((slug) => dimensions[slug]?.() ?? []),
      };
    },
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
          periods: periodsOf(years[Number(shortId)]),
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

/** An area as the interim lookup gives it, with the statistical region it is in, if any. */
export type LookedUpArea = Pick<AreaLookup, 'code' | 'name' | 'areaType' | 'displayGroup'> & {
  region?: { code: string; name: string } | null;
};

function v0TypeOf({ areaType, displayGroup }: LookedUpArea): string {
  return (displayGroup && DISPLAY_GROUP_AREA_TYPES[displayGroup]?.[0]) ?? slugify(areaType);
}

/**
 * `stubs`, with `/v0/areas?area=` and `/v0/area-types?slug=` also answering for the areas `areas`
 * gives, stated as the interim lookup gives them. A code it gives none for goes to `stubs`.
 */
export function withAreasByCode(
  stubs: FakeApiStubs,
  areas: (code: string) => LookedUpArea | undefined,
): FakeApiStubs {
  const typeNames = new Map<string, string>();
  const ref = (code: string, name: string, type: string) => ({
    code,
    name,
    type,
    validFrom: null,
    validTo: null,
  });
  const fallback = stubs['GET /v0/areas'];
  return {
    ...stubs,
    'GET /v0/areas': (call) => {
      if (query(call).has('area_type') || !query(call).has('area')) {
        if (typeof fallback === 'function') return fallback(call);
        if (fallback !== undefined) return fallback;
        throw new Error(`No stub answers ${call.path}`);
      }
      const known = listParam(call, 'area').flatMap((code) => {
        const area = areas(code);
        if (area === undefined) return [];
        const type = v0TypeOf(area);
        typeNames.set(type, area.areaType);
        const { region } = area;
        return [
          {
            ...ref(code, area.name, type),
            parents: region ? [ref(region.code, region.name, 'regions')] : [],
          },
        ];
      });
      const others = listParam(call, 'area').filter((code) => areas(code) === undefined);
      const rest =
        others.length === 0 || fallback === undefined
          ? []
          : (
              (typeof fallback === 'function'
                ? fallback({ ...call, path: `/v0/areas?area=${others.join(',')}` })
                : fallback) as { data: unknown[] }
            ).data;
      return { data: [...known, ...rest] };
    },
    'GET /v0/area-types': (call) => ({
      data: listParam(call, 'slug').map((slug) => ({
        slug,
        name: typeNames.get(slug) ?? slug,
        hierarchy: null,
        parentTypes: [],
      })),
    }),
  };
}

/** Each interim lookup row's area, with its region from `regionByCode`. */
export function lookedUpAreas(
  lookup: readonly LookedUpArea[],
  regionByCode: Readonly<Record<string, { code: string; name: string }>> = {},
): (code: string) => LookedUpArea | undefined {
  const byCode = new Map(lookup.map((area) => [area.code, area]));
  return (code) => {
    const area = byCode.get(code);
    return area && { ...area, region: regionByCode[code] ?? null };
  };
}

/**
 * `stubs`, with `/v0/areas?area=` and `/v0/area-types?slug=` answering as `stubs` answers the
 * interim area lookup and statistical region parents, so a test can keep stating areas that way.
 */
export function withAreasFromLookup(stubs: FakeApiStubs): FakeApiStubs {
  const rows = <T>(key: `GET /${string}`, path: string): T[] => {
    const stub = stubs[key];
    const answer = typeof stub === 'function' ? stub({ method: 'GET', path }) : stub;
    return Array.isArray(answer) ? (answer as T[]) : [];
  };
  return withAreasByCode(stubs, (code) => {
    const query = `areaCode=${encodeURIComponent(code)}`;
    const area = rows<LookedUpArea>('GET /api/areas/lookup', `/api/areas/lookup?${query}`).find(
      (row) => row.code === code,
    );
    if (area === undefined) return undefined;
    const parent = rows<{ code: string; parentCode: string; parentName: string }>(
      'GET /api/areas/parents',
      `/api/areas/parents?${query}&parentType=${encodeURIComponent('Regions (statistical)')}`,
    ).find((row) => row.code === code);
    return {
      ...area,
      region: parent ? { code: parent.parentCode, name: parent.parentName } : null,
    };
  });
}

function periodsOf(years: readonly [number, number] | undefined) {
  if (years === undefined) return { count: 0, earliest: null, latest: null };
  const [first, last] = years;
  return {
    count: last - first + 1,
    earliest: { fromDate: `${first}-01-01`, toDate: `${first}-12-31` },
    latest: { fromDate: `${last}-01-01`, toDate: `${last}-12-31` },
  };
}
