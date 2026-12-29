import { MAX_INDICATOR_QUERY_LENGTH, queryText } from '@fphd/public-api-features/contract';
import { CardList, searchPattern } from '@fphd/ui';
import { type BrowseScope, scopePath } from '../browse-scope.ts';
import type { TopicSummary } from './loader.ts';

export type BrowseSummary = Pick<TopicSummary, 'slug' | 'title' | 'description'>;

export function matchingTopics(topics: BrowseSummary[], query: string) {
  const pattern = searchPattern(queryText(query, MAX_INDICATOR_QUERY_LENGTH));
  return pattern
    ? topics.filter((topic) => pattern.test(topic.title) || pattern.test(topic.description))
    : topics;
}

export function TopicResults({
  topics,
  query,
  columns = 'one',
  headingLevel = 3,
  scope = 'topic',
}: {
  topics: BrowseSummary[];
  query: string;
  columns?: 'one' | 'three';
  headingLevel?: 2 | 3;
  scope?: BrowseScope;
}) {
  return (
    <CardList
      columns={columns}
      headingLevel={headingLevel}
      searchTerm={queryText(query, MAX_INDICATOR_QUERY_LENGTH)}
      items={topics.map((topic) => ({
        description: topic.description,
        href: `${scopePath(scope)}/${topic.slug}`,
        title: topic.title,
      }))}
    />
  );
}
