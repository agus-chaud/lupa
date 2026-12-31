const WINDOW_MS = 10 * 60 * 1000;
const MAX_HITS = 20;

const hits = new Map<string, number[]>();

export function allowAnalyze(key: string): boolean {
  const now = Date.now();
  const recent = (hits.get(key) || []).filter((stamp) => now - stamp < WINDOW_MS);
  if (recent.length >= MAX_HITS) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  return true;
}
