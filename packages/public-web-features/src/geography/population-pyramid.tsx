import { type KeyboardEvent, useId, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ChartCanvas,
  PositionedChartTooltip,
  useChartSelection,
} from '../indicator/charts/chart-elements.tsx';
import type { Population } from './population-model.ts';

const colours = { Male: '#12436D', Female: '#801650' };
const sexes = ['Male', 'Female'] as const;
type Selection = { index: number; sex: (typeof sexes)[number]; keyboard: boolean };
const margin = { top: 36, right: 30, left: 14, bottom: 30 };
const height = 560;
const axisWidth = 100;
const axisHeight = 30;
const axis = { stroke: '#505a5f' };
const instruction =
  'Use the up and down arrow keys to move between age bands, and the left and right arrow keys to move between male and female.';

export function PopulationPyramid({ population }: { population: Population }) {
  const { name, rows, hasEngland } = population;
  const { active, ref, select: setActive } = useChartSelection<Selection>();
  const [width, setWidth] = useState(0);
  const keys = useId();
  const data = rows.toReversed().map((row) => ({
    age: row.age,
    Male: -Number(row.malePct),
    Female: Number(row.femalePct),
    englandMale: -Number(row.englandMale ?? 0),
    englandFemale: Number(row.englandFemale ?? 0),
    row,
  }));
  const max = Math.ceil(
    Math.max(1, ...data.flatMap((d) => [-d.Male, d.Female, -d.englandMale, d.englandFemale])),
  );
  const plotWidth = width - margin.left - axisWidth - margin.right;
  const centre = margin.left + axisWidth + plotWidth / 2;
  const rowHeight = (height - margin.top - margin.bottom - axisHeight) / data.length;
  function navigate(event: KeyboardEvent) {
    let { index, sex } = active ?? { index: 0, sex: 'Male' as const };
    switch (event.key) {
      case 'ArrowUp':
        index = Math.max(0, index - 1);
        break;
      case 'ArrowDown':
        index = active ? Math.min(data.length - 1, index + 1) : 0;
        break;
      case 'ArrowLeft':
        sex = 'Male';
        break;
      case 'ArrowRight':
        sex = 'Female';
        break;
      case 'Home':
        index = 0;
        break;
      case 'End':
        index = data.length - 1;
        break;
      case 'Escape':
        setActive(null);
        event.preventDefault();
        return;
      default:
        return;
    }
    event.preventDefault();
    setActive({ index, sex, keyboard: true });
  }
  const point = active && data[active.index];
  const count = point && active ? (active.sex === 'Male' ? point.row.male : point.row.female) : 0;
  const fields =
    point && active
      ? [
          ['Age band', point.age],
          ['Sex', active.sex],
          [
            name,
            `${Math.abs(point[active.sex]).toFixed(2)}% (${count.toLocaleString('en-GB')} ${count === 1 ? 'person' : 'people'})`,
          ],
          ...(hasEngland
            ? [
                [
                  'England',
                  `${active.sex === 'Male' ? point.row.englandMale : point.row.englandFemale}%`,
                ],
              ]
            : []),
        ]
      : [];
  return (
    <>
      {width > 0 && (
        <div
          aria-hidden="true"
          className="fphd-population__legend"
          style={{ marginLeft: margin.left + axisWidth, marginRight: margin.right }}
        >
          {sexes.map((sex) => (
            <span key={sex}>
              <span style={{ backgroundColor: colours[sex] }} />
              {sex}
            </span>
          ))}
        </div>
      )}
      {width > 0 && (
        <span id={keys} className="govuk-visually-hidden">
          {instruction}
        </span>
      )}
      <div
        role="application"
        aria-hidden={width === 0}
        aria-roledescription="chart"
        aria-label={`${population.title} pyramid for ${name}, ${population.year}. Percentage of the population by age band and sex.`}
        aria-describedby={width > 0 ? keys : undefined}
        tabIndex={width > 0 ? 0 : undefined}
        onKeyDown={navigate}
        onBlur={() => setActive(null)}
        onMouseLeave={() => setActive(null)}
        onMouseMove={(event) => {
          if (!ref.current) return;
          const bounds = ref.current.getBoundingClientRect();
          const x = event.clientX - bounds.left;
          const index = Math.floor((event.clientY - bounds.top - margin.top) / rowHeight);
          setActive(
            data[index] && x >= margin.left + axisWidth && x <= width - margin.right
              ? { index, sex: x < centre ? 'Male' : 'Female', keyboard: false }
              : null,
          );
        }}
      >
        <div aria-hidden={width > 0}>
          <ChartCanvas chartRef={ref} height={height} onResize={setWidth} instruction="">
            {() => (
              <ComposedChart
                accessibilityLayer={false}
                data={data}
                layout="vertical"
                stackOffset="sign"
                margin={margin}
              >
                <CartesianGrid horizontal={false} stroke="#b1b4b6" />
                <XAxis
                  type="number"
                  domain={[-max, max]}
                  ticks={Array.from({ length: max * 2 + 1 }, (_, i) => i - max)}
                  tickFormatter={(v) => `${Math.abs(v)}%`}
                  height={axisHeight}
                  axisLine={axis}
                  tickLine={axis}
                  label={{
                    value: 'Percentage of population',
                    position: 'insideBottom',
                    offset: -20,
                  }}
                />
                <YAxis
                  type="category"
                  dataKey="age"
                  width={axisWidth}
                  interval={0}
                  axisLine={axis}
                  tickLine={axis}
                  label={{ value: 'Age band', position: 'insideTopLeft', dy: -32 }}
                />
                {sexes.map((sex) => (
                  <Bar
                    key={sex}
                    dataKey={sex}
                    stackId="population"
                    isAnimationActive={false}
                    activeBar={false}
                  >
                    {data.map(({ age }, index) => (
                      <Cell
                        key={age}
                        fill={
                          !active || (active.index === index && active.sex === sex)
                            ? colours[sex]
                            : '#b1b4b6'
                        }
                      />
                    ))}
                  </Bar>
                ))}
                <ReferenceLine x={0} stroke="#0b0c0c" strokeWidth={1} />
                {hasEngland &&
                  sexes.map((sex) => (
                    <Line
                      key={sex}
                      dataKey={`england${sex}`}
                      type="linear"
                      stroke="#0b0c0c"
                      strokeWidth={2}
                      dot={false}
                      activeDot={false}
                      isAnimationActive={false}
                    />
                  ))}
              </ComposedChart>
            )}
          </ChartCanvas>
          {active && point && (
            <PositionedChartTooltip
              container={ref.current}
              x={centre + (point[active.sex] * plotWidth) / (4 * max)}
              y={margin.top + (active.index + 0.5) * rowHeight}
              colour={colours[active.sex]}
            >
              {fields.map(([label, value]) => (
                <div key={label}>
                  <strong>{label}:</strong> {value}
                </div>
              ))}
            </PositionedChartTooltip>
          )}
        </div>
        <div aria-live="polite" className="govuk-visually-hidden">
          {active?.keyboard && fields.map((field) => field.join(': ')).join(', ')}
        </div>
      </div>
      {width > 0 && hasEngland && (
        <div aria-hidden="true" className="fphd-population__benchmark">
          England
        </div>
      )}
    </>
  );
}
