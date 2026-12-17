import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import { parse } from 'csv-parse/sync';

/** When an area's code came into use and ended, both inclusive. */
export interface CodeValidity {
  from: string;
  /** Null while the code is live. */
  to: string | null;
}

/**
 * An ONS Code History Database date, `dd/mm/yyyy` with an optional `hh:mm` or `hh:mm:ss`, as an
 * ISO date, or null for a blank one. Any other value, or a day the calendar doesn't have, stops
 * the export, as reading it as blank would make an ended code live.
 */
function isoDate(value: string, column: string, code: string): string | null {
  if (value.trim() === '') return null;
  const match = /^(\d{2})\/(\d{2})\/(\d{4})(?: (\d{2}:\d{2}(?::\d{2})?))?$/.exec(value.trim());
  const iso = match && `${match[3]}-${match[2]}-${match[1]}`;
  const time = iso ? Date.parse(`${iso}T${match?.[4] ?? '00:00'}Z`) : Number.NaN;
  // A day past the month's end, or 24:00, rolls over into the next day, so it doesn't read back
  // the same. A time such as 99:99 doesn't parse at all.
  if (!iso || Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== iso) {
    throw new Error(`${code}'s ${column} is '${value}', not a dd/mm/yyyy date`);
  }
  return iso;
}

/**
 * Each GSS code's validity from the ONS Code History Database's `ChangeHistory.csv`. A code with
 * several rows runs from its earliest operative date, and ends at its latest termination date
 * unless one of its rows is still live.
 */
export function parseCodeHistory(text: string): Map<string, CodeValidity> {
  const rows: Record<string, string>[] = parse(text, { columns: true, bom: true });
  const [first] = rows;
  for (const column of ['GEOGCD', 'OPER_DATE', 'TERM_DATE']) {
    if (first !== undefined && !(column in first)) {
      throw new Error(`The code history has no ${column} column`);
    }
  }
  const validity = new Map<string, CodeValidity>();

  for (const row of rows) {
    const code = row.GEOGCD ?? '';
    if (code === '') continue;
    const from = isoDate(row.OPER_DATE ?? '', 'OPER_DATE', code);
    if (from === null) continue;
    const to = isoDate(row.TERM_DATE ?? '', 'TERM_DATE', code);
    const existing = validity.get(code);

    if (existing === undefined) {
      validity.set(code, { from, to });
      continue;
    }
    validity.set(code, {
      // biome-ignore lint/complexity/useMathMinMax: ISO date strings, which Math.min would make NaN.
      from: from < existing.from ? from : existing.from,
      // biome-ignore lint/complexity/useMathMinMax: ISO date strings, which Math.min would make NaN.
      to: existing.to === null || to === null ? null : to > existing.to ? to : existing.to,
    });
  }

  if (validity.size === 0) throw new Error('The code history holds no codes');
  return validity;
}

/** The parsed file, and its digest for the export's manifest. */
export async function readCodeHistory(
  path: string,
): Promise<{ validity: Map<string, CodeValidity>; sha256: string }> {
  const bytes = await readFile(path);
  // Names hold Welsh characters in more than one encoding. Codes and dates are ASCII, so reading
  // the bytes as Latin-1 can't fail and leaves both intact. A UTF-8 byte order mark would be read
  // as three letters, hiding the first column's name, so it is dropped first.
  const utf8Bom = bytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]));
  return {
    validity: parseCodeHistory((utf8Bom ? bytes.subarray(3) : bytes).toString('latin1')),
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}
