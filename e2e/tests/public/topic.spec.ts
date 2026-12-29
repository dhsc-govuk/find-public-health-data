import { expect, test } from '@playwright/test';
import { parse } from 'csv-parse/sync';
import {
  expectNoAccessibilityViolations,
  expectUniqueLandmarkNames,
} from '../support/accessibility.ts';
import { downloadFrom } from '../support/downloads.ts';
import { openTopicPage, topicPageTests } from '../support/topic-page.ts';

test('shows a topic', async ({ page }) => {
  await page.goto('/topics/diet-weight-obesity-and-physical-activity');

  await expect(
    page.getByRole('heading', { level: 1, name: 'Diet, weight, obesity and physical activity' }),
  ).toBeVisible();
  await expect(
    page
      .locator('#topic-overview')
      .getByText('Diet, healthy weight, obesity and physical activity'),
  ).toBeVisible();
});

test('answers a topic that does not exist with the not-found page', async ({ page }) => {
  const response = await page.goto('/topics/no-such-topic');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  await expect(page).toHaveTitle(/^Page not found - /);
});

test('has no WCAG 2.2 AA violations', async ({ page }, testInfo) => {
  await page.goto('/topics/diet-weight-obesity-and-physical-activity');

  await expectNoAccessibilityViolations(page, testInfo);
});

topicPageTests();

for (const width of [1020, 375]) {
  test(`matches the highlighted card captions and spacing at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const topic of ['mortality-and-life-expectancy', 'diabetes']) {
      await openTopicPage(page, `/topics/${topic}`);
      const cards = page.locator('.fphd-topic-highlight');
      await expect(cards.first()).toBeVisible();
      // Healthy life expectancy inequality has no England value, so its card has no England
      // sparkline.
      const withEngland = cards.filter({
        hasNot: page.getByRole('link', {
          name: 'Inequality in healthy life expectancy at birth',
          exact: true,
        }),
      });
      for (const card of await withEngland.all()) {
        const endpoints = card.locator('.fphd-sparkline__endpoints');
        await expect(endpoints).toHaveCSS('margin-bottom', '5px');
        const captions = endpoints.locator(':scope > span');
        for (const caption of await captions.all()) {
          await expect(caption).toHaveCSS('line-height', '22.8px');
          await expect(caption).toHaveCSS('margin-bottom', '15px');
        }
      }
      for (const card of await cards.all()) {
        const key = card.locator('.govuk-summary-list__key').first();
        const summary = await card.locator('.govuk-summary-list').boundingBox();
        const label = await key.boundingBox();
        expect(label?.width).toBeCloseTo((summary?.width ?? 0) * 0.55, 1);
      }
      if (topic === 'diabetes') {
        const rate = cards.filter({ hasText: 'Mortality rate for deaths involving diabetes' });
        await expect(rate.locator('.fphd-sparkline__endpoints > span')).toHaveText([
          '94.4per 100,000in 2017',
          '105.0per 100,000in 2024',
        ]);
        const tag = cards.first().locator('.fphd-trend-tag');
        await expect(tag).toHaveCSS('width', '136px');
        await expect(tag).toHaveCSS('margin-bottom', '-3px');
      }
    }
  });
}

for (const javaScriptEnabled of [true, false]) {
  test.describe(`topic sorting with JavaScript ${javaScriptEnabled ? 'enabled' : 'disabled'}`, () => {
    test.use({ javaScriptEnabled });

    for (const sort of ['recently-updated', 'invalid']) {
      test(`shows the default Data sort for sort=${sort}`, async ({ page }) => {
        await page.goto(`/topics/diabetes?tab-topic=data&render=complete&sort=${sort}`);
        if (javaScriptEnabled)
          await expect(page.getByRole('tab', { name: 'Data', exact: true })).toBeVisible();
        const select = page
          .locator('#topic-data')
          .getByRole('combobox', { name: 'Sort by', exact: true });
        await expect(select).toHaveValue('subtopic-asc');
        await expect(select.locator('option[selected]')).toHaveAttribute('value', 'subtopic-asc');

        await select.selectOption('name-desc');
        if (!javaScriptEnabled)
          await page
            .locator('#topic-data')
            .getByRole('button', { name: 'Sort indicators', exact: true })
            .click();
        await expect(page).toHaveURL(/sort=name-desc/);
        await expect(select).toHaveValue('name-desc');
      });
    }
  });
}

for (const { title, query, area, note } of [
  {
    title: 'shows indicators without a trend at the bottom of the list under every trend sort',
    query: '',
    area: 'England',
    note: 'Indicators without a calculated trend appear last.',
  },
  {
    title:
      'shows indicators without a trend for the chosen area at the bottom of the list under every trend sort',
    query: '&ga=E12000007',
    area: 'London',
    note: 'Indicators without a calculated trend for London appear last.',
  },
]) {
  test(title, async ({ page }, testInfo) => {
    const expectTrendUnavailableLast = (trends: string[]) => {
      const unavailable = trends.map((trend) => trend.includes('Trend unavailable'));
      expect(unavailable).toContain(true);
      expect(unavailable).toContain(false);
      expect(unavailable).toEqual(unavailable.toSorted((a, b) => Number(a) - Number(b)));
    };
    for (const sort of ['trend-desc', 'trend-asc', 'trend-better', 'trend-worse']) {
      // Air pollution has no England figure and no trend in London; the topic's other
      // indicators have trends in both.
      await openTopicPage(
        page,
        `/topics/mortality-and-life-expectancy?tab-topic=data&sort=${sort}${query}`,
      );
      const panel = page.getByRole('tabpanel', { name: 'Data', exact: true });
      await expect(panel.getByRole('combobox', { name: 'Sort by', exact: true })).toHaveValue(sort);
      await expect(panel.getByText(/^Trend sorting uses/)).toHaveText(
        `Trend sorting uses England's headline series. ${note}`,
      );
      const table = panel.getByRole('table');
      await expect(table.getByRole('columnheader', { name: area, exact: true })).toBeVisible();
      expectTrendUnavailableLast(await table.locator('tbody tr').allInnerTexts());
      await panel.getByText('Download or share data', { exact: true }).click();
      const { text } = await downloadFrom(page, 'Download filtered data (CSV)', 'link');
      const column = `${area} trend (last 5 periods)`;
      const rows = parse(text, { columns: true }) as Record<string, string | undefined>[];
      expectTrendUnavailableLast(
        rows.map((row) => {
          const trend = row[column];
          if (trend === undefined) throw new Error(`Expected a "${column}" column in the CSV`);
          return trend;
        }),
      );
    }
    await expectNoAccessibilityViolations(page, testInfo);
  });
}

test('keeps unchecked comparison columns off after removing and re-adding an area', async ({
  page,
}, testInfo) => {
  await openTopicPage(page, '/topics/diabetes?tab-topic=data&ga=E10000032');
  const panel = page.locator('#topic-data');
  await panel.getByRole('button', { name: 'Table columns', exact: true }).click();
  for (const name of ['Compared with England', 'Comparison summary']) {
    await panel.getByRole('checkbox', { name, exact: true }).uncheck();
  }
  const search = panel.getByRole('searchbox', { name: 'Search for a geography', exact: true });
  await search.fill('West Sussex');
  const area = panel.getByRole('checkbox', { name: 'West Sussex', exact: true });
  await area.uncheck();
  await expect(page).not.toHaveURL(/ga=E10000032/);
  await expect(panel.getByRole('checkbox', { name: 'Compared with England' })).toHaveCount(0);
  await area.check();
  await expect(page).toHaveURL(/ga=E10000032/);
  for (const name of ['Compared with England', 'Comparison summary']) {
    await expect(panel.getByRole('checkbox', { name, exact: true })).not.toBeChecked();
    await expect(panel.getByRole('columnheader', { name, exact: true })).toHaveCount(0);
  }
  await expectNoAccessibilityViolations(page, testInfo);
});

test("shows a rate's numerator as its Count on the Data tab, with no Numerator column", async ({
  page,
}) => {
  await openTopicPage(page, '/topics/diabetes?tab-topic=data');
  const panel = page.locator('#topic-data');
  await panel.getByRole('button', { name: 'Table columns', exact: true }).click();
  await expect(panel.getByRole('checkbox', { name: 'Numerator', exact: true })).toHaveCount(0);
  await panel.getByRole('checkbox', { name: 'Count', exact: true }).check();
  const table = page.getByRole('tabpanel', { name: 'Data', exact: true }).getByRole('table');
  await expect(table.getByRole('columnheader', { name: 'Count', exact: true })).toBeVisible();
  await expect(table.getByRole('columnheader', { name: 'Numerator', exact: true })).toHaveCount(0);
  const prevalence = table.getByRole('row').filter({
    has: page.getByRole('link', { name: 'Diabetes: QOF prevalence', exact: true }),
  });
  await expect(prevalence.getByRole('cell', { name: /^\d{1,3}(,\d{3})+$/ })).toHaveCount(1);
});

test('does not give England an arbitrary spread when chosen areas have different geography types', async ({
  page,
}) => {
  await openTopicPage(
    page,
    '/topics/mortality-and-life-expectancy?tab-topic=data&ga=E12000007&ga=E08000003&columns-topic=value,minmax,percentiles',
  );
  const table = page.getByRole('tabpanel', { name: 'Data', exact: true }).getByRole('table');
  await expect(table.locator('caption')).toContainText(
    'England spread values are unavailable when chosen areas have different geography types.',
  );
  for (const label of [
    'England lowest',
    'England 25th percentile',
    'England 75th percentile',
    'England highest',
  ]) {
    const id = await table
      .getByRole('columnheader', { name: label, exact: true })
      .getAttribute('id');
    expect(id).toBeTruthy();
    const cells = table.locator(`tbody td[headers~="${id}"]`);
    expect(await cells.count()).toBeGreaterThan(0);
    for (const cell of await cells.all()) await expect(cell).toHaveText('-No data');
  }
});

test('compares a chosen area with England and shows minimum and maximum values', async ({
  page,
}, testInfo) => {
  await openTopicPage(page, '/topics/diabetes?tab-topic=data');
  const panel = page.getByRole('tabpanel', { name: 'Data', exact: true });
  await panel
    .getByRole('searchbox', { name: 'Search for a geography', exact: true })
    .fill('West Sussex');
  await panel.getByRole('checkbox', { name: 'West Sussex', exact: true }).check();
  await expect(page).toHaveURL(/ga=E10000032/);
  const table = panel.getByRole('table');
  await expect(
    table.getByRole('columnheader', { name: 'Compared with England', exact: true }),
  ).toBeVisible();
  await expect(
    table.getByRole('columnheader', { name: 'Comparison summary', exact: true }),
  ).toBeVisible();
  await expectNoAccessibilityViolations(page, testInfo);
  await panel.getByRole('button', { name: 'Table columns', exact: true }).click();
  await panel.getByRole('checkbox', { name: 'Minimum/Maximum values', exact: true }).check();
  await expect(
    table.getByRole('columnheader', { name: 'England lowest', exact: true }),
  ).toBeVisible();
  await expect(
    table.getByRole('columnheader', { name: 'England highest', exact: true }),
  ).toBeVisible();
  await expectNoAccessibilityViolations(page, testInfo);
});

test('lists only the area types a Data tab geography search matches, each with its toggle', async ({
  page,
}, testInfo) => {
  // Only the search is stubbed: a type's own ?level= request still reaches the real lookup.
  await page.route(
    (url) => url.pathname.endsWith('/geographies') && url.searchParams.has('q'),
    (route) =>
      route.fulfill({
        json: {
          groups: [
            { name: 'Upper-tier local authorities', areas: [{ code: 'E10000016', name: 'Kent' }] },
            { name: 'Lower-tier local authorities', areas: [] },
          ],
        },
      }),
  );
  await openTopicPage(page, '/topics/diabetes?tab-topic=data');
  const panel = page.getByRole('tabpanel', { name: 'Data', exact: true });
  await panel.getByRole('searchbox', { name: 'Search for a geography', exact: true }).fill('kent');

  const kent = panel.getByRole('checkbox', { name: 'Kent', exact: true });
  await expect(kent).toBeVisible();
  await expect(
    panel.getByRole('group', { name: 'All of Lower-tier local authorities', exact: true }),
  ).toHaveCount(0);
  await expectNoAccessibilityViolations(page, testInfo);

  await panel
    .getByRole('button', { name: 'Collapse Upper-tier local authorities', exact: true })
    .click();
  await expect(
    panel.getByRole('button', { name: 'Expand Upper-tier local authorities', exact: true }),
  ).toHaveAttribute('aria-expanded', 'false');
  await expect(kent).toHaveCount(0);
});

test('names each geography tree on the page differently at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await openTopicPage(page, '/topics/diabetes?tab-topic=data');

  const trees = page.locator('.fphd-geo-alt__tree');
  await expect(trees).toHaveCount(3);
  for (const tree of await trees.all()) await expect(tree).toBeVisible();
  await expectUniqueLandmarkNames(page);
});

test('says when no indicator in the topic has data for the chosen geography type', async ({
  page,
}) => {
  await openTopicPage(
    page,
    '/topics/fairness-in-health-and-vulnerable-groups?tab-topic=areas&geo=NHS+regions',
  );
  const panel = page.getByRole('tabpanel', { name: 'Area summaries' });

  await expect(panel.getByRole('heading', { name: '0 indicators', exact: true })).toBeVisible();
  await expect(
    panel.getByText('No indicators in this topic have data for NHS regions.', { exact: true }),
  ).toBeVisible();
  await expect(panel.getByText('No indicators match your selected filters')).toHaveCount(0);
});

test('offers only the filter values the topic’s indicators carry', async ({ page }) => {
  await openTopicPage(page, '/topics/cancer?tab-topic=data');
  const panel = page.getByRole('tabpanel', { name: 'Data', exact: true });
  await panel.getByRole('button', { name: 'About the data', exact: true }).click();

  await expect(
    panel.getByRole('checkbox', {
      name: 'OHID, based on Office for National Statistics data',
      exact: true,
    }),
  ).toHaveCount(1);
  await expect(
    panel.getByRole('checkbox', {
      name: 'Versus Arthritis and University College London UCL data',
      exact: true,
    }),
  ).toHaveCount(0);
});

test('ignores a filter value none of the topic’s indicators carry', async ({ page }) => {
  const source = 'Versus Arthritis and University College London UCL data';
  await openTopicPage(
    page,
    `/topics/cancer?${new URLSearchParams({ 'tab-topic': 'data', source, vt: 'nonsense' })}`,
  );
  const panel = page.getByRole('tabpanel', { name: 'Data', exact: true });

  await expect(panel.getByRole('heading', { name: '1 indicator', exact: true })).toBeVisible();
  await expect(panel.getByText('No indicators match your selected filters')).toHaveCount(0);
});

test('removes chosen geographies one at a time from the Data tab, but never England', async ({
  page,
}, testInfo) => {
  await openTopicPage(page, '/topics/diabetes?tab-topic=data&geo=NHS+regions&ga=E10000032');
  const panel = page.getByRole('tabpanel', { name: 'Data', exact: true });
  const showing = panel.locator('#topic-data-showing');
  const chips = showing.locator('.fphd-filter-chip span');
  await expect(chips).toHaveText(['England', 'NHS regions', 'West Sussex']);
  await expect(showing.getByRole('link', { name: 'Remove England filter' })).toHaveCount(0);
  await expectNoAccessibilityViolations(page, testInfo);
  await showing.getByRole('link', { name: 'Remove West Sussex filter', exact: true }).click();
  await expect(chips).toHaveText(['England', 'NHS regions']);
  await expect(page).not.toHaveURL(/ga=/);
  // The chip's remove link is removed along with it, so focus moves to what the tab still shows.
  await expect(showing).toBeFocused();
  await expect(page.getByRole('tab', { name: 'Data', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await showing.getByRole('link', { name: 'Remove NHS regions filter', exact: true }).click();
  await expect(chips).toHaveText(['England']);
  await expect(page).not.toHaveURL(/geo=/);
  await expect(showing).toBeFocused();
  await expect(showing.getByRole('link', { name: 'Clear all', exact: true })).toHaveCount(0);
  await expectNoAccessibilityViolations(page, testInfo);
});

test('clears every chosen geography from the Data tab at once', async ({ page }) => {
  await openTopicPage(
    page,
    '/topics/diabetes?tab-topic=data&geo=NHS+regions&ga=E10000032&ga=E12000007',
  );
  const panel = page.getByRole('tabpanel', { name: 'Data', exact: true });
  const showing = panel.locator('#topic-data-showing');
  await showing.getByRole('link', { name: 'Clear all', exact: true }).click();
  await expect(showing.locator('.fphd-filter-chip span')).toHaveText(['England']);
  await expect(page).not.toHaveURL(/[?&](ga|geo)=/);
  await expect(page).toHaveURL(/tab-topic=data/);
  await expect(showing).toBeFocused();
  await expect(showing.getByRole('link', { name: 'Clear all', exact: true })).toHaveCount(0);
});

test('clears the chosen areas from Area summaries at once, keeping its type of geography', async ({
  page,
}, testInfo) => {
  await openTopicPage(
    page,
    '/topics/diabetes?tab-topic=areas&geo=Statistical+regions&ga=E12000007&ga=E12000001',
  );
  const panel = page.getByRole('tabpanel', { name: 'Area summaries', exact: true });
  const showing = panel.locator('#topic-areas-showing');
  const chips = showing.locator('.fphd-filter-chip span');
  await expect(chips).toHaveText(['England', 'All statistical regions', 'London', 'North East']);
  // Area summaries always shows one type of geography, so its chip has no remove link.
  await expect(showing.getByRole('link', { name: /^Remove .* filter$/ })).toHaveCount(2);
  await expectNoAccessibilityViolations(page, testInfo);
  await showing.getByRole('link', { name: 'Remove London filter', exact: true }).click();
  await expect(chips).toHaveText(['England', 'All statistical regions', 'North East']);
  await expect(showing).toBeFocused();
  await showing.getByRole('link', { name: 'Clear all', exact: true }).click();
  await expect(chips).toHaveText(['England', 'All statistical regions']);
  await expect(page).not.toHaveURL(/ga=/);
  await expect(page).toHaveURL(/geo=Statistical\+regions/);
  await expect(showing).toBeFocused();
  await expect(panel.getByRole('radio', { name: 'Statistical regions' })).toBeChecked();
  await expectNoAccessibilityViolations(page, testInfo);
});
