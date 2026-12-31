export type BrowseScope = 'topic' | 'framework';
export type ListingScope = BrowseScope | 'geography';
export interface PinnedScope {
  type: BrowseScope;
  filterSlug: string;
}

export function scopeParam(scope: BrowseScope) {
  return scope === 'topic' ? 't' : 'fw';
}

export function scopePath(scope: BrowseScope) {
  return scope === 'topic' ? '/topics' : '/frameworks-and-programmes';
}

export function scopeApiPath(scope: BrowseScope) {
  return scope === 'topic' ? '/api/topics' : '/api/frameworks';
}

/** A title as it reads mid-sentence. Framework titles are proper nouns, so they keep capitals. */
export function scopeTitleInSentence(scope: BrowseScope, title: string) {
  return scope === 'topic' ? title.toLowerCase() : title;
}

/** Only a single topic has a defined subtopic order. */
export function scopeAllowsSort(scope: ListingScope, sort: string) {
  return scope === 'topic' || !sort.startsWith('subtopic-');
}

export function defaultSort(scope: ListingScope) {
  return scope === 'topic' ? 'subtopic-asc' : 'name-asc';
}

interface ScopeWording {
  breadcrumb: string;
  heading: string;
  intro?: string;
  searchLabel: string;
  singular: string;
  plural: string;
  noMatches: string;
  noneAvailable: string;
}

export const SCOPE_WORDING: Record<BrowseScope, ScopeWording> = {
  topic: {
    breadcrumb: 'Topics',
    heading: 'Public health topics',
    searchLabel: 'Search for topics',
    singular: 'topic',
    plural: 'topics',
    noMatches: 'No topics match your search.',
    noneAvailable: 'No topics are available.',
  },
  framework: {
    breadcrumb: 'Frameworks and programmes',
    heading: 'Frameworks and programmes',
    intro: 'Indicators grouped by the national frameworks and programmes they are used to monitor.',
    searchLabel: 'Search for frameworks and programmes',
    singular: 'framework or programme',
    plural: 'frameworks and programmes',
    noMatches: 'No frameworks or programmes match your search.',
    noneAvailable: 'No frameworks or programmes are available.',
  },
};
