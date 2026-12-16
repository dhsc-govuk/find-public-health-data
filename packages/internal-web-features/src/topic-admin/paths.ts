export const TOPICS_ADMIN_PATH = '/manage/topics';

export const NEW_TOPIC_PATH = `${TOPICS_ADMIN_PATH}/new`;

export function topicOverviewPath(id: string): string {
  return `${TOPICS_ADMIN_PATH}/${encodeURIComponent(id)}`;
}

export function renameTopicPath(id: string): string {
  return `${topicOverviewPath(id)}/rename`;
}

export function deleteTopicPath(id: string): string {
  return `${topicOverviewPath(id)}/delete`;
}

/** The topic's page on the public site, which the internal app also serves. */
export function liveTopicPath(slug: string): string {
  return `/topics/${encodeURIComponent(slug)}`;
}
