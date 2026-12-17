import type { MouseEvent } from 'react';
import { useNavigation } from 'react-router';

/**
 * Whether the check page is loading another table. The page's links and forms are built from the
 * table on show, so a press before the next one loads would drop the values just chosen.
 */
export function useTableLoading(): boolean {
  return useNavigation().state !== 'idle';
}

/**
 * The properties that mark a link or button unavailable while the table loads and ignore a press
 * on it. The control keeps its place in the tab order, so focus stays where it was.
 */
export function unavailableProps(loading: boolean) {
  return loading
    ? {
        'aria-disabled': 'true' as const,
        onClick: (event: MouseEvent) => event.preventDefault(),
      }
    : {};
}
