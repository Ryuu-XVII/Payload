export const HOUR = 3_600_000;
const NEW_APP_AGE = 7 * 24 * HOUR;

export type Candidate = {
  id: string;
  update: boolean;
  installed: boolean;
  publishedAt?: number;
  firstPublishedAt?: number;
};

export function isNewApp(app: Candidate, now: number) {
  return !app.installed && app.firstPublishedAt !== undefined && now - app.firstPublishedAt < NEW_APP_AGE;
}

/** Picks the featured app for an hour, counted in whole hours since the epoch. */
export function pickFeatured(candidates: Candidate[], hour: number): string | undefined {
  const now = hour * HOUR;
  const newest = (a: Candidate, b: Candidate) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0);
  const news = candidates.filter(app => app.update || isNewApp(app, now)).sort(newest);
  // A release from this hour or the last one takes the card straight away.
  const fresh = news.find(app => app.publishedAt !== undefined && Math.floor(app.publishedAt / HOUR) >= hour - 1);
  if (fresh) return fresh.id;

  const rest = candidates.filter(app => !news.includes(app));
  if (!news.length || !rest.length) {
    const pool = news.length ? news : rest;
    return pool[hour % pool.length]?.id;
  }
  // Alternate news with the rest of the library so one pending update cannot hold the card.
  const pool = hour % 2 ? rest : news;
  return pool[Math.floor(hour / 2) % pool.length].id;
}
