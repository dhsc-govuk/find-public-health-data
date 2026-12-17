/** The 404 a loader throws or returns when the page or file asked for does not exist. */
export function notFound(): Response {
  return new Response('Not Found', { status: 404 });
}
