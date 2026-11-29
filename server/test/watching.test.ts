import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import * as auth from '../src/auth.js';
import * as repo from '../src/catalog/repo.js';
import { setWatched } from '../src/catalog/watched.js';
import { applyCatalogImport } from '../src/catalogImport.js';
import { openDb, type DB } from '../src/db.js';
import { formatFor } from '../src/downloads/progress.js';
import type { DownloadQueue } from '../src/downloads/queue.js';
import { getSettings, saveSettings } from '../src/settings.js';
import { fetchSubtitlesWhenDone, subtitleArgs, Subtitles } from '../src/subtitles.js';
import { exportCatalog } from '../src/transfer.js';
import type { VideoMeta } from '../src/youtube/mapper.js';
import type { Fetcher } from '../src/youtube/ytdlp.js';

const meta = (id: string, duration: number | null = 600): VideoMeta => ({
  youtubeId: id.padEnd(11, 'x'),
  title: `Video ${id}`,
  description: '',
  duration: duration as number,
  thumbnail: null as unknown as string,
  channel: null,
  uploadDate: null,
  chapters: [],
});

let db: DB;
let mediaDir: string;

beforeEach(() => {
  db = openDb(':memory:');
  mediaDir = mkdtempSync(path.join(tmpdir(), 'ytf-watch-'));
  saveSettings(db, { mediaDir });
});

function series(seasons: string[][]): { titleId: number; seasonIds: number[]; ids: number[][] } {
  const titleId = repo.createTitle(db, { type: 'series', name: 'S', description: '', thumbnail: null, channel: null, sourceUrl: `x${Math.random()}` });
  const seasonIds = seasons.map((_, i) =>
    repo.createSeason(db, { titleId, number: i + 1, name: `Season ${i + 1}`, playlistId: null, sourceUrl: null }),
  );
  const ids = seasons.map((vids, i) => repo.upsertEpisodes(db, seasonIds[i], vids.map((v) => meta(v))));
  return { titleId, seasonIds, ids };
}

const progressOf = (id: number) => repo.getEpisode(db, id).episode.progress;
const summary = (titleId: number) => repo.listTitles(db).find((t) => t.id === titleId)!;

// --- Audio language ---

describe('audio language', () => {
  it('asks for the original audio when no language is set', () => {
    expect(formatFor(1080)).not.toContain('language');
    expect(formatFor(1080, '')).toBe(formatFor(1080));
  });

  it('prefers the dubbed track first and falls back to the original', () => {
    const f = formatFor(720, 'pt').split('/');
    expect(f[0]).toBe('bv*[height<=720][vcodec^=avc1]+ba[ext=m4a][language^=pt]');
    expect(f.filter((a) => a.includes('[language^=pt]')).length).toBeGreaterThan(1);
    // The plain list follows, so a video without that track still downloads.
    expect(f).toEqual(expect.arrayContaining(formatFor(720).split('/')));
    expect(f.at(-1)).toBe('b');
  });

  it('is a validated setting that travels with the catalog', async () => {
    expect(getSettings(db).audioLanguage).toBe('');
    expect(saveSettings(db, { audioLanguage: 'pt-BR' }).audioLanguage).toBe('pt-BR');
    expect(() => saveSettings(db, { audioLanguage: 'pt]+b' as never })).toThrow();

    const source = path.join(mediaDir, 'source.db');
    const sourceDb = openDb(source);
    saveSettings(sourceDb, { mediaDir, audioLanguage: 'es' });
    sourceDb.close();
    const file = path.join(mediaDir, 'catalog.db');
    await exportCatalog(source, file, { tmpRoot: mediaDir });
    const live = openDb(path.join(mediaDir, 'live.db'));
    await applyCatalogImport(live, file, 'replace', { downloadsActive: false, tmpRoot: mediaDir });
    expect(getSettings(live).audioLanguage).toBe('es');
    live.close();
  });
});

// --- Subtitles ---

const VID = 'abcdefghijk';

function fakeRun(write: (dir: string) => void | Promise<void>) {
  const calls: string[][] = [];
  const run = async (args: string[]) => {
    calls.push(args);
    const out = args[args.indexOf('-o') + 1];
    const dir = path.dirname(out);
    mkdirSync(dir, { recursive: true });
    await write(dir);
  };
  return { run, calls };
}

describe('subtitles', () => {
  it('asks yt-dlp for official subtitles only, never automatic ones', () => {
    const args = subtitleArgs(VID, '/subs');
    expect(args).toEqual(expect.arrayContaining(['--skip-download', '--write-subs', '--sub-langs', 'all,-live_chat', '--convert-subs', 'vtt']));
    expect(args.join(' ')).not.toMatch(/auto/);
    expect(args.at(-1)).toBe(`https://www.youtube.com/watch?v=${VID}`);
  });

  it('fetches once, lists the languages and serves the file', async () => {
    series([[VID]]);
    const { run, calls } = fakeRun((dir) => {
      writeFileSync(path.join(dir, `${VID}.en.vtt`), 'WEBVTT');
      writeFileSync(path.join(dir, `${VID}.pt-BR.vtt`), 'WEBVTT');
      writeFileSync(path.join(dir, `otherotherx.en.vtt`), 'WEBVTT');
    });
    const subs = new Subtitles(db, run);
    expect(await subs.ensure(VID)).toEqual({ languages: ['en', 'pt-BR'], checked: true });
    expect(await subs.ensure(VID)).toEqual({ languages: ['en', 'pt-BR'], checked: true });
    expect(calls).toHaveLength(1);
    expect(subs.file(VID, 'pt-BR')).toBe(path.join(mediaDir, 'subtitles', `${VID}.pt-BR.vtt`));
    expect(subs.file(VID, 'fr')).toBeNull();
    expect(subs.file(VID, '../x')).toBeNull();
  });

  it('remembers a video without subtitles, and "check again" retries it', async () => {
    series([[VID]]);
    let langs: string[] = [];
    const { run, calls } = fakeRun((dir) => langs.forEach((l) => writeFileSync(path.join(dir, `${VID}.${l}.vtt`), 'WEBVTT')));
    const subs = new Subtitles(db, run);
    expect(await subs.ensure(VID)).toEqual({ languages: [], checked: true });
    expect(await subs.ensure(VID)).toEqual({ languages: [], checked: true });
    expect(calls).toHaveLength(1);
    langs = ['es'];
    expect(await subs.ensure(VID, true)).toEqual({ languages: ['es'], checked: true });
    expect(calls).toHaveLength(2);
  });

  it('a failed fetch is reported and retried later, not remembered as "none"', async () => {
    let fail = true;
    let now = 0;
    const calls: string[][] = [];
    const subs = new Subtitles(
      db,
      async (args) => {
        calls.push(args);
        if (fail) throw new Error('HTTP Error 429: Too Many Requests');
        const dir = path.dirname(args[args.indexOf('-o') + 1]);
        mkdirSync(dir, { recursive: true });
        writeFileSync(path.join(dir, `${VID}.en.vtt`), 'WEBVTT');
      },
      () => now,
    );
    series([[VID]]);
    expect(await subs.ensure(VID)).toEqual({ languages: [], checked: false, error: 'HTTP Error 429: Too Many Requests' });
    fail = false;
    now += 10 * 60_000;
    expect(await subs.ensure(VID)).toEqual({ languages: ['en'], checked: true });
    expect(calls).toHaveLength(2);
  });

  it('a half-finished fetch (some files, no "done" marker) is fetched again', async () => {
    series([[VID]]);
    const dir = path.join(mediaDir, 'subtitles');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, `${VID}.en.vtt`), 'WEBVTT');
    const { run, calls } = fakeRun((d) => writeFileSync(path.join(d, `${VID}.fr.vtt`), 'WEBVTT'));
    const subs = new Subtitles(db, run);
    expect(await subs.ensure(VID)).toEqual({ languages: ['en', 'fr'], checked: true });
    expect(calls).toHaveLength(1);
  });

  it('never runs more than two fetches at once, across videos', async () => {
    let running = 0;
    let most = 0;
    const subs = new Subtitles(db, async (args) => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, 5));
      mkdirSync(path.dirname(args[args.indexOf('-o') + 1]), { recursive: true });
      running -= 1;
    });
    const ids = Array.from({ length: 10 }, (_, i) => `video${i}`.padEnd(11, 'x'));
    const results = await Promise.all(ids.map((id) => subs.ensure(id)));
    expect(most).toBe(2);
    expect(results.every((r) => r.checked)).toBe(true);
  });

  it('after a failure, waits before asking YouTube again (unless "Check again" is pressed)', async () => {
    series([[VID]]);
    let now = 1_000_000;
    const calls: string[][] = [];
    const subs = new Subtitles(
      db,
      async (args) => {
        calls.push(args);
        throw new Error('HTTP Error 429: Too Many Requests');
      },
      () => now,
    );
    expect((await subs.ensure(VID)).checked).toBe(false);
    expect((await subs.ensure(VID)).error).toMatch(/429/);
    expect(calls).toHaveLength(1);
    now += 5 * 60_000 + 1;
    await subs.ensure(VID);
    expect(calls).toHaveLength(2);
    await subs.ensure(VID, true);
    expect(calls).toHaveLength(3);
  });

  it('a fetch that finishes after its video was removed leaves no files behind', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { run } = fakeRun(async (dir) => {
      await gate;
      writeFileSync(path.join(dir, `${VID}.en.vtt`), 'WEBVTT');
    });
    const subs = new Subtitles(db, run);
    const { ids } = series([[VID]]);
    const pending = subs.ensure(VID);
    db.prepare('DELETE FROM episodes WHERE id = ?').run(ids[0][0]);
    subs.pruneUnused([VID]);
    release();
    await pending;
    expect(readdirSync(path.join(mediaDir, 'subtitles'))).toEqual([]);
  });

  it('a fetch that fails after its video was removed also leaves no files behind', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const subs = new Subtitles(db, async (args) => {
      const dir = path.dirname(args[args.indexOf('-o') + 1]);
      mkdirSync(dir, { recursive: true });
      await gate;
      writeFileSync(path.join(dir, `${VID}.en.vtt`), 'WEBVTT');
      throw new Error('timed out');
    });
    const { ids } = series([[VID]]);
    const pending = subs.ensure(VID);
    db.prepare('DELETE FROM episodes WHERE id = ?').run(ids[0][0]);
    subs.pruneUnused([VID]);
    release();
    await pending;
    expect(readdirSync(path.join(mediaDir, 'subtitles'))).toEqual([]);
  });

  it('the player goes ahead of background fetches waiting their turn', async () => {
    const order: string[] = [];
    const gates = new Map<string, () => void>();
    const subs = new Subtitles(db, async (args) => {
      const id = args.at(-1)!.split('v=')[1];
      order.push(id);
      mkdirSync(path.dirname(args[args.indexOf('-o') + 1]), { recursive: true });
      await new Promise<void>((r) => gates.set(id, r));
    });
    const id = (n: string) => n.padEnd(11, 'x');
    const all = [
      subs.ensure(id('busy1')),
      subs.ensure(id('busy2')),
      subs.ensure(id('bg1'), false, true),
      subs.ensure(id('bg2'), false, true),
      subs.ensure(id('promoted'), false, true),
      subs.ensure(id('player')),
      // The player now wants a video already queued in the background: it moves up too.
      subs.ensure(id('promoted')),
    ];
    const settle = () => new Promise((r) => setTimeout(r, 0));
    await settle();
    expect(order).toEqual([id('busy1'), id('busy2')]);
    gates.get(id('busy1'))!();
    await settle();
    gates.get(id('busy2'))!();
    await settle();
    expect(order.slice(2)).toEqual([id('player'), id('promoted')]);
    for (const n of ['player', 'promoted', 'bg1', 'bg2']) {
      await settle();
      gates.get(id(n))?.();
    }
    await settle();
    gates.forEach((open) => open());
    await Promise.all(all);
    expect(order.slice(4)).toEqual([id('bg1'), id('bg2')]);
  });

  it('ignores anything that is not a YouTube video id', async () => {
    const { run, calls } = fakeRun(() => undefined);
    const subs = new Subtitles(db, run);
    expect(await subs.ensure('../../evil')).toEqual({ languages: [], checked: true });
    expect(subs.file('../../evil', 'en')).toBeNull();
    subs.pruneUnused(['../../evil']);
    expect(calls).toHaveLength(0);
  });

  it('runs one fetch at a time per video', async () => {
    series([[VID]]);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { run, calls } = fakeRun(async (dir) => {
      await gate;
      writeFileSync(path.join(dir, `${VID}.en.vtt`), 'WEBVTT');
    });
    const subs = new Subtitles(db, run);
    const both = Promise.all([subs.ensure(VID), subs.ensure(VID)]);
    release();
    expect(await both).toEqual([
      { languages: ['en'], checked: true },
      { languages: ['en'], checked: true },
    ]);
    expect(calls).toHaveLength(1);
  });

  it('removes a video\'s subtitles only once no episode uses that video', async () => {
    const { run } = fakeRun((dir) => writeFileSync(path.join(dir, `${VID}.en.vtt`), 'WEBVTT'));
    const subs = new Subtitles(db, run);
    const { ids } = series([[VID]]);
    await subs.ensure(VID);
    subs.pruneUnused([VID]);
    expect(subs.languages(VID)).toEqual(['en']);
    db.prepare('DELETE FROM episodes WHERE id = ?').run(ids[0][0]);
    subs.pruneUnused([VID]);
    expect(subs.languages(VID)).toEqual([]);
    expect(readdirSync(path.join(mediaDir, 'subtitles'))).toEqual([]);
  });

  it('fetches subtitles when a download finishes, and never lets a failure escape', async () => {
    const queue = new EventEmitter();
    const { ids } = series([[VID]]);
    const seen: string[] = [];
    const subs = {
      ensure: async (id: string, force?: boolean, background?: boolean) => {
        seen.push(`${id} ${force} ${background}`);
        throw new Error('boom');
      },
    } as unknown as Subtitles;
    fetchSubtitlesWhenDone(queue, db, subs);
    queue.emit('update', { episodeId: ids[0][0], status: 'downloading' });
    queue.emit('update', { episodeId: ids[0][0], status: 'done' });
    queue.emit('update', { episodeId: 999, status: 'done' });
    await new Promise((r) => setTimeout(r, 10));
    // In the background, so a viewer pressing play never waits behind it.
    expect(seen).toEqual([`${VID} false true`]);
  });
});

// --- Watched ---

describe('watched', () => {
  it('marks an episode watched at its end, and unwatched removes the progress', () => {
    const { titleId, ids } = series([['a', 'b']]);
    repo.saveProgress(db, ids[0][0], 120, 600);
    setWatched(db, { episodeIds: [ids[0][0]] }, true);
    expect(progressOf(ids[0][0])).toEqual({ seconds: 600, duration: 600 });
    expect(summary(titleId).watchedCount).toBe(1);
    setWatched(db, { episodeIds: [ids[0][0]] }, false);
    expect(progressOf(ids[0][0])).toBeNull();
    expect(summary(titleId).watchedCount).toBe(0);
  });

  it('an episode with an unknown duration still counts as watched', () => {
    const titleId = repo.createTitle(db, { type: 'movie', name: 'M', description: '', thumbnail: null, channel: null, sourceUrl: 'm' });
    const seasonId = repo.createSeason(db, { titleId, number: 1, name: 'Parts', playlistId: null, sourceUrl: null });
    const [id] = repo.upsertEpisodes(db, seasonId, [meta('m', null)]);
    setWatched(db, { titleId }, true);
    expect(repo.isFinished(progressOf(id)!)).toBe(true);
    expect(summary(titleId).watchedCount).toBe(1);
  });

  it('a season or title is marked in play order, so "Continue watching" offers the next episode', () => {
    const { titleId, seasonIds, ids } = series([['a', 'b'], ['c', 'd']]);
    setWatched(db, { seasonId: seasonIds[0] }, true);
    expect(repo.continueWatching(db).map((c) => c.episode.id)).toEqual([ids[1][0]]);

    setWatched(db, { titleId }, true);
    expect(summary(titleId).watchedCount).toBe(4);
    expect(repo.continueWatching(db)).toEqual([]);

    setWatched(db, { titleId }, false);
    expect(summary(titleId).watchedCount).toBe(0);
  });

  it('short or unknown-length episodes marked watched still move "Continue watching" on', () => {
    const titleId = repo.createTitle(db, { type: 'series', name: 'Shorts', description: '', thumbnail: null, channel: null, sourceUrl: 'shorts' });
    const seasonId = repo.createSeason(db, { titleId, number: 1, name: 'Season 1', playlistId: null, sourceUrl: null });
    const ids = repo.upsertEpisodes(db, seasonId, [meta('s1', 600), meta('s2', 20), meta('s3', null), meta('s4', 600)]);
    setWatched(db, { episodeIds: [ids[0], ids[1]] }, true);
    expect(repo.continueWatching(db).map((c) => c.episode.id)).toEqual([ids[2]]);
    setWatched(db, { episodeIds: [ids[2]] }, true);
    expect(repo.continueWatching(db).map((c) => c.episode.id)).toEqual([ids[3]]);
    setWatched(db, { titleId }, true);
    expect(repo.continueWatching(db)).toEqual([]);
  });

  it('marking chosen episodes uses play order, not the order they were sent in', () => {
    const { ids } = series([['a', 'b', 'c']]);
    setWatched(db, { episodeIds: [ids[0][1], ids[0][0]] }, true);
    expect(repo.continueWatching(db).map((c) => c.episode.id)).toEqual([ids[0][2]]);
  });

  it('rejects an unknown title, season or episode', () => {
    expect(() => setWatched(db, { titleId: 999 }, true)).toThrow(/not found/i);
    expect(() => setWatched(db, { seasonId: 999 }, true)).toThrow(/not found/i);
    expect(() => setWatched(db, { episodeIds: [999] }, true)).toThrow(/not found/i);
  });
});

// --- Routes ---

describe('routes', () => {
  let server: Server;
  let base: string;
  let calls: string[];
  let runs: string[][];

  beforeEach(async () => {
    calls = [];
    runs = [];
    const queue = {
      snapshot: () => [],
      on: () => undefined,
      off: () => undefined,
      emit: () => true,
      cancel: (id: number) => calls.push(`cancel ${id}`),
      deleteFile: (id: number) => calls.push(`deleteFile ${id}`),
    } as unknown as DownloadQueue;
    const subtitles = new Subtitles(db, async (args) => {
      runs.push(args);
      const dir = path.dirname(args[args.indexOf('-o') + 1]);
      mkdirSync(dir, { recursive: true });
      const id = args.at(-1)!.split('v=')[1];
      writeFileSync(path.join(dir, `${id}.en.vtt`), 'WEBVTT\n\n00:00.000 --> 00:01.000\nHi\n');
    });
    const app = createApp({ db, fetcher: {} as Fetcher, queue, subtitles, isLocal: (req) => req.headers['x-test-remote'] !== '1' });
    server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(() => server.close());

  const call = (method: string, url: string, body?: unknown, headers: Record<string, string> = {}) =>
    fetch(`${base}/api${url}`, {
      method,
      headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  async function remote() {
    await auth.setPassword(db, 'popcorn-night');
    const login = await call('POST', '/auth/login', { password: 'popcorn-night' }, { 'x-test-remote': '1' });
    return { 'x-test-remote': '1', Cookie: (login.headers.get('set-cookie') ?? '').split(';')[0] };
  }

  it('lists, serves and re-checks subtitles, also for other devices', async () => {
    const { ids } = series([[VID]]);
    const headers = await remote();
    const list = await call('GET', `/episodes/${ids[0][0]}/subtitles`, undefined, headers);
    expect(await list.json()).toEqual({ languages: ['en'], checked: true });

    const vtt = await call('GET', `/episodes/${ids[0][0]}/subtitles/en`, undefined, headers);
    expect(vtt.status).toBe(200);
    expect(vtt.headers.get('content-type')).toMatch(/text\/vtt/);
    expect(await vtt.text()).toContain('Hi');

    expect((await call('POST', `/episodes/${ids[0][0]}/subtitles/check`, undefined, headers)).status).toBe(200);
    expect(runs).toHaveLength(2);
  });

  it('rejects bad language codes and unknown episodes', async () => {
    const { ids } = series([[VID]]);
    expect((await call('GET', `/episodes/${ids[0][0]}/subtitles/..%2F..%2Fx`)).status).toBe(400);
    expect((await call('GET', `/episodes/${ids[0][0]}/subtitles/fr`)).status).toBe(404);
    expect((await call('GET', '/episodes/999/subtitles')).status).toBe(404);
  });

  it('removing a title or an episode removes subtitles nobody else uses', async () => {
    const a = series([[VID, 'second']]);
    const b = series([['shared']]);
    const c = series([['shared']]);
    const second = 'second'.padEnd(11, 'x');
    const shared = 'shared'.padEnd(11, 'x');
    for (const id of [a.ids[0][0], a.ids[0][1], b.ids[0][0]]) await call('GET', `/episodes/${id}/subtitles`);
    const dir = path.join(mediaDir, 'subtitles');

    expect((await call('DELETE', `/episodes/${a.ids[0][0]}`)).status).toBe(204);
    expect(existsSync(path.join(dir, `${VID}.en.vtt`))).toBe(false);
    expect((await call('DELETE', `/titles/${b.titleId}`)).status).toBe(204);
    expect(existsSync(path.join(dir, `${shared}.en.vtt`))).toBe(true);
    expect((await call('DELETE', `/titles/${c.titleId}`)).status).toBe(204);
    expect(existsSync(path.join(dir, `${shared}.en.vtt`))).toBe(false);
    expect(existsSync(path.join(dir, `${second}.en.vtt`))).toBe(true);
  });

  it('deleting only the video file keeps its subtitles', async () => {
    const { ids } = series([[VID]]);
    await call('GET', `/episodes/${ids[0][0]}/subtitles`);
    expect((await call('DELETE', `/episodes/${ids[0][0]}/file`)).status).toBe(204);
    expect(calls).toEqual([`deleteFile ${ids[0][0]}`]);
    expect(existsSync(path.join(mediaDir, 'subtitles', `${VID}.en.vtt`))).toBe(true);
  });

  it('marks watched from other devices, and validates the request', async () => {
    const { titleId, seasonIds } = series([['a', 'b']]);
    const headers = await remote();
    expect((await call('POST', '/watched', { watched: true, seasonId: seasonIds[0] }, headers)).status).toBe(204);
    expect(summary(titleId).watchedCount).toBe(2);
    expect((await call('POST', '/watched', { watched: false, titleId }, headers)).status).toBe(204);
    expect(summary(titleId).watchedCount).toBe(0);

    expect((await call('POST', '/watched', { watched: true })).status).toBe(400);
    expect((await call('POST', '/watched', { watched: true, titleId, seasonId: seasonIds[0] })).status).toBe(400);
    expect((await call('POST', '/watched', { watched: true, titleId: 999 })).status).toBe(404);
  });
});
