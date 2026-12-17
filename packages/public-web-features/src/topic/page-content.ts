import type { TopicDetail } from '@fphd/public-api-features/contract';
import { type MarkdownHtml, renderMarkdown } from '@fphd/ui/markdown';

/** A topic's page content as its page shows it, each field null when it has none. */
export interface TopicPageContent {
  /** The Overview tab's introduction: the topic's overview summary. */
  summary: MarkdownHtml | null;
  officialStatistics: MarkdownHtml | null;
  reports: MarkdownHtml | null;
  regionalAndLocal: MarkdownHtml | null;
  otherInformation: MarkdownHtml | null;
}

function rendered(text: string | null | undefined): MarkdownHtml | null {
  return text ? renderMarkdown(text) : null;
}

/** The topic's page content, rendered from Markdown here, in the loader, on the server. */
export function topicPageContent({
  description,
  content,
}: Pick<TopicDetail, 'description'> & Partial<Pick<TopicDetail, 'content'>>): TopicPageContent {
  return {
    summary: rendered(description),
    officialStatistics: rendered(content?.officialStatistics),
    reports: rendered(content?.reports),
    regionalAndLocal: rendered(content?.regionalAndLocal),
    otherInformation: rendered(content?.otherInformation),
  };
}
