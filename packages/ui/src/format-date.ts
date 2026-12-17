import { UK_TIME_ZONE } from '@fphd/utils/uk-time-zone';

/**
 * The formatters pin the UK time zone: the server renders in UTC and the browser hydrates in the
 * local zone, so an unpinned formatter mismatches on hydration and can disagree on the date.
 */
const dateFormats = {
  short: new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: UK_TIME_ZONE,
  }),
  long: new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: UK_TIME_ZONE,
  }),
} as const;

const timeFormat = new Intl.DateTimeFormat('en-GB', {
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
  timeZone: UK_TIME_ZONE,
});

export type DateFormat = keyof typeof dateFormats | 'longWithTime';

/**
 * Render an instant in the service's display time zone. Callers keep the machine-readable
 * value alongside it: `<time dateTime={iso}>{formatDate(iso, 'short')}</time>`.
 */
export function formatDate(value: Date | string, dateFormat: DateFormat = 'short'): string {
  const instant = typeof value === 'string' ? new Date(value) : value;

  if (dateFormat === 'longWithTime') {
    // GOV.UK style writes "12:30pm"; Intl separates the period with a space, so close it up.
    const time = timeFormat.format(instant).replace(/\s+/g, '').toLowerCase();

    return `${dateFormats.long.format(instant)} at ${time}`;
  }

  return dateFormats[dateFormat].format(instant);
}
