import { Check, Download, ListOrdered, Pencil, Play, RefreshCw, Sparkles, Star, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { isWatched, recommend } from '../browse';
import { fallbackToHq, formatBytes, formatDuration, heroImage, isFinished, progressPercent } from '../format';
import { useCatalog } from '../store';
import type { Episode, TitleDetail } from '../types';
import { ChannelLink, GenreLink } from './ChannelLink';
import { CollectionInfo, NextInCollectionButton, SuggestionPrompt, useSuggestions } from './CollectionPanels';
import { DownloadControl, DownloadError } from './DownloadControl';
import { EditTitleForm } from './EditTitleForm';
import { EpisodeEditor } from './EpisodeEditor';
import { TitleCard } from './TitleCard';

export function TitleModal({ id }: { id: number }) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { version, reload, titles } = useCatalog();
  const [suggestions, refreshSuggestions] = useSuggestions();
  const { local } = useAuth();
  const [title, setTitle] = useState<TitleDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [seasonId, setSeasonId] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const [editingEpisodes, setEditingEpisodes] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const close = () => {
    const next = new URLSearchParams(params);
    next.delete('t');
    setParams(next);
  };

  useEffect(() => {
    api
      .title(id)
      .then((t) => {
        setTitle(t);
        setSeasonId((current) => current ?? t.seasons[0]?.id ?? null);
      })
      .catch((err: Error) => setError(err.message));
  }, [id, version]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKey);
    };
  });

  const run = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(label);
    setError(null);
    try {
      await fn();
      await reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const onDelete = () => {
    if (!title) return;
    if (!confirm(`Remove "${title.name}" from the catalog?`)) return;
    const deleteFiles = title.downloadedCount > 0 && confirm('Also delete the downloaded MP4 files from disk?');
    void run('delete', async () => {
      await api.deleteTitle(title.id, !deleteFiles);
      close();
    });
  };

  const season = title?.seasons.find((s) => s.id === seasonId) ?? title?.seasons[0];
  const isSeries = title?.type === 'series';
  const allEpisodes = title?.seasons.flatMap((s) => s.episodes) ?? [];
  const recommended = title ? recommend(title, titles) : [];
  const suggestion = title && !title.collection ? suggestions.find((s) => s.titleIds.includes(title.id)) : undefined;
  const sizeOnDisk = allEpisodes.reduce((sum, e) => sum + (e.hasLocalFile ? (e.fileSize ?? 0) : 0), 0);
  const titleWatched = title ? isWatched(title) : false;
  const seasonWatched = Boolean(season?.episodes.length) && Boolean(season?.episodes.every((e) => isFinished(e.progress)));
  const toggleEpisodeWatched = (episode: Episode) =>
    run('watched', () => api.setWatched({ episodeIds: [episode.id] }, !isFinished(episode.progress)));

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/70 px-2 py-8" onClick={close}>
      <div
        role="dialog"
        aria-modal="true"
        className="relative mx-auto w-full max-w-4xl overflow-hidden rounded-lg bg-flix-panel shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          aria-label="Close"
          onClick={close}
          className="absolute right-3 top-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-flix-panel/90 hover:bg-black"
        >
          <X size={20} />
        </button>

        {!title ? (
          <div className="p-16 text-center text-white/60">{error ?? 'Loading…'}</div>
        ) : (
          <>
            <div className="relative aspect-video max-h-[60vh] w-full">
              {title.thumbnail && (
                <img
                  src={heroImage(title.thumbnail) ?? undefined}
                  onLoad={fallbackToHq}
                  onError={fallbackToHq}
                  alt=""
                  className="h-full w-full object-cover"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-flix-panel via-flix-panel/20 to-transparent" />
              <div className="absolute bottom-6 left-6 right-6 md:left-10">
                <h2 className="mb-4 text-3xl font-black drop-shadow-lg md:text-4xl">{title.name}</h2>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={async () => navigate(`/watch/${(await api.playTarget(title.id)).episodeId}`)}
                    className="flex items-center gap-2 rounded bg-white px-6 py-2 font-semibold text-black hover:bg-white/80"
                  >
                    <Play size={20} fill="currentColor" /> Play
                  </button>
                  <NextInCollectionButton title={title} />
                  <IconAction
                    label={titleWatched ? 'Mark as unwatched' : 'Mark as watched'}
                    pressed={titleWatched}
                    onClick={() => run('watched', () => api.setWatched({ titleId: title.id }, !titleWatched))}
                  >
                    <Check size={18} strokeWidth={titleWatched ? 3 : 2} />
                  </IconAction>
                  <IconAction label="Download all" onClick={() => run('download', () => api.download({ titleId: title.id }))}>
                    <Download size={18} />
                  </IconAction>
                  <IconAction label={title.featured ? 'Unfeature' : 'Feature on home'} onClick={() => run('feature', () => api.updateTitle(title.id, { featured: !title.featured }))}>
                    <Star size={18} fill={title.featured ? 'currentColor' : 'none'} />
                  </IconAction>
                  <IconAction label="Edit" onClick={() => setEditing((v) => !v)}>
                    <Pencil size={18} />
                  </IconAction>
                  {title.seasons.some((s) => s.playlistId) && (
                    <IconAction label="Check playlist for new videos" onClick={() => run('refresh', () => api.refresh(title.id))}>
                      <RefreshCw size={18} className={busy === 'refresh' ? 'animate-spin' : ''} />
                    </IconAction>
                  )}
                  {local && (
                    <IconAction label="Remove from catalog" onClick={onDelete}>
                      <Trash2 size={18} />
                    </IconAction>
                  )}
                </div>
              </div>
            </div>

            <div className="px-6 pb-8 md:px-10">
              {error && <p className="mb-4 rounded bg-flix-red/20 px-3 py-2 text-sm text-red-200">{error}</p>}
              {editing ? (
                <EditTitleForm
                  title={title}
                  onDone={async () => {
                    setEditing(false);
                    await reload();
                  }}
                />
              ) : (
                <div className="grid gap-6 md:grid-cols-[2fr_1fr]">
                  <div>
                    <p className="mb-3 text-sm text-white/70">
                      {[
                        isSeries ? `${title.seasonCount} season${title.seasonCount === 1 ? '' : 's'}` : null,
                        formatDuration(title.totalDuration),
                        `${title.downloadedCount}/${title.episodeCount} downloaded`,
                        sizeOnDisk ? formatBytes(sizeOnDisk) : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    <p className="whitespace-pre-line text-sm leading-relaxed text-white/90 line-clamp-6">
                      {title.description || 'No description.'}
                    </p>
                    <CollectionInfo title={title} />
                    {suggestion && (
                      <div className="mt-4">
                        <SuggestionPrompt suggestion={suggestion} onDone={refreshSuggestions} />
                      </div>
                    )}
                  </div>
                  <div className="space-y-2 text-sm">
                    {title.channel && (
                      <Meta label="Channel">
                        <ChannelLink channel={title.channel} />
                      </Meta>
                    )}
                    {title.tags.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-white/50">Genres: </span>
                        {title.tags.map((tag) => (
                          <GenreLink key={tag} genre={tag} />
                        ))}
                      </div>
                    )}
                    <a href={title.sourceUrl} target="_blank" rel="noreferrer" className="block text-white/50 hover:text-white">
                      Open on YouTube ↗
                    </a>
                  </div>
                </div>
              )}

              {(isSeries || allEpisodes.length > 1) && season && (
                <div className="mt-8">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <h3 className="text-xl font-bold">{isSeries ? 'Episodes' : 'Parts'}</h3>
                    <div className="flex items-center gap-2">
                      {isSeries && title.seasons.length > 1 && (
                        <select
                          value={season.id}
                          onChange={(e) => setSeasonId(Number(e.target.value))}
                          className="rounded border border-white/30 bg-black px-3 py-1.5 text-sm"
                        >
                          {title.seasons.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name} ({s.episodes.length})
                            </option>
                          ))}
                        </select>
                      )}
                      {isSeries && !editingEpisodes && (
                        <button
                          type="button"
                          onClick={() => run('watched', () => api.setWatched({ seasonId: season.id }, !seasonWatched))}
                          className="flex items-center gap-2 rounded bg-white/15 px-3 py-1.5 text-sm hover:bg-white/25"
                        >
                          <Check size={16} aria-hidden /> {seasonWatched ? 'Mark season unwatched' : 'Mark season watched'}
                        </button>
                      )}
                      {isSeries && (
                        <button
                          type="button"
                          aria-pressed={editingEpisodes}
                          onClick={() => setEditingEpisodes((v) => !v)}
                          className={`flex items-center gap-2 rounded px-3 py-1.5 text-sm ${
                            editingEpisodes ? 'bg-white text-black hover:bg-white/80' : 'bg-white/15 hover:bg-white/25'
                          }`}
                        >
                          <ListOrdered size={16} aria-hidden /> {editingEpisodes ? 'Done' : 'Edit episodes'}
                        </button>
                      )}
                    </div>
                  </div>
                  {isSeries && editingEpisodes ? (
                    <EpisodeEditor season={season} local={local} removable={title.episodeCount > 1} run={run} />
                  ) : (
                    <ol className="divide-y divide-white/10 border-t border-white/10">
                      {season.episodes.map((ep) => (
                        <EpisodeRow key={ep.id} episode={ep} onPlay={() => navigate(`/watch/${ep.id}`)} onToggleWatched={() => toggleEpisodeWatched(ep)} />
                      ))}
                    </ol>
                  )}
                </div>
              )}

              {!isSeries && allEpisodes.length === 1 && (
                <div className="mt-6">
                  <div className="flex items-center gap-3 text-sm text-white/70">
                    <span>Local copy:</span>
                    <DownloadControl episode={allEpisodes[0]} />
                  </div>
                  <DownloadError episode={allEpisodes[0]} className="mt-2" />
                </div>
              )}

              {recommended.length > 0 && (
                <section className="mt-10">
                  <h3 className="mb-1 flex items-center gap-2 text-xl font-bold">
                    <Sparkles size={20} aria-hidden /> Recommended
                  </h3>
                  <p className="mb-4 text-sm text-white/50">Same genre or same channel</p>
                  {/* Bottom padding leaves room for the hover card under the last line. */}
                  <div className="grid grid-cols-2 gap-x-2 gap-y-14 pb-14 sm:grid-cols-3 md:grid-cols-4">
                    {recommended.map((t) => (
                      <TitleCard key={t.id} title={t} wide />
                    ))}
                  </div>
                </section>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function IconAction({
  label,
  onClick,
  pressed,
  children,
}: {
  label: string;
  onClick: () => void;
  /** For on/off actions such as "watched": filled while on. */
  pressed?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      onClick={onClick}
      className={`flex h-10 w-10 items-center justify-center rounded-full border-2 hover:border-white ${
        pressed ? 'border-white bg-white text-black' : 'border-white/50 bg-black/40'
      }`}
    >
      {children}
    </button>
  );
}

function Meta({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <p>
      <span className="text-white/50">{label}: </span>
      {children}
    </p>
  );
}

function EpisodeRow({ episode, onPlay, onToggleWatched }: { episode: Episode; onPlay: () => void; onToggleWatched: () => void }) {
  const percent = progressPercent(episode.progress, episode.duration);
  const watched = isFinished(episode.progress);
  return (
    <li className="group flex cursor-pointer items-center gap-4 rounded px-2 py-4 hover:bg-white/5" onClick={onPlay}>
      <span className="w-6 shrink-0 text-center text-xl text-white/60">{episode.position}</span>
      <div className="relative w-32 shrink-0 overflow-hidden rounded md:w-40">
        <img src={episode.thumbnail ?? undefined} alt="" loading="lazy" className="aspect-video w-full object-cover" />
        <div className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition group-hover:opacity-100">
          <Play size={28} fill="currentColor" />
        </div>
        {percent > 0 && (
          <div className="absolute inset-x-0 bottom-0 h-1 bg-white/30">
            <div className="h-full bg-flix-red" style={{ width: `${percent}%` }} />
          </div>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <p className="truncate font-semibold">{episode.name}</p>
          <span className="shrink-0 text-sm text-white/60">{formatDuration(episode.duration)}</span>
        </div>
        <p className="mt-1 line-clamp-2 text-sm text-white/60">{episode.description}</p>
        <DownloadError episode={episode} className="mt-1" />
      </div>
      <div className="flex shrink-0 items-center gap-1" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          title={watched ? 'Mark as unwatched' : 'Mark as watched'}
          aria-label={watched ? 'Mark as unwatched' : 'Mark as watched'}
          aria-pressed={watched}
          onClick={onToggleWatched}
          className={`flex h-8 w-8 items-center justify-center rounded-full border ${
            watched ? 'border-white bg-white text-black' : 'border-white/30 text-white/50 hover:border-white hover:text-white'
          }`}
        >
          <Check size={16} strokeWidth={watched ? 3 : 2} />
        </button>
        <DownloadControl episode={episode} />
      </div>
    </li>
  );
}
