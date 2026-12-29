import { Tabs } from '@fphd/ui';
import { Link } from 'react-router';
import { DataSection, useDataReady } from '../data-section.tsx';
import { DataTab } from './data-tab.tsx';
import type { GeographyPageData } from './detail-loader.ts';
import { FIND_GEOGRAPHY_PATH } from './links.ts';
import { Overview } from './overview.tsx';

export function GeographyPage({ area, overview, content }: GeographyPageData) {
  const ready = useDataReady([overview, content]);
  return (
    <div className="fphd-wide-layout fphd-topic-page">
      <nav aria-label="Breadcrumb" className="govuk-breadcrumbs">
        <ol className="govuk-breadcrumbs__list">
          <li className="govuk-breadcrumbs__list-item">
            <Link className="govuk-breadcrumbs__link" to="/">
              Home
            </Link>
          </li>
          <li className="govuk-breadcrumbs__list-item">
            <Link className="govuk-breadcrumbs__link" to={FIND_GEOGRAPHY_PATH}>
              Find data for a geography
            </Link>
          </li>
        </ol>
      </nav>
      <h1 className="govuk-heading-xl">
        <span className="govuk-caption-xl">{area.caption}</span>
        {area.name}
      </h1>
      <p className="govuk-body">
        Indicators with data for {area.name} ({area.type}).
      </p>
      <Tabs
        contentReady={ready}
        sectionHeadings
        followNavigation
        linkSelection
        history="push"
        paramKey="tab-geography"
        title={`${area.name} contents`}
        items={[
          {
            id: 'geography-overview',
            param: 'overview',
            label: 'Overview',
            content: (
              <DataSection label="overview" resolve={overview}>
                {(population) => <Overview name={area.name} population={population} />}
              </DataSection>
            ),
          },
          {
            id: 'geography-data',
            param: 'data',
            label: 'Data',
            content: (
              <DataSection label="data" resolve={content}>
                {(data) => <DataTab area={area} data={data} />}
              </DataSection>
            ),
          },
        ]}
      />
    </div>
  );
}
