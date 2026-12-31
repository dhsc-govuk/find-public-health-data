import { describe, expect, it } from 'vitest';
import { pendingChoices } from './choices.ts';
import { EMPTY_SEARCH_STATE } from './url.ts';

const loaded = {
  ...EMPTY_SEARCH_STATE,
  q: 'mortality',
  indicatorTypes: ['outcome'],
  geoLevels: ['Regions'],
};
const choicesFor = (current: string, pending: string) =>
  pendingChoices(loaded, new URLSearchParams(current), new URLSearchParams(pending));

describe('pendingChoices', () => {
  it('takes every choice the pending address changes', () => {
    expect(
      choicesFor(
        'q=mortality&it=outcome',
        'q=+smoking+&t=cancer&it=risk&ls=adults&fw=phof&pg=women&eq=age&source=NHS&vt=Count&per=Calendar&subtopic=causes&fromYear=2015&toYear=2020&updatedWithin=3&geo=NHS+regions&ga=E1&ga=E2&ga=E1',
      ),
    ).toEqual({
      q: 'smoking',
      topics: ['cancer'],
      indicatorTypes: ['risk'],
      lifeStages: ['adults'],
      frameworks: ['phof'],
      populations: ['women'],
      inequalities: ['age'],
      sources: ['NHS'],
      valueTypes: ['Count'],
      yearTypes: ['Calendar'],
      subtopics: ['causes'],
      fromYear: '2015',
      toYear: '2020',
      updatedWithin: '3',
      geoLevels: ['NHS regions'],
      gaCodes: ['E1', 'E2'],
    });
  });

  it('drops a choice the pending address removes', () => {
    expect(choicesFor('q=mortality&it=outcome', 'sort=name-desc')).toMatchObject({
      q: '',
      indicatorTypes: [],
    });
  });

  it('keeps the loaded values the pending address leaves alone', () => {
    const current = 'q=mortality&it=outcome&vt=not-offered';
    expect(choicesFor(current, `${current}&sort=name-desc`)).toEqual(loaded);
  });

  it('leaves out the geography type a new area may not belong to', () => {
    expect(choicesFor('', 'ga=E06000052')).toMatchObject({
      gaCodes: ['E06000052'],
      geoLevels: [],
    });
  });
});
