import type { IndicatorAreaData, IndicatorObservation } from '@fphd/public-api-features/contract';
import {
  AGE_DIMENSION_NAME,
  ENGLAND_AREA_CODE,
  SEX_DIMENSION_NAME,
} from '@fphd/utils/observation-series';
import { periodLabel } from '@fphd/utils/period-label';
import { areaTypeLabel } from './groups.ts';

export function populationIndicator(code: string) {
  const type = areaTypeLabel(code);
  return type === 'Integrated care board' || type === 'NHS region'
    ? {
        id: '337',
        title: 'GP registered population',
        people: 'people registered with a GP',
        source: 'NHS England, Patients Registered at a GP Practice',
      }
    : {
        id: '92708',
        title: 'Resident population',
        people: 'people living',
        source: 'Office for National Statistics, mid-year population estimates',
      };
}

function quinaryBand(age: IndicatorObservation['dimensions'][number]) {
  const range = age.ageFrom
    ? /^P(\d+)Y$/.exec(age.ageFrom)
    : /^(\d+)(?:-(\d+)|\+)(?: yrs)?$/.exec(age.value);
  if (!range) return null;
  const start = Number(range[1]);
  if (start % 5 !== 0) return null;
  if (age.ageFrom) {
    if (age.ageUnder && age.ageUnder !== `P${start + 5}Y`) return null;
  } else if (range[2] && Number(range[2]) !== start + 4) return null;
  const open = !age.ageUnder && !range[2];
  return { start, open };
}

function distribution(
  area: IndicatorAreaData | undefined,
  period: IndicatorObservation,
  expectedOldest?: number,
) {
  if (!area) return null;
  let total = 0;
  let oldest = -1;
  const counts = new Map<string, { Male?: number; Female?: number }>();
  for (const { fromDate, toDate, dimensions, value } of area.observations) {
    if (fromDate !== period.fromDate || toDate !== period.toDate || value === null) continue;
    if (dimensions.some(({ type }) => type !== AGE_DIMENSION_NAME && type !== SEX_DIMENSION_NAME))
      continue;
    const age = dimensions.find(({ type }) => type === AGE_DIMENSION_NAME);
    const sex = dimensions.find(({ type }) => type === SEX_DIMENSION_NAME)?.value ?? 'Persons';
    if (!age && sex === 'Persons') total = value;
    if (!age || (sex !== 'Male' && sex !== 'Female')) continue;
    const band = quinaryBand(age);
    if (!band) continue;
    oldest = Math.max(oldest, band.start);
    const key = `${band.start}:${band.open}`;
    const pair = counts.get(key) ?? {};
    pair[sex] = value;
    counts.set(key, pair);
  }
  // The summary needs a separate 65-and-over share.
  if (total <= 0 || oldest < 65) return null;
  if (expectedOldest !== undefined && oldest !== expectedOldest) return null;
  const percentage = (count: number, places = 2) => ((100 * count) / total).toFixed(places);
  const rows: { age: string; male: number; female: number; malePct: string; femalePct: string }[] =
    [];
  // A closed last band means the oldest people are missing from the distribution.
  for (let start = 0; start <= oldest; start += 5) {
    const age = start === oldest ? `${start} and over` : `${start} to ${start + 4}`;
    const { Male: male, Female: female } = counts.get(`${start}:${start === oldest}`) ?? {};
    if (male === undefined || female === undefined) return null;
    rows.push({ age, male, female, malePct: percentage(male), femalePct: percentage(female) });
  }
  const share = (start: number, end?: number) =>
    percentage(
      rows.slice(start, end).reduce((sum, row) => sum + row.male + row.female, 0),
      1,
    );
  return { rows, oldest, older: share(13), younger: share(0, 3) };
}

export function populationModel(data: IndicatorAreaData[], code: string, regionCode?: string) {
  const area = data.find((a) => a.areaCode === code);
  const latest = area?.observations.reduce<IndicatorObservation | undefined>(
    (best, point) => (!best || point.toDate > best.toDate ? point : best),
    undefined,
  );
  if (!area || !latest) return null;
  const local = distribution(area, latest);
  if (!local) return null;
  const comparator = (other?: string) =>
    data.find((a) => a.areaCode !== code && a.areaCode === other);
  const england = distribution(comparator(ENGLAND_AREA_CODE), latest, local.oldest);
  const region = comparator(regionCode);
  const regional = distribution(region, latest, local.oldest);
  const comparisons = [
    ...(regional && region
      ? [
          {
            ...regional,
            place: `the ${region.areaName} ${region.areaCode.startsWith('E40') ? 'NHS region' : 'region'}`,
          },
        ]
      : []),
    ...(england ? [{ ...england, place: 'England' }] : []),
  ];
  function compare(key: 'older' | 'younger') {
    if (!comparisons.length) return '';
    const values = comparisons.map(({ older, younger, place }) =>
      key === 'older' ? `${older}% in ${place}` : `${younger}%`,
    );
    return `, compared with ${values.join(' and ')}`;
  }
  const year = periodLabel(latest);
  const { title, people, source } = populationIndicator(code);
  return {
    name: area.areaName,
    title,
    source,
    year,
    summary: `In ${year}, ${local.older}% of ${people} in ${area.areaName} were aged 65 and over${compare('older')}. ${local.younger}% were aged under 15${compare('younger')}.`,
    hasEngland: Boolean(england),
    rows: local.rows.map((row, index) => ({
      ...row,
      englandMale: england?.rows[index]?.malePct,
      englandFemale: england?.rows[index]?.femalePct,
    })),
  };
}

export type Population = NonNullable<ReturnType<typeof populationModel>>;
