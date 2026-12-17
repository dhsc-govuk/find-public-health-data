export { indicatorPageDetailSchema } from '@fphd/public-api-features/contract';
export { ContactRoute } from './contact/route.tsx';
export { FrameworksRoute } from './framework/list-route.tsx';
export { FrameworkRoute } from './framework/route.tsx';
export { PublicHomePage } from './home/page.tsx';
export { HomeRoute } from './home/route.tsx';
export { type IndicatorLinks, IndicatorLinksContext } from './indicator/links.ts';
export type {
  AreaSummary,
  IndicatorAreaData,
  IndicatorDetail,
  IndicatorObservation,
  IndicatorSelection,
  IndicatorSummary,
  SelectedIndicator,
} from './indicator/loader.ts';
export { indicatorPageContext } from './indicator/page-context.ts';
export { IndicatorRoute } from './indicator/route.tsx';
export { loadIndicatorPage } from './indicator/single-loader.ts';
export { SingleIndicatorPage } from './indicator/single-page.tsx';
export { createSearchRoute, SearchRoute } from './search/route.tsx';
export { TopicsRoute } from './topic/list-route.tsx';
export type { TopicDetail, TopicSummary } from './topic/loader.ts';
export { TopicPage } from './topic/page.tsx';
export { TopicsPage } from './topic/pages.tsx';
export { TopicRoute } from './topic/route.tsx';
