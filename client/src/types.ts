export type TitleType = 'movie' | 'series';
export type DownloadStatus = 'none' | 'queued' | 'downloading' | 'paused' | 'done' | 'error';

export interface Progress {
  seconds: number;
  duration: number | null;
}

export interface Episode {
  id: number;
  seasonId: number;
  youtubeId: string;
  name: string;
  description: string;
  duration: number | null;
  thumbnail: string | null;
  position: number;
  uploadDate: string | null;
  downloadStatus: DownloadStatus;
  downloadError: string | null;
  fileSize: number | null;
  hasLocalFile: boolean;
  progress: Progress | null;
}

export interface Season {
  id: number;
  number: number;
  name: string;
  playlistId: string | null;
  /** playlist: YouTube's order; reversed: upside down; manual: the user's own order. */
  orderMode: 'playlist' | 'reversed' | 'manual';
  /** Videos removed from this season; a playlist check does not add them back. */
  removed: { youtubeId: string; name: string }[];
  episodes: Episode[];
}

export interface TitleSummary {
  id: number;
  type: TitleType;
  name: string;
  description: string;
  thumbnail: string | null;
  channel: string | null;
  tags: string[];
  featured: boolean;
  addedAt: string;
  seasonCount: number;
  episodeCount: number;
  totalDuration: number;
  downloadedCount: number;
  /** Episodes watched to the end (or marked watched). Equal to episodeCount when the whole title is watched. */
  watchedCount: number;
  /** Set when this movie is part of a collection. */
  collection: CollectionRef | null;
}

export interface CollectionRef {
  id: number;
  name: string;
  /** 1-based place of this movie in the collection. */
  position: number;
  size: number;
}

export interface Collection {
  id: number;
  name: string;
  titleIds: number[];
}

/** Movies the app thinks belong together, offered as a collection. */
export interface CollectionSuggestion {
  name: string;
  titleIds: number[];
}

export interface TitleDetail extends TitleSummary {
  sourceUrl: string;
  seasons: Season[];
}

export interface TitleRef {
  id: number;
  name: string;
  type: TitleType;
  thumbnail: string | null;
}

export interface ContinueItem {
  episode: Episode;
  title: TitleRef;
  seasonNumber: number;
}

export interface EpisodeContext {
  episode: Episode;
  title: TitleRef;
  season: { id: number; number: number; name: string };
  nextEpisodeId: number | null;
  /** Set when `nextEpisodeId` starts the next movie of a collection. */
  nextTitle: { id: number; name: string } | null;
}

export interface VideoMeta {
  youtubeId: string;
  title: string;
  description: string;
  duration: number | null;
  thumbnail: string;
  channel: string | null;
}

export interface Preview {
  parsed: { videoId: string | null; playlistId: string | null };
  source:
    | { kind: 'video'; video: VideoMeta }
    | { kind: 'playlist'; playlist: { playlistId: string; title: string; description: string; channel: string | null; thumbnail: string | null; entries: VideoMeta[] } };
  detectedSeasons: number | null;
}

export interface DownloadUpdate {
  episodeId: number;
  status: DownloadStatus;
  percent: number | null;
  speed: number | null;
  eta: number | null;
  stage: number | 'merging' | null;
  error: string | null;
}

export interface DownloadItem {
  episodeId: number;
  episodeName: string;
  titleId: number;
  titleName: string;
  seasonNumber: number;
  titleType: TitleType;
  thumbnail: string | null;
  status: DownloadStatus;
  error: string | null;
  fileSize: number | null;
  duration: number | null;
}

export interface StorageTitleRef {
  id: number;
  name: string;
  type: TitleType;
}

export interface StorageTitle extends StorageTitleRef {
  fileCount: number;
  bytes: number;
  /** What deleting actually frees: files no other title uses. */
  freeableBytes: number;
  /** Unfinished downloads that deleting would also cancel. */
  pendingCount: number;
  episodeIds: number[];
}

export interface StorageFile {
  name: string;
  bytes: number;
  episodeIds: number[];
  titles: StorageTitleRef[];
}

export interface StorageSummary {
  totalBytes: number;
  fileCount: number;
  split: { series: number; movie: number };
  titles: StorageTitle[];
  files: StorageFile[];
}

export type ImportMode = 'merge' | 'replace';

export interface ImportSummary {
  mode: ImportMode;
  incoming: { titles: number; episodes: number; withProgress: number };
  addedTitles: number;
  updatedTitles: number;
  addedEpisodes: number;
  progressUpdated: number;
  removedTitles: number;
  relinkedVideos: number;
  unlinked: { files: number; bytes: number };
  collectionsAdded: number;
  /** Set once an import has run; null for a preview. */
  backup: string | null;
}

export interface Settings {
  mediaDir: string;
  maxHeight: 360 | 480 | 720 | 1080 | 1440 | 2160;
  concurrency: number;
  autoDownload: boolean;
  cookiesFromBrowser: string;
  network: 'local' | 'home';
  /** Dubbed audio track to download when YouTube has one ("pt"); '' keeps the original audio. */
  audioLanguage: string;
}

/** Official subtitles of one episode. `checked` is false when fetching them failed (try again later). */
export interface SubtitleInfo {
  languages: string[];
  checked: boolean;
  error?: string;
}

export type WatchedScope = { episodeIds: number[] } | { seasonId: number } | { titleId: number };

export interface Me {
  /** True on the PC running youtube-flix; other devices get the household view. */
  local: boolean;
  authenticated: boolean;
  network: 'local' | 'home';
  hasPassword: boolean;
}

export interface NetworkInfo {
  addresses: { label: string; url: string }[];
}

export interface ToolInfo {
  ok: boolean;
  path: string;
  version: string | null;
}

export interface SystemInfo {
  tools: { ytDlp: ToolInfo; ffmpeg: ToolInfo };
  library: { files: number; bytes: number };
}
