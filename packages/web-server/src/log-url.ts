export function redactPostcode(url: string): string {
  return url.replace(/([?&]postcode=)[^&#]*/g, '$1[redacted]');
}
