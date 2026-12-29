/**
 * Settings the web apps' Vite config and the component tests' Vitest config both need for the
 * NotGovUK components. `@not-govuk` and `@react-foundry` ship as ESM that Node cannot load
 * directly, so Vite inlines them into the server bundle and Vitest inlines them for its
 * transform. The alias points `@not-govuk/sass-base` at the entry that resolves under Vite.
 */
export const notGovukAlias = {
  '@not-govuk/sass-base': '@not-govuk/sass-base/vite',
};

export const notGovukInlineDeps = [/@not-govuk/, /@react-foundry/];
