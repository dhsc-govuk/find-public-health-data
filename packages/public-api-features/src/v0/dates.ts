import { z } from '@fphd/config/zod';

const PARTIAL_DATE = /^(\d{4})(-(\d{2})(-(\d{2}))?)?$/;

/** Whether a year, month or day written as ISO 8601 names a day that exists. */
export function isPartialDate(value: string): boolean {
  const [, year, , month = '01', , day = '01'] = PARTIAL_DATE.exec(value) ?? [];
  if (year === undefined) return false;
  const date = new Date(`${year}-${month}-${day}T00:00:00Z`);
  return (
    Number(year) > 0 &&
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === `${year}-${month}-${day}`
  );
}

/** A date at the precision of a year, month or day. A date that doesn't exist is refused. */
export function partialDateParam(example: string) {
  return z
    .string()
    .refine(isPartialDate, { message: `must be a date that exists, such as ${example}` })
    .optional();
}

/** The first day of a year, month or day, written as ISO 8601 at any of those precisions. */
export function startOf(partialDate: string): string {
  const [year, month = '01', day = '01'] = partialDate.split('-');
  return `${year}-${month}-${day}`;
}

/** The last day of a year, month or day, written as ISO 8601 at any of those precisions. */
export function endOf(partialDate: string): string {
  const [year = '', month, day] = partialDate.split('-');
  if (day !== undefined) return partialDate;
  if (month === undefined) return `${year}-12-31`;
  const last = new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate();
  return `${year}-${month}-${String(last).padStart(2, '0')}`;
}

/** Whether a range's start is later than its end, so no period can end within it. */
export function startsAfter(from: string, to: string): boolean {
  return startOf(from) > endOf(to);
}

/** Today in UTC, as the date boundaries are taken at when none is asked for. */
export function today(): string {
  return new Date().toISOString().slice(0, 10);
}
