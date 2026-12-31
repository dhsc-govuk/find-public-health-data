import { ChartSection } from '@fphd/ui';
import { type SyntheticEvent, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  axisColour,
  CategoryAxisTitle,
  ChartCanvas,
  gridColour,
  PositionedChartTooltip,
  seriesColours,
  useChartSelection,
} from '../indicator/charts/chart-elements.tsx';
import type { Population } from './population-model.ts';

const colours = { Male: seriesColours[0], Female: seriesColours[2] };
const sexes = ['Male', 'Female'] as const;
type Sex = (typeof sexes)[number];
const benchmarkColour = '#0b0c0c';
const margin = { top: 36, right: 30, left: 14, bottom: 30 };
const height = 560;
const axisWidth = 100;
const axisHeight = 30;
const plotLeft = margin.left + axisWidth;

export function PopulationPyramid({ population }: { population: Population }) {
  const { name, rows, hasEngland } = population;
  const selection = useChartSelection<{ index: number; sex: Sex }>();
  const { active } = selection;
  const [width, setWidth] = useState(0);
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
  const plotRight = width - margin.right;
  const zero = (plotLeft + plotRight) / 2;
  const rowHeight = (height - margin.top - margin.bottom - axisHeight) / data.length;
  // Recharts finds the active row a frame after the pointer moves, so a tap would get the last one.
  const pointed = ({ nativeEvent }: SyntheticEvent) => {
    const bounds = selection.ref.current?.getBoundingClientRect();
    if (!bounds || !(nativeEvent instanceof MouseEvent)) return null;
    const x = nativeEvent.clientX - bounds.left;
    const index = Math.floor((nativeEvent.clientY - bounds.top - margin.top) / rowHeight);
    return data[index] && x >= plotLeft && x <= plotRight
      ? { index, sex: x < zero ? ('Male' as const) : ('Female' as const) }
      : null;
  };
  const title = `${population.title} pyramid for ${name}, ${population.year}`;
  const point = active && data[active.index];
  const count = point && (active.sex === 'Male' ? point.row.male : point.row.female);
  return (
    <ChartSection id="population-pyramid" title={title}>
      {width > 0 ? (
        <div
          aria-hidden="true"
          className="fphd-population__legend"
          style={{ marginLeft: plotLeft, marginRight: margin.right }}
        >
          {sexes.map((sex) => (
            <span key={sex}>
              <span style={{ backgroundColor: colours[sex] }} />
              {sex}
            </span>
          ))}
        </div>
      ) : null}
      <ChartCanvas
        chartRef={selection.ref}
        height={height}
        onResize={setWidth}
        instruction="Use the up and down arrow keys to move between age bands, and the left and right arrow keys to move between male and female."
        onKeyDown={(event) => {
          const last = data.length - 1;
          const { index, sex } = active ?? { index: 0, sex: 'Male' as const };
          const moves: Record<string, { index: number; sex: Sex }> = {
            ArrowUp: { index: Math.max(0, index - 1), sex },
            ArrowDown: { index: active ? Math.min(last, index + 1) : 0, sex },
            ArrowLeft: { index, sex: 'Male' },
            ArrowRight: { index, sex: 'Female' },
            Home: { index: 0, sex },
            End: { index: last, sex },
          };
          const next = moves[event.key];
          if (event.key === 'Enter') selection.pin({ index, sex });
          else if (next) selection.move(next);
          else return;
          event.preventDefault();
        }}
      >
        {(descriptionId) => (
          <ComposedChart
            className="fphd-chart-rows"
            accessibilityLayer
            aria-label={`${title}. Percentage of the population by age band and sex.`}
            aria-describedby={descriptionId}
            data={data}
            layout="vertical"
            stackOffset="sign"
            margin={margin}
            throttledEvents={[]}
            onMouseMove={(_, event) => selection.select(pointed(event))}
            onMouseLeave={selection.leave}
            onClick={(_, event) => {
              if (event.target instanceof Element && event.target.closest('.fphd-chart-tooltip'))
                return;
              const target = pointed(event);
              if (target) selection.pin(target);
              else selection.clear();
            }}
          >
            <CartesianGrid horizontal={false} stroke={gridColour} />
            <XAxis
              type="number"
              domain={[-max, max]}
              ticks={Array.from({ length: max * 2 + 1 }, (_, i) => i - max)}
              tickFormatter={(value) => `${Math.abs(value)}%`}
              height={axisHeight}
              axisLine={{ stroke: axisColour }}
              tickLine={{ stroke: axisColour }}
              label={{ value: 'Percentage of population', position: 'insideBottom', offset: -20 }}
            />
            <YAxis
              type="category"
              dataKey="age"
              width={axisWidth}
              interval={0}
              axisLine={{ stroke: axisColour }}
              tickLine={{ stroke: axisColour }}
            >
              <CategoryAxisTitle>Age band</CategoryAxisTitle>
            </YAxis>
            <Tooltip cursor={false} content={() => null} />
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
                        : gridColour
                    }
                  />
                ))}
              </Bar>
            ))}
            <ReferenceLine x={0} stroke={benchmarkColour} strokeWidth={1} />
            {hasEngland
              ? sexes.map((sex) => (
                  <Line
                    key={sex}
                    dataKey={`england${sex}`}
                    type="linear"
                    stroke={benchmarkColour}
                    strokeWidth={2}
                    dot={false}
                    activeDot={false}
                    isAnimationActive={false}
                  />
                ))
              : null}
            {point ? (
              <PositionedChartTooltip
                container={selection.ref.current}
                x={zero + (point[active.sex] * (plotRight - plotLeft)) / (4 * max)}
                y={margin.top + (active.index + 0.5) * rowHeight}
                colour={colours[active.sex]}
              >
                <div>
                  <strong>Age band:</strong> {point.age}
                </div>
                <div>
                  <strong>Sex:</strong> {active.sex}
                </div>
                <div>
                  <strong>{name}:</strong> {Math.abs(point[active.sex]).toFixed(2)}% (
                  {count?.toLocaleString('en-GB')} {count === 1 ? 'person' : 'people'})
                </div>
                {hasEngland ? (
                  <div>
                    <strong>England:</strong>{' '}
                    {active.sex === 'Male' ? point.row.englandMale : point.row.englandFemale}%
                  </div>
                ) : null}
              </PositionedChartTooltip>
            ) : null}
          </ComposedChart>
        )}
      </ChartCanvas>
      {width > 0 && hasEngland ? (
        <ul className="govuk-list fphd-chart-key" aria-label="Chart key">
          <li>
            <svg width="28" height="18" aria-hidden="true">
              <line x1="0" y1="9" x2="28" y2="9" stroke={benchmarkColour} strokeWidth={2} />
            </svg>
            England
          </li>
        </ul>
      ) : null}
    </ChartSection>
  );
}
