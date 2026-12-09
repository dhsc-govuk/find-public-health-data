import { createHash } from 'node:crypto';
import { join } from 'node:path';

import {
  assertOneCurrentArea,
  currentAreaIds,
  encodeQuotedCsv,
  type GeographyFileEntry,
  type PholioQuery,
  writeGeographyFile,
} from './geography-files.ts';
import { DERIVED_ID_TIMESTAMP_MS, uuid7 } from './uuid7.ts';

/** The 2024 NHS England peer groups (https://github.com/NHSDigital/ASC_LA_Peer_Groups). */
const NEIGHBOUR_TYPE = 15;
const NEIGHBOURS_PER_AREA = 15;
const SCHEME = 'NHS England peer groups (2024)';
const SOURCE = `L_AreaCodeNeighbourMapping, neighbour type ${NEIGHBOUR_TYPE}: NHS England peer groups (2024), upper tier local authorities`;

/**
 * The UUID tag of the neighbour ids: the highest 12-bit tag, because `prepare-baseline` numbers its
 * tables upwards from 1 and a new table would otherwise take this tag, as `indicator_grouping`
 * took 22. The core import matches neighbours on area, scheme and position, so an existing
 * database keeps its neighbour ids whatever this tag is.
 */
export const AREA_NEIGHBOUR_TAG = 4095;

interface NeighbourMapping {
  AreaCode: string;
  NeighbourAreaCode: string;
  Position: number;
}

export interface AreaNeighbour {
  code: string;
  neighbourCode: string;
  position: number;
}

/**
 * A UUIDv7 from the council's code, the scheme and the position, so a neighbour keeps its id
 * whatever else the file holds.
 */
export function areaNeighbourId(code: string, position: number): string {
  const digest = createHash('sha256').update(`${code}\0${SCHEME}\0${position}`).digest();
  const suffix = digest.readBigUInt64BE(0) & ((1n << 62n) - 1n);
  return uuid7(DERIVED_ID_TIMESTAMP_MS, AREA_NEIGHBOUR_TAG, suffix);
}

/**
 * Each council's ranked peer group from `L_AreaCodeNeighbourMapping`, in code and then position
 * order. Pholio holds a peer group only for the councils the NHS England model ranks, so City of
 * London and the Isles of Scilly have none. A peer group that isn't 15 distinct neighbours ranked
 * 1 to 15 stops the export rather than writing part of it.
 */
export async function neighbourRows(query: PholioQuery): Promise<AreaNeighbour[]> {
  const mappings = await query<NeighbourMapping>(
    `SELECT AreaCode, NeighbourAreaCode, Position FROM dbo.L_AreaCodeNeighbourMapping WHERE NeighbourTypeId = ${NEIGHBOUR_TYPE}`,
  );
  const groups = new Map<string, NeighbourMapping[]>();
  for (const mapping of mappings) {
    groups.set(mapping.AreaCode, [...(groups.get(mapping.AreaCode) ?? []), mapping]);
  }
  const rows: AreaNeighbour[] = [];
  for (const code of [...groups.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
    const neighbours = [...(groups.get(code) ?? [])].sort((a, b) => a.Position - b.Position);
    const ranked = neighbours.every(({ Position }, index) => Position === index + 1);
    if (
      neighbours.length !== NEIGHBOURS_PER_AREA ||
      !ranked ||
      new Set(neighbours.map(({ NeighbourAreaCode }) => NeighbourAreaCode)).size !==
        NEIGHBOURS_PER_AREA
    ) {
      throw new Error(`Expected ${NEIGHBOURS_PER_AREA} ranked neighbours for ${code}`);
    }
    if (neighbours.some(({ NeighbourAreaCode }) => NeighbourAreaCode === code)) {
      throw new Error(`Council cannot be its own neighbour: ${code}`);
    }
    rows.push(
      ...neighbours.map(({ NeighbourAreaCode, Position }) => ({
        code,
        neighbourCode: NeighbourAreaCode,
        position: Position,
      })),
    );
  }
  if (rows.length === 0)
    throw new Error(`No neighbour type ${NEIGHBOUR_TYPE} peer groups in Pholio`);
  return rows;
}

/** The file's CSV, naming each council and neighbour by the id of its current area. */
export function areaNeighbourCsv(
  rows: readonly AreaNeighbour[],
  areaIds: ReadonlyMap<string, readonly string[]>,
): string {
  assertOneCurrentArea(
    rows.flatMap(({ code, neighbourCode }) => [code, neighbourCode]),
    areaIds,
  );
  return encodeQuotedCsv([
    ['id', 'area_id', 'neighbour_area_id', 'scheme', 'position'],
    ...rows.map(({ code, neighbourCode, position }) => [
      areaNeighbourId(code, position),
      areaIds.get(code)?.[0] ?? '',
      areaIds.get(neighbourCode)?.[0] ?? '',
      SCHEME,
      position,
    ]),
  ]);
}

/**
 * Rebuilds `area_neighbour.csv.gz` from Pholio and records it in the geography manifest. Rows
 * reference the current area of each code in `area.csv.gz`, so run it again after that file
 * changes.
 */
export async function exportAreaNeighbours(
  dataDirectory: string,
  query: PholioQuery,
  source: string,
): Promise<GeographyFileEntry & { written: boolean; areas: number }> {
  const geography = join(dataDirectory, 'geography');
  const areaIds = await currentAreaIds(geography);
  const rows = await neighbourRows(query);
  const csv = areaNeighbourCsv(rows, areaIds);
  const entry = await writeGeographyFile(
    geography,
    'area_neighbour',
    `${source}, ${SOURCE}`,
    csv,
    rows.length,
  );
  return { ...entry, areas: new Set(rows.map(({ code }) => code)).size };
}
