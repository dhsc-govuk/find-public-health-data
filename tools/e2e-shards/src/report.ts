import type { JSONReport, JSONReportSuite } from '@playwright/test/reporter';

import { median, type Timings } from './pack.ts';

/** One test in a Playwright JSON report, under the spec file Playwright loaded it from. */
export type ReportedTest = {
  /** Unique within the report: the project and the spec's id. */
  id: string;
  /** Project, spec file, and the test's own location and title, for messages. */
  label: string;
  /** The spec file's path under the config's rootDir, e2e/tests. */
  file: string;
  /** Time spent across every result of the test, in seconds. */
  seconds: number;
};

/**
 * Every test in the report. A test written in a shared helper is reported against the helper's
 * path, so each test is credited to the top-level file suite it sits under, which is the spec file
 * Playwright loaded and the unit the shards are made of.
 */
export function reportedTests(report: JSONReport): ReportedTest[] {
  return report.suites.flatMap((fileSuite) => testsUnder(fileSuite, fileSuite.file));
}

function testsUnder(suite: JSONReportSuite, file: string): ReportedTest[] {
  const own = suite.specs.flatMap((spec) =>
    spec.tests.map((test) => ({
      id: `${test.projectName} ${spec.id}`,
      label: `[${test.projectName}] ${file} › ${spec.file}:${spec.line} › ${spec.title}`,
      file,
      seconds: test.results.reduce((total, result) => total + result.duration, 0) / 1000,
    })),
  );
  return [...own, ...(suite.suites ?? []).flatMap((child) => testsUnder(child, file))];
}

/**
 * Each spec file's test time, to the nearest tenth of a second. Within one report a file's time is
 * the total of its tests. A file found in several reports, as when the reports come from several CI
 * runs, takes the median of its totals. Every CI job runs on its own runner, and runners differ
 * enough in speed that one run's timings make a file look heavier or lighter than it is. The shards
 * of one run never share a file, so their reports together still give each file one total. Files
 * whose tests took no time, such as those only listed, are left out, and so are setup files
 * (`*.setup.ts`): every shard runs its setup projects in full, so they are never divided between
 * shards, and adding up each shard's run of them would count them several times.
 */
export function timingsFromReports(reports: readonly JSONReport[]): Timings {
  const totalsByFile = new Map<string, number[]>();
  for (const report of reports) {
    for (const [file, seconds] of fileTotals(report)) {
      totalsByFile.set(file, [...(totalsByFile.get(file) ?? []), seconds]);
    }
  }
  return Object.fromEntries(
    [...totalsByFile]
      .map(([file, totals]) => [file, Math.round((median(totals) ?? 0) * 10) / 10] as const)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
}

/**
 * The total test time of each spec file in one report, leaving out setup files and files whose tests
 * took no time, so a report that only listed a file doesn't pull its median down.
 */
function fileTotals(report: JSONReport): [string, number][] {
  const totals = reportedTests(report)
    .filter((test) => !isSetupFile(test.file))
    .reduce(
      (sums, test) => sums.set(test.file, (sums.get(test.file) ?? 0) + test.seconds),
      new Map<string, number>(),
    );
  return [...totals].filter(([, seconds]) => seconds > 0);
}

function isSetupFile(file: string): boolean {
  return file.endsWith('.setup.ts');
}
