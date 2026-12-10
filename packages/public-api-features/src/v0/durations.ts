import { DURATION_REFERENCE_DATES } from '@fphd/utils/age-range';

const DURATION = /^P(\d+)([YMWD])$/;

/** The date a duration in one unit, such as `P5Y`, reaches from a date. */
function after(date: string, duration: string): number {
  const [, value = '0', unit = 'D'] = DURATION.exec(duration) ?? [];
  const amount = Number(value);
  const result = new Date(`${date}T00:00:00Z`);
  if (unit === 'Y') result.setUTCFullYear(result.getUTCFullYear() + amount);
  if (unit === 'M') result.setUTCMonth(result.getUTCMonth() + amount);
  if (unit === 'W') result.setUTCDate(result.getUTCDate() + amount * 7);
  if (unit === 'D') result.setUTCDate(result.getUTCDate() + amount);
  return result.getTime();
}

/** Whether `longer` is longer than `shorter` from every reference date XML Schema uses. */
export function isLonger(longer: string, shorter: string): boolean {
  return DURATION_REFERENCE_DATES.every((date) => after(date, longer) > after(date, shorter));
}
