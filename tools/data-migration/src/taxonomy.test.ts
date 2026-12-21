import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { taxonomyRelationships } from './taxonomy.ts';

const data = (name: string) =>
  JSON.parse(
    readFileSync(
      new URL(`../../../packages/db-operations/data/${name}.json`, import.meta.url),
      'utf8',
    ),
  );
const source = data('taxonomy-v2');
const replacements = data('taxonomy-v3-placements');
const topics = data('topics');
const subtopics = data('subtopics');
const classifications = data('classifications');
const build = (input = source, selection?: number[], replaced = replacements) =>
  taxonomyRelationships(input, replaced, topics, subtopics, classifications, selection);

const idOfTopic = (title: string) =>
  topics.find((topic: { title: string }) => topic.title === title).id;
const idOfSubtopic = (topic: string, title: string) =>
  subtopics.find(
    (subtopic: { topicId: string; title: string }) =>
      subtopic.topicId === idOfTopic(topic) && subtopic.title === title,
  ).id;
const nameOfClassification = (id: string) =>
  classifications.find((classification: { id: string }) => classification.id === id).name;

describe('the V2 workbook assignments', () => {
  it('reproduces the committed relationships without inferring memberships', () => {
    const file = build();
    expect(file).toEqual(data('published-indicator-topics'));
    expect(file.indicators).toHaveLength(898);
    expect(file.areaContextIndicators).toHaveLength(15);
    expect(topics).toHaveLength(27);
    expect(subtopics).toHaveLength(96);
    expect(classifications).toHaveLength(24);
  });

  it('keeps two mortality subtopics for indicator 108 under one topic', () => {
    const file = build(source, [108]);
    expect(file.indicatorTopics).toEqual([
      { fingertipsId: 108, topicId: idOfTopic('Mortality and life expectancy') },
    ]);
    expect(file.indicatorSubtopics).toHaveLength(2);
  });

  it('leaves population indicators explicitly untagged as area context', () => {
    expect(build(source, [92708])).toMatchObject({
      indicators: [92708],
      areaContextIndicators: [92708],
      indicatorTopics: [],
      indicatorSubtopics: [],
      indicatorClassifications: [],
    });
  });

  it('does not manufacture a placement for an indicator excluded from the workbook', () => {
    expect(() => build(source, [359])).toThrow('Indicators absent from the in-scope taxonomy: 359');
  });

  it('keeps the explicitly selected cancer dataset under Cancer with no subtopic', () => {
    const file = build(source, [276]);
    const topicId = idOfTopic('Cancer');
    expect(file).toMatchObject({
      indicators: [276],
      areaContextIndicators: [],
      indicatorTopics: [{ fingertipsId: 276, topicId }],
      indicatorSubtopics: [],
      indicatorClassifications: [],
    });
    expect(build().indicators).toContain(276);
    expect(build().indicatorTopics).toContainEqual(file.indicatorTopics[0]);
  });

  it('rejects an override that duplicates a workbook indicator', () => {
    const changed = structuredClone(source);
    changed.overrides[0].fingertipsId = 108;
    expect(() => build(changed)).toThrow('Taxonomy contains duplicate indicator ids');
  });

  it('rejects an unknown subtopic', () => {
    const changed = structuredClone(source);
    const indicator = changed.indicators.find(
      ({ fingertipsId }: { fingertipsId: number }) => fingertipsId === 108,
    );
    indicator.placements[1].subtopic = 'Unreviewed guess';
    expect(() => build(changed, [108])).toThrow('Unknown taxonomy subtopic');
  });

  it('rejects a topic-level placement under a topic that has subtopics', () => {
    const changed = structuredClone(source);
    const indicator = changed.indicators.find(
      ({ fingertipsId }: { fingertipsId: number }) => fingertipsId === 108,
    );
    indicator.placements[1].subtopic = 'Mortality and life expectancy';
    expect(() => build(changed, [108])).toThrow(
      'Taxonomy topic needs a subtopic: 108: Mortality and life expectancy',
    );
  });

  it('gives every placement under a topic with subtopics one of them, but the reviewed few', () => {
    const file = build();
    const withSubtopics = new Set(subtopics.map(({ topicId }: { topicId: string }) => topicId));
    const placed = new Set(
      file.indicatorSubtopics.map(({ fingertipsId, topicId }) => `${fingertipsId}:${topicId}`),
    );
    const suicidePrevention = idOfTopic('Suicide prevention');
    const cancer = idOfTopic('Cancer');
    const allCancers = [276, 40501, 92323, 93234, 93253, 93254, 93671, 93723, 93749, 93959];
    expect(
      file.indicatorTopics.filter(
        ({ fingertipsId, topicId }) =>
          withSubtopics.has(topicId) && !placed.has(`${fingertipsId}:${topicId}`),
      ),
    ).toEqual(
      [
        ...[21001, 90813, 93239, 93768].map((fingertipsId) => ({
          fingertipsId,
          topicId: suicidePrevention,
        })),
        ...allCancers.map((fingertipsId) => ({ fingertipsId, topicId: cancer })),
      ].sort((left, right) => left.fingertipsId - right.fingertipsId),
    );
  });

  it('places the renamed heart topic, Cervical cancer under Other cancers and Lung cancer as itself', () => {
    const changed = structuredClone(source);
    const indicator = changed.indicators.find(
      ({ fingertipsId }: { fingertipsId: number }) => fingertipsId === 108,
    );
    indicator.placements = [
      { topic: 'Cancer', subtopic: 'Cervical cancer' },
      { topic: 'Cancer', subtopic: 'Lung cancer' },
      { topic: 'Heart and kidney disease', subtopic: 'Stroke' },
    ];
    const file = build(changed, [108]);
    const heart = 'Heart, kidney and cardiovascular-related diseases';
    expect(file.indicatorTopics.map(({ topicId }) => topicId)).toEqual([
      idOfTopic('Cancer'),
      idOfTopic(heart),
    ]);
    expect(file.indicatorSubtopics.map(({ subtopicId }) => subtopicId)).toEqual([
      idOfSubtopic('Cancer', 'Other cancers'),
      idOfSubtopic('Cancer', 'Lung cancer'),
      idOfSubtopic(heart, 'Stroke'),
    ]);
  });

  it('makes the health behaviour and end of life subtopics topics of their own', () => {
    const changed = structuredClone(source);
    const indicator = changed.indicators.find(
      ({ fingertipsId }: { fingertipsId: number }) => fingertipsId === 108,
    );
    indicator.placements = [
      { topic: 'Health behaviours', subtopic: 'Diet, weight and obesity' },
      { topic: 'Health behaviours', subtopic: 'Physical activity' },
      { topic: 'Health behaviours', subtopic: 'Smoking and vaping' },
      { topic: 'Mortality and life expectancy', subtopic: 'Place of death and end of life care' },
    ];
    const file = build(changed, [108]);
    expect(file.indicatorTopics.map(({ topicId }) => topicId)).toEqual([
      idOfTopic('Diet, weight, obesity and physical activity'),
      idOfTopic('Smoking and vaping'),
      idOfTopic('Palliative and end of life care'),
    ]);
    expect(file.indicatorSubtopics).toEqual([]);
  });

  it('replaces a retired mental health placement from the replacements file', () => {
    const file = build(source, [21001]);
    expect(file.indicatorTopics.map(({ topicId }) => topicId)).toEqual([
      idOfTopic('Suicide prevention'),
      idOfTopic('Injuries'),
    ]);
    expect(file.indicatorSubtopics.map(({ subtopicId }) => subtopicId)).toEqual([
      idOfSubtopic('Injuries', 'Self-harm'),
    ]);
  });

  it('refuses a retired placement the replacements file does not cover', () => {
    const replaced = structuredClone(replacements);
    replaced.placements = replaced.placements.filter(
      ({ fingertipsId }: { fingertipsId: number }) => fingertipsId !== 21001,
    );
    expect(() => build(source, [21001], replaced)).toThrow(
      'No replacement for taxonomy placement: 21001: Mental health and wellbeing > Self-harm and suicide',
    );
  });

  it('refuses a replacement for a placement the workbook does not make', () => {
    const replaced = structuredClone(replacements);
    replaced.placements[0].placement = 'Cancer > Bowel cancer';
    expect(() => build(source, [108], replaced)).toThrow(
      'Replacement for a placement the workbook lacks: 848:Cancer > Bowel cancer',
    );
  });

  it('refuses a replacement for a placement tagging framework v3 kept', () => {
    const replaced = structuredClone(replacements);
    replaced.placements.push({
      fingertipsId: 108,
      placement: 'Mortality and life expectancy > All-cause and winter mortality',
      basis: 'default',
      replacements: [{ topic: 'Cancer', subtopic: 'Other cancers' }],
    });
    expect(() => build(source, [108], replaced)).toThrow(
      'Replacement for a placement tagging framework v3 kept: 108:Mortality and life expectancy > All-cause and winter mortality',
    );
  });

  it('refuses a replacement under a subtopic the lists do not hold', () => {
    const replaced = structuredClone(replacements);
    replaced.placements[0].replacements = [
      { topic: 'Adult mental health and wellbeing', subtopic: 'Wellbeing and mood' },
    ];
    expect(() => build(source, [848], replaced)).toThrow(
      "Unknown taxonomy subtopic: Adult mental health and wellbeing > Wellbeing and mood (from Mental health and wellbeing > Adult's common mental health conditions)",
    );
  });

  it('refuses a replacement for an All cancers placement, which goes to Cancer alone', () => {
    const replaced = structuredClone(replacements);
    replaced.placements.push({
      fingertipsId: 276,
      placement: 'Cancer > All cancers',
      basis: 'prototype',
      replacements: [{ topic: 'Cancer', subtopic: 'Other cancers' }],
    });
    expect(() => build(source, [276], replaced)).toThrow(
      'Replacement for a placement that goes to its topic alone: 276:Cancer > All cancers',
    );
  });

  it('keeps dental, sensory and musculoskeletal indicators at topic level', () => {
    const levelTopics = [
      'Dental and oral health',
      'Sight and hearing',
      'Muscles, bones and joints',
    ];
    const ids = source.indicators
      .filter((indicator: { placements: { topic: string }[] }) =>
        indicator.placements.some(({ topic }) => levelTopics.includes(topic)),
      )
      .map(({ fingertipsId }: { fingertipsId: number }) => fingertipsId);
    const file = build(source, ids);
    const topicIds = new Set(levelTopics.map(idOfTopic));
    expect(
      file.indicatorTopics.filter(({ topicId }) => topicIds.has(topicId)).length,
    ).toBeGreaterThan(0);
    expect(file.indicatorSubtopics.filter(({ topicId }) => topicIds.has(topicId))).toEqual([]);
  });

  it('maps the measure types, frameworks and life stages onto the service names', () => {
    const names = build().indicatorClassifications.map(({ classificationId }) =>
      nameOfClassification(classificationId),
    );
    expect(names).toContain('Screening or testing');
    expect(names).toContain('Public Health Outcomes Framework (PHOF)');
    expect(names).toContain('Children (0 to 15 years old)');
    expect(names).not.toContain('Quality and Outcomes Framework');
  });

  it('rejects a tag the maps do not name', () => {
    const changed = structuredClone(source);
    const indicator = changed.indicators.find(
      ({ fingertipsId }: { fingertipsId: number }) => fingertipsId === 108,
    );
    indicator.programmes = ['Unreviewed programme'];
    expect(() => build(changed, [108])).toThrow(
      'Unknown taxonomy tag: framework: Unreviewed programme',
    );
  });
});
