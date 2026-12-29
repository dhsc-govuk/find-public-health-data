import { TableScrollRegion } from '@fphd/ui';
import type { Population } from './population-model.ts';

export function PopulationTable({ population }: { population: Population }) {
  const { name, year, rows, hasEngland } = population;
  const columns = [
    'Male (people)',
    'Male (%)',
    'Female (people)',
    'Female (%)',
    ...(hasEngland ? ['England male (%)', 'England female (%)'] : []),
  ];
  const caption = `${population.title} of ${name} by age band and sex, ${year}`;
  return (
    <TableScrollRegion label={caption}>
      <table className="govuk-table govuk-!-margin-top-6">
        <caption className="govuk-table__caption govuk-table__caption--m">{caption}</caption>
        <thead className="govuk-table__head">
          <tr className="govuk-table__row">
            <th scope="col" className="govuk-table__header">
              Age band
            </th>
            {columns.map((label) => (
              <th
                key={label}
                scope="col"
                className="govuk-table__header govuk-table__header--numeric"
              >
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="govuk-table__body">
          {rows.map((row) => {
            const values = [
              row.male.toLocaleString('en-GB'),
              row.malePct,
              row.female.toLocaleString('en-GB'),
              row.femalePct,
              row.englandMale,
              row.englandFemale,
            ];
            return (
              <tr className="govuk-table__row" key={row.age}>
                <th
                  scope="row"
                  className="govuk-table__header govuk-!-font-weight-regular"
                  style={{ whiteSpace: 'nowrap' }}
                >
                  {row.age}
                </th>
                {columns.map((label, i) => (
                  <td key={label} className="govuk-table__cell govuk-table__cell--numeric">
                    {values[i]}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableScrollRegion>
  );
}
