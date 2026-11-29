// Watched / unwatched. "Watched" is stored as progress at the episode's end, so Continue watching,
// resume and the progress bars all treat it as finished; "unwatched" removes the progress.
import type { DB } from '../db.js';
import { NotFoundError } from '../errors.js';

export type WatchedScope = { episodeIds: number[] } | { seasonId: number } | { titleId: number };

type Row = Record<string, any>;

/** The episodes in scope, in play order (season, then position). */
function episodesInOrder(db: DB, scope: WatchedScope): Row[] {
  const select = `SELECT e.id, e.duration, p.duration AS p_duration
    FROM episodes e JOIN seasons s ON s.id = e.season_id LEFT JOIN progress p ON p.episode_id = e.id`;
  const order = 'ORDER BY s.title_id, s.number, e.position, e.id';
  if ('titleId' in scope) {
    if (!db.prepare('SELECT 1 FROM titles WHERE id = ?').get(scope.titleId)) throw new NotFoundError('Title');
    return db.prepare(`${select} WHERE s.title_id = ? ${order}`).all(scope.titleId) as Row[];
  }
  if ('seasonId' in scope) {
    if (!db.prepare('SELECT 1 FROM seasons WHERE id = ?').get(scope.seasonId)) throw new NotFoundError('Season');
    return db.prepare(`${select} WHERE e.season_id = ? ${order}`).all(scope.seasonId) as Row[];
  }
  const ids = [...new Set(scope.episodeIds)];
  const rows = db.prepare(`${select} WHERE e.id IN (SELECT value FROM json_each(?)) ${order}`).all(JSON.stringify(ids)) as Row[];
  if (rows.length !== ids.length) throw new NotFoundError('Episode');
  return rows;
}

/** SQLite's own timestamp format (UTC, milliseconds), so these sort with the ones saveProgress writes. */
const stamp = (ms: number) => new Date(ms).toISOString().replace('T', ' ').slice(0, 23);

export function setWatched(db: DB, scope: WatchedScope, watched: boolean): void {
  db.transaction(() => {
    const rows = episodesInOrder(db, scope);
    if (!watched) {
      const remove = db.prepare('DELETE FROM progress WHERE episode_id = ?');
      rows.forEach((r) => remove.run(r.id));
      return;
    }
    const save = db.prepare(
      `INSERT INTO progress (episode_id, seconds, duration, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (episode_id) DO UPDATE SET seconds = excluded.seconds, duration = excluded.duration, updated_at = excluded.updated_at`,
    );
    // One millisecond apart in play order: the last episode marked is the most recent, so
    // Continue watching offers the one after it (or nothing at the end of the series).
    const now = Date.now();
    rows.forEach((r, i) => {
      // An unknown duration still has to read as finished.
      const end = r.p_duration ?? r.duration ?? 1;
      save.run(r.id, end, end, stamp(now + i));
    });
  })();
}
