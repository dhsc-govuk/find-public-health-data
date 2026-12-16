import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { parseTopicsFile } from './parse-topics-file.ts';
import { parseTopicContentFile } from './topic-content-core-data.ts';

const TOPIC_ID = '019f93b8-2b47-75d0-b03a-edb8e3fdd4b8';

function committed(file: string): unknown {
  return JSON.parse(readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf-8'));
}

describe('parseTopicContentFile', () => {
  it('accepts a topic with only some of its fields', () => {
    expect(parseTopicContentFile([{ topicId: TOPIC_ID, reports: 'A report.' }])).toEqual([
      { topicId: TOPIC_ID, reports: 'A report.' },
    ]);
  });

  it('rejects an empty field, which is left out instead', () => {
    expect(() => parseTopicContentFile([{ topicId: TOPIC_ID, reports: '' }])).toThrow(/Invalid/);
  });

  it('rejects a field longer than the edit page allows', () => {
    expect(
      parseTopicContentFile([{ topicId: TOPIC_ID, reports: 'a'.repeat(10_000) }]),
    ).toHaveLength(1);
    expect(() =>
      parseTopicContentFile([{ topicId: TOPIC_ID, reports: 'a'.repeat(10_001) }]),
    ).toThrow(/Invalid/);
  });

  it('rejects a topic id that is not a version 7 uuid', () => {
    expect(() =>
      parseTopicContentFile([{ topicId: '8b7e4a52-9c1d-4f6e-8a3b-2d5c9e7f1a04' }]),
    ).toThrow(/Invalid/);
  });

  it('rejects two records for one topic', () => {
    expect(() => parseTopicContentFile([{ topicId: TOPIC_ID }, { topicId: TOPIC_ID }])).toThrow(
      /Duplicate topic content/,
    );
  });

  it('accepts the committed file, whose every topic is in the topics file', () => {
    const topicIds = new Set(parseTopicsFile(committed('../data/topics.json')).map(({ id }) => id));
    const records = parseTopicContentFile(committed('../data/topic-content.json'));

    expect(records.length).toBeGreaterThan(0);
    expect(records.filter(({ topicId }) => !topicIds.has(topicId))).toEqual([]);
  });
});
