import { markdownFirstParagraph } from '@fphd/ui/markdown';

/**
 * The topics as a list shows them. A topic's description is its overview summary, written as
 * Markdown and often several paragraphs, so the list describes it by its first paragraph as plain
 * text. Done in the loader, which keeps markdown-it out of the client bundle, and the list's
 * search matches the text it shows.
 */
export function listedTopics<T extends { description: string }>(topics: readonly T[]): T[] {
  return topics.map((topic) => ({
    ...topic,
    description: markdownFirstParagraph(topic.description),
  }));
}
