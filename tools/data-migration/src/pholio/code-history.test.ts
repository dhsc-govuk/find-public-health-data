import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { parseCodeHistory, readCodeHistory } from './code-history.ts';

const header = 'GEOGCD,GEOGNM,OPER_DATE,TERM_DATE,STATUS\n';

describe('parseCodeHistory', () => {
  it('reads a live code and a terminated one as ISO dates', () => {
    const validity = parseCodeHistory(
      `${header}E06000063,Cumberland,01/04/2023 00:00,,live\nE10000006,Cumbria,01/01/2009 00:00,31/03/2023 00:00,terminated\n`,
    );

    expect(validity.get('E06000063')).toEqual({ from: '2023-04-01', to: null });
    expect(validity.get('E10000006')).toEqual({ from: '2009-01-01', to: '2023-03-31' });
  });

  it('takes the earliest start and, unless a row is live, the latest end', () => {
    const validity = parseCodeHistory(
      `${header}E1,A,01/04/2009 00:00,31/03/2015 00:00,terminated\nE1,A,01/04/2015 00:00,31/03/2019 00:00,terminated\nE2,B,01/04/2009 00:00,31/03/2015 00:00,terminated\nE2,B,01/04/2015 00:00,,live\n`,
    );

    expect(validity.get('E1')).toEqual({ from: '2009-04-01', to: '2019-03-31' });
    expect(validity.get('E2')).toEqual({ from: '2009-04-01', to: null });
  });

  it('stops on a date in another form, rather than reading an ended code as live', () => {
    expect(() =>
      parseCodeHistory(`${header}E10000006,Cumbria,01/01/2009 00:00,31/3/2023,terminated\n`),
    ).toThrow("E10000006's TERM_DATE is '31/3/2023', not a dd/mm/yyyy date");
    expect(() => parseCodeHistory(`${header}E10000006,Cumbria,2009-01-01,,terminated\n`)).toThrow(
      "E10000006's OPER_DATE is '2009-01-01'",
    );
  });

  it.each([
    '31/02/2023 00:00',
    '99/99/2024',
    '01/04/2023 99:99:99',
    '31/03/2023 24:00',
    '01/04/2023 00:00 and more',
  ])('stops on %s, which is no day the calendar has', (date) => {
    expect(() =>
      parseCodeHistory(`${header}E10000006,Cumbria,01/01/2009 00:00,${date},terminated\n`),
    ).toThrow("E10000006's TERM_DATE");
  });

  it('stops on a file without the columns it reads, or without codes', () => {
    expect(() => parseCodeHistory('CODE,NAME\nE1,A\n')).toThrow('no GEOGCD column');
    expect(() => parseCodeHistory(header)).toThrow('holds no codes');
  });
});

describe('readCodeHistory', () => {
  it('reads a file that starts with a UTF-8 byte order mark', async () => {
    const path = join(await mkdtemp(join(tmpdir(), 'code-history-')), 'ChangeHistory.csv');
    await writeFile(
      path,
      Buffer.concat([
        Buffer.from([0xef, 0xbb, 0xbf]),
        Buffer.from(`${header}E06000063,Cumberland,01/04/2023 00:00,,live\n`),
      ]),
    );

    const { validity } = await readCodeHistory(path);

    expect(validity.get('E06000063')).toEqual({ from: '2023-04-01', to: null });
  });
});
