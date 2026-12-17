import { formatDocumentTitle } from '@fphd/ui';
import { type MetaFunction, useLoaderData } from 'react-router';
import { loadDashboard } from './loader.ts';
import { DashboardPage, dashboardHeading } from './page.tsx';

export const loader = loadDashboard;

export const meta: MetaFunction<typeof loader> = ({ loaderData }) => [
  { title: formatDocumentTitle(dashboardHeading(loaderData)) },
];

export function DashboardRoute() {
  const {
    search,
    sorts,
    underReview,
    toReview,
    scheduled,
    awaitingDecision,
    list,
    otherList,
    teamless,
    notification,
  } = useLoaderData<typeof loader>();
  return (
    <DashboardPage
      search={search}
      sorts={sorts}
      underReview={underReview}
      toReview={toReview}
      scheduled={scheduled}
      awaitingDecision={awaitingDecision}
      list={list}
      otherList={otherList}
      teamless={teamless}
      notification={notification}
    />
  );
}

export default DashboardRoute;
