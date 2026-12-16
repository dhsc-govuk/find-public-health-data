import { Markdown, type MarkdownHtml } from '@fphd/ui';

import type { TopicPageContent } from './page-content.ts';

const OHID_STATISTICS_URL =
  'https://www.gov.uk/search/research-and-statistics?content_store_document_type=upcoming_statistics&organisations[]=office-for-health-improvement-and-disparities&order=release-date-oldest';

interface Section {
  heading: string;
  intro: string | null;
  html: MarkdownHtml;
}

/** The tab's sections in the prototype's order, each only when its field has content. */
function sections(content: TopicPageContent, title: string): Section[] {
  // The topic's name in the middle of a sentence, as "View all … indicators" writes it.
  const topicName = title.toLowerCase();
  const candidates: { heading: string; intro: string | null; html: MarkdownHtml | null }[] = [
    {
      heading: 'Official statistical information on GOV.UK',
      intro: `Find official statistics releases and statistical commentaries about ${topicName} data published on GOV.UK.`,
      html: content.officialStatistics,
    },
    {
      heading: 'Reports',
      intro: `Find analysis and explanation of the ${topicName} data.`,
      html: content.reports,
    },
    {
      heading: 'Regional and local information',
      intro: `Find more information about ${topicName} in your area.`,
      html: content.regionalAndLocal,
    },
    { heading: 'Other information', intro: null, html: content.otherInformation },
  ];

  return candidates.flatMap(({ html, ...section }) =>
    html === null ? [] : [{ ...section, html }],
  );
}

export function TopicMoreInformation({
  content,
  topic,
}: {
  content: TopicPageContent;
  topic: { title: string };
}) {
  const shown = sections(content, topic.title);

  if (shown.length === 0) {
    return (
      <div className="fphd-topic-more-information">
        <p className="govuk-body">
          Find upcoming official statistics releases about public health data on GOV.UK.
        </p>
        <ul className="govuk-list govuk-list--bullet">
          <li>
            <a className="govuk-link" href={OHID_STATISTICS_URL}>
              Release calendar for the Office for Health Improvement and Disparities
            </a>
          </li>
        </ul>
      </div>
    );
  }

  return (
    <div className="fphd-topic-more-information">
      {shown.map(({ heading, intro, html }) => (
        <section key={heading}>
          <h2 className="govuk-heading-m">{heading}</h2>
          {intro === null ? null : <p className="govuk-body">{intro}</p>}
          <Markdown html={html} />
        </section>
      ))}
    </div>
  );
}
