import { z } from '@fphd/config/zod';

import { camelKeys } from './names.ts';

// The v0 responses that clients in this repository read, such as public-web. The API writes its
// names in snake_case, and each schema reads them in the camelCase the code uses.

/** A v0 response, with its names in camelCase before `schema` reads it. */
function v0Response<T extends z.ZodType>(schema: T) {
  return z.preprocess(camelKeys, schema);
}

/** A list response, whose items are in `data`. */
function listOf<T extends z.ZodType>(item: T) {
  return v0Response(z.object({ data: z.array(item) }).transform(({ data }) => data));
}

const date = z.iso.date();

export const v0AreaRefSchema = z.object({
  code: z.string(),
  name: z.string(),
  type: z.string(),
  validFrom: date.nullable(),
  validTo: date.nullable(),
});

export const v0DataRowSchema = z.object({
  indicator: z.object({ shortId: z.number().int(), slug: z.string(), name: z.string() }),
  area: v0AreaRefSchema,
  fromDate: date,
  toDate: date,
  cumulative: z.boolean(),
  sex: z.enum(['m', 'f']).nullable(),
  age: z.string().nullable(),
  ageFrom: z.string().nullable(),
  ageUnder: z.string().nullable(),
  deprivation: z.number().int().nullable(),
  deprivationGroups: z.number().int().nullable(),
  deprivationScheme: z.string().nullable(),
  ethnicity: z.string().nullable(),
  ethnicityScheme: z.string().nullable(),
  socioeconomicGroup: z.string().nullable(),
  socioeconomicGroupScheme: z.string().nullable(),
  religion: z.string().nullable(),
  religionScheme: z.string().nullable(),
  sexuality: z.string().nullable(),
  sexualityScheme: z.string().nullable(),
  category1Type: z.string().nullable(),
  category1: z.string().nullable(),
  value: z.number().nullable(),
  lowerCi95: z.number().nullable(),
  upperCi95: z.number().nullable(),
  lowerCi998: z.number().nullable(),
  upperCi998: z.number().nullable(),
  count: z.number().nullable(),
  numerator: z.number().nullable(),
  denominator: z.number().nullable(),
  note: z.string().nullable(),
  benchmark: z.object({ code: z.string().nullable() }),
  comparedToBenchmark: z
    .enum(['better', 'similar', 'worse', 'lower', 'higher', 'not-compared'])
    .nullable(),
});

export const v0DataSchema = listOf(v0DataRowSchema);

const v0AreaSummarySchema = v0AreaRefSchema.extend({ parents: z.array(v0AreaRefSchema) });

export const v0AreaListSchema = listOf(v0AreaSummarySchema);

export const v0AreaDetailSchema = v0Response(
  v0AreaSummarySchema.extend({
    statisticalNeighbours: z.object({
      model: z.string().nullable(),
      areas: z.array(v0AreaRefSchema),
    }),
  }),
);

export const v0AreaTypeListSchema = listOf(
  z.object({
    slug: z.string(),
    name: z.string(),
    hierarchy: z.enum(['administrative', 'nhs']).nullable(),
    parentTypes: z.array(z.string()),
  }),
);

const v0DimensionValueSchema = z.object({
  slug: z.string(),
  name: z.string(),
  ageFrom: z.string().optional(),
  ageUnder: z.string().nullable().optional(),
});

const v0DimensionObjectSchema = z.object({
  slug: z.string(),
  name: z.string(),
  standard: z.boolean(),
  hasSchemes: z.boolean(),
  schemes: z.array(
    z.object({ slug: z.string(), name: z.string(), values: z.array(v0DimensionValueSchema) }),
  ),
  values: z.array(v0DimensionValueSchema),
});

export const v0DimensionSchema = v0Response(v0DimensionObjectSchema);

export const v0DimensionListSchema = listOf(v0DimensionObjectSchema);

export const v0IndicatorSchema = v0Response(
  z.object({
    shortId: z.number().int(),
    slug: z.string(),
    name: z.string(),
    areaTypes: z.array(z.object({ slug: z.string(), name: z.string(), areaCount: z.number() })),
    periods: z.object({
      count: z.number().int(),
      earliest: z.object({ fromDate: z.string(), toDate: z.string() }).nullable(),
      latest: z.object({ fromDate: z.string(), toDate: z.string() }).nullable(),
    }),
    valueNotes: z.array(z.object({ code: z.string(), text: z.string() })),
  }),
);

export const v0IndicatorListSchema = listOf(
  z.object({ shortId: z.number().int(), slug: z.string(), name: z.string() }),
);

export type V0AreaRef = z.infer<typeof v0AreaRefSchema>;
export type V0AreaSummary = z.infer<typeof v0AreaSummarySchema>;
export type V0DataRow = z.infer<typeof v0DataRowSchema>;
export type V0AreaDetail = z.output<typeof v0AreaDetailSchema>;
export type V0AreaType = z.output<typeof v0AreaTypeListSchema>[number];
export type V0Dimension = z.output<typeof v0DimensionSchema>;
export type V0Indicator = z.output<typeof v0IndicatorSchema>;
