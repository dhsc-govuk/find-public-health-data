// England is always included alongside the selected areas.
export { MAX_SELECTED_AREAS } from '@fphd/public-api-features/contract';
// Charts and tables with dozens of series are unreadable long before they are slow, so the
// selection is capped rather than the URL trusted.
export const MAX_SELECTED_INDICATORS = 10;
