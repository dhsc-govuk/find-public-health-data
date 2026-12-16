import { index, layout, type RouteConfig, route } from '@react-router/dev/routes';

import { withRouteIds } from '../../route-ids.ts';

export default withRouteIds([
  // Every page sits under the shell layout, whose error boundary catches any error below the
  // root. The root's own boundary then sees only a failure of the root loader.
  layout('./shell.tsx', [
    index('./home.tsx'),
    route('sign-in', './sign-in.tsx'),
    route('access-denied', './access-denied.tsx'),
    route('sign-in-failed', './sign-in-failed.tsx'),
    layout('./authenticated.tsx', [
      route('search', './search.tsx'),
      route('contact', '../../../packages/public-web-features/src/contact/route.tsx'),
      route('topics', '../../../packages/public-web-features/src/topic/list-route.tsx'),
      route('topics/:slug', '../../../packages/public-web-features/src/topic/route.tsx'),
      route(
        'topics/:slug/table.csv',
        '../../../packages/public-web-features/src/topic/table-csv-route.ts',
      ),
      route(
        'indicators/search',
        '../../../packages/public-web-features/src/indicator/search-route.ts',
      ),
      route(
        'geographies',
        '../../../packages/public-web-features/src/indicator/geography-route.ts',
      ),
      route(
        'compare-areas',
        '../../../packages/public-web-features/src/indicator/compare-areas-route.ts',
      ),
      route(
        'indicator/:slug/table.csv',
        '../../../packages/public-web-features/src/indicator/table-csv-route.ts',
        { id: 'single_indicator_table_csv' },
      ),
      route(
        'indicator/:slug/all-data.csv',
        '../../../packages/public-web-features/src/indicator/all-data-csv-route.ts',
        { id: 'single_indicator_all_data_csv' },
      ),
      route('indicator/:slug', '../../../packages/public-web-features/src/indicator/route.tsx', {
        id: 'indicator_detail',
      }),
      route(
        'indicator/:slug/metadata.txt',
        '../../../packages/public-web-features/src/indicator/metadata-route.ts',
      ),
      layout('./dashboard.tsx', [
        route('dashboard', '../../../packages/internal-web-features/src/dashboard/route.tsx'),
        route(
          'dashboard/indicators/:id',
          '../../../packages/internal-web-features/src/indicator-overview/route.tsx',
        ),
        route('dashboard/indicators/:id/preview', './indicator-preview.tsx'),
        route('dashboard/indicators/:id/preview/table.csv', './indicator-preview-table-csv.ts'),
        route(
          'dashboard/indicators/:id/preview/all-data.csv',
          './indicator-preview-all-data-csv.ts',
        ),
        route('dashboard/indicators/:id/preview/metadata.txt', './indicator-preview-metadata.ts'),
        route('dashboard/indicators/:id/preview/geographies', './indicator-preview-geographies.ts'),
        route(
          'dashboard/indicators/:id/preview/compare-areas',
          './indicator-preview-compare-areas.ts',
        ),
        route(
          'dashboard/indicators/:id/preview/indicators/search',
          './indicator-preview-search.ts',
        ),
        route(
          'dashboard/indicators/:id/assign-reviewers',
          '../../../packages/internal-web-features/src/indicator-reviewer-assignment/route.tsx',
        ),
        route(
          'dashboard/indicators/:id/publication-date',
          '../../../packages/internal-web-features/src/indicator-scheduling/route.tsx',
        ),
        route(
          'dashboard/indicators/:id/update-decision',
          '../../../packages/internal-web-features/src/indicator-update-decision/decision-route.tsx',
        ),
        route(
          'dashboard/indicators/:id/update-decision/revisions',
          '../../../packages/internal-web-features/src/indicator-update-decision/revisions-route.tsx',
        ),
        route(
          'dashboard/indicators/:id/review/response-type',
          '../../../packages/internal-web-features/src/indicator-review-response/response-type-route.tsx',
        ),
        route(
          'dashboard/indicators/:id/review/date',
          '../../../packages/internal-web-features/src/indicator-review-response/date-route.tsx',
        ),
        route(
          'dashboard/indicators/:id/review/approval',
          '../../../packages/internal-web-features/src/indicator-review-response/approval-route.tsx',
        ),
        route(
          'dashboard/indicators/:id/review/update-approval',
          '../../../packages/internal-web-features/src/indicator-review-response/update-approval-route.tsx',
        ),
        route(
          'dashboard/indicators/:id/review/revisions',
          '../../../packages/internal-web-features/src/indicator-review-response/revisions-route.tsx',
        ),
      ]),
      layout('./publisher.tsx', [
        route(
          'publish/guidance',
          '../../../packages/internal-web-features/src/publisher-guidance/route.tsx',
        ),
        route(
          'publish/guidance/reference-data/:list',
          '../../../packages/internal-web-features/src/publisher-guidance/reference-data-route.ts',
        ),
        route(
          'publish/guidance/workflow-diagram/:diagram',
          '../../../packages/internal-web-features/src/publisher-guidance/workflow-diagram-route.tsx',
        ),
        route(
          'publish/indicators/new/team',
          '../../../packages/internal-web-features/src/indicator-team/route.tsx',
        ),
        route(
          'publish/indicators/new',
          '../../../packages/internal-web-features/src/indicator-name/new-route.tsx',
        ),
        route(
          'publish/indicators/:id/name',
          '../../../packages/internal-web-features/src/indicator-name/edit-route.tsx',
        ),
        route(
          'publish/indicators/:id/task-list',
          '../../../packages/internal-web-features/src/indicator-task-list/route.tsx',
        ),
        route(
          'publish/indicators/:id/revision-response',
          '../../../packages/internal-web-features/src/indicator-revision-response/route.tsx',
        ),
        route(
          'publish/indicators/:id/sample-answers',
          '../../../packages/internal-web-features/src/indicator-sample-answers/route.ts',
        ),
        route(
          'publish/indicators/:id/start-update',
          '../../../packages/internal-web-features/src/indicator-update/route.ts',
        ),
        route(
          'publish/indicators/:id/withdraw-submission',
          '../../../packages/internal-web-features/src/indicator-withdrawal/route.tsx',
        ),
        route(
          'publish/indicators/:id/discard-draft',
          '../../../packages/internal-web-features/src/indicator-discard/route.tsx',
        ),
        route(
          'publish/indicators/:id/data-table',
          '../../../packages/internal-web-features/src/indicator-data-table/upload-route.tsx',
        ),
        route(
          'publish/indicators/:id/data-table/problems',
          '../../../packages/internal-web-features/src/indicator-data-table/problems-route.tsx',
        ),
        route(
          'publish/indicators/:id/data-table/check',
          '../../../packages/internal-web-features/src/indicator-data-table/check-route.tsx',
        ),
        route(
          'publish/indicators/:id/data-table/values',
          '../../../packages/internal-web-features/src/indicator-data-table/values-route.ts',
        ),
        route(
          'publish/indicators/:id/definition-and-rationale',
          '../../../packages/internal-web-features/src/indicator-definition-and-rationale/route.tsx',
        ),
        route(
          'publish/indicators/:id/polarity',
          '../../../packages/internal-web-features/src/indicator-polarity/route.tsx',
        ),
        route(
          'publish/indicators/:id/format-and-sources',
          '../../../packages/internal-web-features/src/indicator-format-and-sources/route.tsx',
        ),
        route(
          'publish/indicators/:id/calculation',
          '../../../packages/internal-web-features/src/indicator-calculation/route.tsx',
        ),
        route(
          'publish/indicators/:id/confidence-intervals',
          '../../../packages/internal-web-features/src/indicator-confidence-intervals/route.tsx',
        ),
        route(
          'publish/indicators/:id/update-frequency',
          '../../../packages/internal-web-features/src/indicator-update-frequency/route.tsx',
        ),
        route(
          'publish/indicators/:id/period-type',
          '../../../packages/internal-web-features/src/indicator-period-type/route.tsx',
        ),
        route(
          'publish/indicators/:id/value-type-and-units',
          '../../../packages/internal-web-features/src/indicator-value-type-and-units/route.tsx',
        ),
        route(
          'publish/indicators/:id/other-notes-and-caveats',
          '../../../packages/internal-web-features/src/indicator-other-notes-and-caveats/route.tsx',
        ),
        route(
          'publish/indicators/:id/publishing-date',
          '../../../packages/internal-web-features/src/indicator-publishing-date/route.tsx',
        ),
        route(
          'publish/indicators/:id/variance-and-quality',
          '../../../packages/internal-web-features/src/indicator-variance-and-quality/route.tsx',
        ),
        route(
          'publish/indicators/:id/justifications',
          '../../../packages/internal-web-features/src/indicator-justifications/route.tsx',
        ),
        route(
          'publish/indicators/:id/other-comments',
          '../../../packages/internal-web-features/src/indicator-other-comments/route.tsx',
        ),
        route(
          'publish/indicators/:id/benchmarking',
          '../../../packages/internal-web-features/src/indicator-benchmarking/route.tsx',
        ),
        route(
          'publish/indicators/:id/sex-gender-and-ethnicity',
          '../../../packages/internal-web-features/src/indicator-sex-gender-and-ethnicity/route.tsx',
        ),
        route(
          'publish/indicators/:id/ages',
          '../../../packages/internal-web-features/src/indicator-ages/route.tsx',
        ),
        route(
          'publish/indicators/:id/tagging',
          '../../../packages/internal-web-features/src/indicator-tagging/route.tsx',
        ),
        route(
          'publish/indicators/:id/update-summary',
          '../../../packages/internal-web-features/src/indicator-update-summary/route.tsx',
        ),
        route(
          'publish/indicators/:id/qa-confirmation',
          '../../../packages/internal-web-features/src/indicator-qa-confirmation/route.tsx',
        ),
      ]),
      layout('./admin.tsx', [
        route(
          'manage/topics',
          '../../../packages/internal-web-features/src/topic-admin/list-route.tsx',
        ),
        route(
          'manage/topics/new',
          '../../../packages/internal-web-features/src/topic-admin/new-route.tsx',
        ),
        route(
          'manage/topics/:id',
          '../../../packages/internal-web-features/src/topic-admin/overview-route.tsx',
        ),
        route(
          'manage/topics/:id/rename',
          '../../../packages/internal-web-features/src/topic-admin/rename-route.tsx',
        ),
        route(
          'manage/topics/:id/retire',
          '../../../packages/internal-web-features/src/topic-admin/retire-route.tsx',
        ),
        route(
          'manage/topics/:id/unretire',
          '../../../packages/internal-web-features/src/topic-admin/unretire-route.tsx',
        ),
        route(
          'manage/topics/:id/subtopics/new',
          '../../../packages/internal-web-features/src/topic-admin/new-subtopic-route.tsx',
        ),
        route(
          'manage/topics/:id/subtopics/:subtopicId/rename',
          '../../../packages/internal-web-features/src/topic-admin/rename-subtopic-route.tsx',
        ),
        route(
          'manage/topics/:id/subtopics/:subtopicId/remove',
          '../../../packages/internal-web-features/src/topic-admin/remove-subtopic-route.tsx',
        ),
        route(
          'manage/topics/:id/indicators/tag',
          '../../../packages/internal-web-features/src/topic-admin/tag-indicators-route.tsx',
        ),
        route(
          'manage/topics/:id/indicators/:indicatorId/untag',
          '../../../packages/internal-web-features/src/topic-admin/untag-indicator-route.tsx',
        ),
        route(
          'manage/topics/:id/indicators/:indicatorId/highlight',
          '../../../packages/internal-web-features/src/topic-admin/highlight-indicator-route.tsx',
        ),
      ]),
    ]),
    route('*', '../../../packages/ui/src/not-found-route.tsx'),
  ]),
]) satisfies RouteConfig;
