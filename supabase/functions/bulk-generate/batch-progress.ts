type Topic = { name: string };
type Outcome = { topic?: string };

// The worker cursor is not proof of completion: paid windows can be unrelated
// to the current scan, and recovery can revisit earlier topics.
export function firstUnhandledTopicIndex(topics: Topic[], completed: Outcome[], failed: Outcome[]): number {
  const handled = new Set([...completed, ...failed].map((row) => row.topic).filter(Boolean));
  const index = topics.findIndex((topic) => !handled.has(topic.name));
  return index < 0 ? topics.length : index;
}

export function shouldSettleBatchTopic(status: string, alreadyHandled: boolean): boolean {
  return alreadyHandled && status !== 'assembled';
}