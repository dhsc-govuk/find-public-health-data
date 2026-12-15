export const TOPICS_ADMIN_PATH = '/manage/topics';

export const NEW_TOPIC_PATH = `${TOPICS_ADMIN_PATH}/new`;

export function topicOverviewPath(id: string): string {
  return `${TOPICS_ADMIN_PATH}/${encodeURIComponent(id)}`;
}

export function renameTopicPath(id: string): string {
  return `${topicOverviewPath(id)}/rename`;
}

export function retireTopicPath(id: string): string {
  return `${topicOverviewPath(id)}/retire`;
}

export function unretireTopicPath(id: string): string {
  return `${topicOverviewPath(id)}/unretire`;
}

/** The overview with its Sub-topics tab selected, where the sub-topic pages return to. */
export function subtopicsTabPath(id: string): string {
  return `${topicOverviewPath(id)}?tab=subtopics`;
}

export function newSubtopicPath(id: string): string {
  return `${topicOverviewPath(id)}/subtopics/new`;
}

function subtopicPath(id: string, subtopicId: string): string {
  return `${topicOverviewPath(id)}/subtopics/${encodeURIComponent(subtopicId)}`;
}

export function renameSubtopicPath(id: string, subtopicId: string): string {
  return `${subtopicPath(id, subtopicId)}/rename`;
}

export function removeSubtopicPath(id: string, subtopicId: string): string {
  return `${subtopicPath(id, subtopicId)}/remove`;
}

/** The overview with its Indicators tab selected, where the tag and untag pages return to. */
export function indicatorsTabPath(id: string): string {
  return `${topicOverviewPath(id)}?tab=indicators`;
}

export function tagIndicatorsPath(id: string): string {
  return `${topicOverviewPath(id)}/indicators/tag`;
}

export function untagIndicatorPath(id: string, indicatorId: string): string {
  return `${topicOverviewPath(id)}/indicators/${encodeURIComponent(indicatorId)}/untag`;
}

export function highlightIndicatorPath(id: string, indicatorId: string): string {
  return `${topicOverviewPath(id)}/indicators/${encodeURIComponent(indicatorId)}/highlight`;
}

/** The topic's page on the public site, which the internal app also serves. */
export function liveTopicPath(slug: string): string {
  return `/topics/${encodeURIComponent(slug)}`;
}
