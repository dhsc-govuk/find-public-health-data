import { createSearchRoute } from './route.tsx';

// The search page offering every geography scheme, not only the public ones, for internal-web.
const allGeographiesSearch = createSearchRoute(false);

export const loader = allGeographiesSearch.loader;
export const meta = allGeographiesSearch.meta;
export const shouldRevalidate = allGeographiesSearch.shouldRevalidate;
export default allGeographiesSearch.Component;
