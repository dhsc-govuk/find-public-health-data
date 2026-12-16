// The markdown renderer has no React, so the overview's loader renders the page content on the
// server and the client bundle never carries markdown-it.
import {
  TOPIC_CONTENT_LABELS,
  type TopicContentField,
  type TopicContentItem,
} from '@fphd/internal-api-features/contract';
import { type MarkdownHtml, renderMarkdown } from '@fphd/ui/markdown';

/** One row of the Page content tab: the field, its label, and its markdown as the page shows it. */
export interface PageContentRow {
  field: TopicContentField;
  label: string;
  /** Null when the field has no content. */
  html: MarkdownHtml | null;
}

/** The Page content tab's rows, with each field's markdown rendered here, on the server. */
export function pageContentRows(pageContent: readonly TopicContentItem[]): PageContentRow[] {
  return pageContent.map(({ field, text }) => ({
    field,
    label: TOPIC_CONTENT_LABELS[field],
    html: text === '' ? null : renderMarkdown(text),
  }));
}
