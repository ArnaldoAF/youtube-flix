// Official YouTube subtitles, fetched with yt-dlp and kept as WebVTT files in <download folder>/subtitles.
// Auto-generated captions are never fetched. A video without subtitles leaves a small ".checked"
// marker so it isn't asked again on every play; a failed request leaves none, so it is retried.
import type { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { DB } from './db.js';
import type { DownloadUpdate } from './downloads/queue.js';
import { cookieArgs, getSettings, LANGUAGE_CODE } from './settings.js';
import { ffmpegPath, jsRuntimeArgs } from './tools.js';
import { VIDEO_ID, videoUrl } from './youtube/url.js';
import { runYtDlp } from './youtube/ytdlp.js';

export type RunYtDlp = (args: string[]) => Promise<unknown>;

export interface SubtitleInfo {
  languages: string[];
  /** False when the last fetch failed; the next request tries again. */
  checked: boolean;
  error?: string;
}

const FETCH_TIMEOUT_MS = 60_000;
/** yt-dlp subtitle runs at once. More only gets the PC rate-limited by YouTube. */
const MAX_RUNNING = 2;
/** After a failed fetch (often HTTP 429), wait this long before trying the same video again on its own. */
const FAILURE_COOLDOWN_MS = 5 * 60_000;
const CHECKED = '.checked';

/** yt-dlp arguments that fetch only the official subtitles of one video, as WebVTT. */
export function subtitleArgs(youtubeId: string, dir: string): string[] {
  return [
    '--skip-download',
    '--no-warnings',
    '--no-playlist',
    '--write-subs',
    '--sub-langs',
    'all,-live_chat',
    '--sub-format',
    'vtt/best',
    '--convert-subs',
    'vtt',
    '--ffmpeg-location',
    ffmpegPath(),
    '-o',
    path.join(dir, '%(id)s.%(ext)s'),
    videoUrl(youtubeId),
  ];
}

interface Waiter {
  youtubeId: string;
  start: () => void;
}

export class Subtitles {
  private readonly inFlight = new Map<string, Promise<SubtitleInfo>>();
  private readonly failures = new Map<string, { at: number; error: string }>();
  /** Fetches waiting for a free slot: the player's first, then background ones (after a download). */
  private readonly waiting: Waiter[] = [];
  private readonly backlog: Waiter[] = [];
  private running = 0;

  constructor(
    private readonly db: DB,
    private readonly run: RunYtDlp = (args) => {
      const settings = getSettings(db);
      return runYtDlp([...jsRuntimeArgs(), ...cookieArgs(settings), ...args], FETCH_TIMEOUT_MS);
    },
    /** The clock, so tests can move time on. */
    private readonly now: () => number = Date.now,
  ) {}

  dir(): string {
    return path.join(getSettings(this.db).mediaDir, 'subtitles');
  }

  /** Languages already on disk for this video, sorted. */
  languages(youtubeId: string): string[] {
    const dir = this.dir();
    if (!existsSync(dir)) return [];
    const prefix = `${youtubeId}.`;
    return readdirSync(dir)
      .filter((f) => f.startsWith(prefix) && f.endsWith('.vtt'))
      .map((f) => f.slice(prefix.length, -'.vtt'.length))
      .filter((lang) => LANGUAGE_CODE.test(lang))
      .sort();
  }

  /** The .vtt file for one language, or null. The language must be a plain code, so no other file can be reached. */
  file(youtubeId: string, lang: string): string | null {
    if (!VIDEO_ID.test(youtubeId) || !LANGUAGE_CODE.test(lang)) return null;
    const file = path.join(this.dir(), `${youtubeId}.${lang}.vtt`);
    return existsSync(file) ? file : null;
  }

  /**
   * Fetches the subtitles once (or again with `force`, the "Check again" button), and lists them.
   * Never throws. Only a finished fetch (the marker) counts: files without it are a half-done fetch.
   * After a failure the same video waits FAILURE_COOLDOWN_MS before an automatic retry.
   */
  ensure(youtubeId: string, force = false, background = false): Promise<SubtitleInfo> {
    // Paths are built from the id: anything but a real video id is refused outright.
    if (!VIDEO_ID.test(youtubeId)) return Promise.resolve({ languages: [], checked: true });
    const pending = this.inFlight.get(youtubeId);
    if (pending) {
      if (!background) this.promote(youtubeId);
      return pending;
    }
    if (!force && existsSync(this.marker(youtubeId))) {
      return Promise.resolve({ languages: this.languages(youtubeId), checked: true });
    }
    const failed = this.failures.get(youtubeId);
    if (!force && failed && this.now() - failed.at < FAILURE_COOLDOWN_MS) {
      return Promise.resolve({ languages: this.languages(youtubeId), checked: false, error: failed.error });
    }
    const job = this.inSlot(youtubeId, background, () => this.fetch(youtubeId)).finally(() => this.inFlight.delete(youtubeId));
    this.inFlight.set(youtubeId, job);
    return job;
  }

  /**
   * At most MAX_RUNNING yt-dlp subtitle runs at once, whichever device asks; the rest wait their turn,
   * the player's requests ahead of background ones. A finished run hands its slot straight to the next
   * waiter, so the count never dips and lets a newcomer in on top.
   */
  private async inSlot<T>(youtubeId: string, background: boolean, task: () => Promise<T>): Promise<T> {
    if (this.running < MAX_RUNNING) this.running += 1;
    else await new Promise<void>((start) => (background ? this.backlog : this.waiting).push({ youtubeId, start }));
    try {
      return await task();
    } finally {
      const next = this.waiting.shift() ?? this.backlog.shift();
      if (next) next.start();
      else this.running -= 1;
    }
  }

  /** The player asked for a video that is still waiting in the background queue: move it up. */
  private promote(youtubeId: string): void {
    const i = this.backlog.findIndex((w) => w.youtubeId === youtubeId);
    if (i >= 0) this.waiting.push(...this.backlog.splice(i, 1));
  }

  /** Deletes the subtitles of each video that no episode uses any more. */
  pruneUnused(youtubeIds: string[]): void {
    [...new Set(youtubeIds)].filter((id) => !this.isUsed(id)).forEach((id) => this.remove(id));
  }

  private remove(youtubeId: string): void {
    this.failures.delete(youtubeId);
    const dir = this.dir();
    if (!VIDEO_ID.test(youtubeId) || !existsSync(dir)) return;
    readdirSync(dir)
      .filter((f) => f.startsWith(`${youtubeId}.`) && (f.endsWith('.vtt') || f.endsWith(CHECKED)))
      .forEach((f) => safeUnlink(path.join(dir, f)));
  }

  private marker(youtubeId: string): string {
    return path.join(this.dir(), `${youtubeId}${CHECKED}`);
  }

  private async fetch(youtubeId: string): Promise<SubtitleInfo> {
    const dir = this.dir();
    try {
      mkdirSync(dir, { recursive: true });
      await this.run(subtitleArgs(youtubeId, dir));
      this.failures.delete(youtubeId);
      // The video may have been removed while YouTube answered: then its files would never be cleaned up.
      if (!this.isUsed(youtubeId)) {
        this.remove(youtubeId);
        return { languages: [], checked: true };
      }
      writeFileSync(this.marker(youtubeId), '');
      return { languages: this.languages(youtubeId), checked: true };
    } catch (err) {
      const error = (err as Error).message;
      // A failed run can still have written some files: drop them if the video is gone meanwhile.
      if (!this.isUsed(youtubeId)) {
        this.remove(youtubeId);
        return { languages: [], checked: false, error };
      }
      this.failures.set(youtubeId, { at: this.now(), error });
      return { languages: this.languages(youtubeId), checked: false, error };
    }
  }

  private isUsed(youtubeId: string): boolean {
    return Boolean(this.db.prepare('SELECT 1 FROM episodes WHERE youtube_id = ? LIMIT 1').get(youtubeId));
  }
}

/** After a download finishes, fetch its subtitles in the background. A failure only means no subtitles yet. */
export function fetchSubtitlesWhenDone(queue: EventEmitter, db: DB, subtitles: Pick<Subtitles, 'ensure'>): void {
  const youtubeIdOf = db.prepare('SELECT youtube_id FROM episodes WHERE id = ?');
  queue.on('update', (update: DownloadUpdate) => {
    if (update.status !== 'done') return;
    const row = youtubeIdOf.get(update.episodeId) as { youtube_id: string } | undefined;
    if (!row) return;
    void Promise.resolve()
      .then(() => subtitles.ensure(row.youtube_id, false, true))
      .catch((err: Error) => console.warn(`Subtitles for ${row.youtube_id} not fetched: ${err.message}`));
  });
}

function safeUnlink(file: string): void {
  try {
    unlinkSync(file);
  } catch {
    // already gone or still open; nothing else to do
  }
}
