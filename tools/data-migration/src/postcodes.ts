import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { sha256 } from '@fphd/db-operations';
import { parse } from 'csv-parse';
import { writeGeographyFile } from './geography-files.ts';

// Our catalogue holds these boards under the codes ONS replaced in April 2023.
const CATALOGUE_ICB_CODES = new Map([
  ['E54000063', 'E54000052'],
  ['E54000064', 'E54000053'],
]);

function column(header: string[], pattern: RegExp): number {
  const matches = header.filter((name) => pattern.test(name));
  if (matches.length !== 1) throw new Error(`Expected one ONSPD column matching ${pattern}`);
  return header.findIndex((name) => pattern.test(name));
}

function columns(header: string[]) {
  return {
    postcode: column(header, /^pcds$/i),
    country: column(header, /^(?:ctry(?:\d{2}cd)?|country)$/i),
    terminated: column(header, /^doterm$/i),
    msoa: column(header, /^msoa21cd$/i),
    icb: column(header, /^icb\d{2}cd$/i),
  };
}

export async function exportPostcodes(dataDirectory: string, path: string, release: string) {
  const rows: string[] = [];
  let withoutAreas = 0;
  let fields: ReturnType<typeof columns> | undefined;
  await pipeline(
    createReadStream(path),
    parse({ bom: true, skip_empty_lines: true, trim: true }),
    async (records: AsyncIterable<string[]>) => {
      for await (const row of records) {
        if (!fields) {
          fields = columns(row);
          continue;
        }
        if (row[fields.country]?.trim() !== 'E92000001' || row[fields.terminated]?.trim()) continue;
        const postcode = row[fields.postcode]?.replaceAll(' ', '').toUpperCase();
        const msoa = row[fields.msoa]?.trim();
        const icb = row[fields.icb]?.trim();
        // ONS leaves both codes blank where it cannot place a postcode on the map.
        if (!msoa && !icb) {
          withoutAreas += 1;
          continue;
        }
        if (
          !postcode ||
          !/^[A-Z]{1,2}[0-9][A-Z0-9]?[0-9][A-Z]{2}$/.test(postcode) ||
          !msoa ||
          !icb ||
          !/^[A-Z0-9]+$/.test(msoa) ||
          !/^[A-Z0-9]+$/.test(icb)
        )
          throw new Error('Invalid live English postcode or missing or malformed area code');
        rows.push(`"${postcode}","${msoa}","${CATALOGUE_ICB_CODES.get(icb) ?? icb}"\n`);
      }
    },
  );
  if (!rows.length) throw new Error('No live English postcodes in ONSPD');
  rows.sort();
  let previous: string | undefined;
  for (const row of rows) {
    const key = row.slice(0, row.indexOf(','));
    if (previous === key) throw new Error('Duplicate live English postcode in ONSPD');
    previous = key;
  }
  const entry = await writeGeographyFile(
    join(dataDirectory, 'geography'),
    'postcode',
    `ONSPD ${release}, source sha256 ${await sha256(path)}`,
    `"postcode","msoa_code","icb_code"\n${rows.join('')}`,
    rows.length,
  );
  return { entry, withoutAreas };
}
