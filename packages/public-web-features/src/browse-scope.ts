export type BrowseScope = 'topic' | 'framework';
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
