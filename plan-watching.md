# Plan: subtitles, speed and audio language, watched marks

STATUS: APPROVED (2026-11-28)

ROADMAP items 3, 4 and 7. Branch: `feat/watching`.

## What already exists

- The player already has a speed menu (0.5× to 2×) that works for local files and YouTube. It does
  not remember the choice, and it has no keyboard shortcut.
- "Finished" already means progress at 95% or more of the duration (`isFinished` in `repo.ts`).
  "Continue watching" and resume already use it.

## 3. Subtitles

**Official subtitles only.** YouTube's auto-generated and auto-translated captions are never used:
yt-dlp gets `--write-subs` and never `--write-auto-subs`. A video without official subtitles simply
has none, and the CC menu says "No subtitles for this video".

**One source for both kinds of video.** The server fetches the subtitles with yt-dlp and the
player draws them itself. So downloaded videos and videos still playing from YouTube look the same,
and both follow your subtitle style. YouTube's own captions inside its player stay off.

- **Fetching:** `--skip-download --write-subs --sub-langs all,-live_chat --convert-subs vtt`. This
  takes every official language (usually only a few), so there's no language setting to configure.
  - **Downloaded videos:** fetched in a separate run right after the video finishes. A failed or
    rate-limited request never fails the video download.
  - **Videos not downloaded yet, or downloaded before this change:** fetched the first time the
    episode is played, and kept for next time.
  - A video with no official subtitles is remembered as "none". A "Check again" item in the CC menu
    retries it.
- **Files:**
  - subtitles are saved as `<youtubeId>.<lang>.vtt` in a `subtitles` folder inside the download
    folder;
  - deleting a video's file keeps its subtitles, because they are tiny and still used when
    streaming from YouTube;
  - removing the episode or title deletes them once no other episode uses that video.
- **Server:**
  - `GET /episodes/:id/subtitles` lists the languages, and fetches them first if they were never
    fetched.
  - `GET /episodes/:id/subtitles/:lang` serves one `.vtt`. The language code is checked against a
    strict pattern, so it can't reach other files.
- **Player:**
  - a "CC" button opens a menu: Off, plus each language;
  - the choice is remembered on the device, and the next episode uses the same language when it
    has it;
  - captions are drawn as an overlay by our player, not by the browser or YouTube. This is what
    makes the style editor work everywhere.

**Subtitle style editor**

- Open it from the CC menu ("Subtitle style…") or from Settings → Subtitles.
- **Options:**
  - font: Sans, Serif, Monospace, Rounded and Casual;
  - size: 50% to 200%;
  - text color, and text opacity;
  - background color and opacity, from none to solid;
  - edge: none, outline, drop shadow, raised or depressed;
  - position: bottom or top, and the distance from the edge.
- **Live preview** on a sample frame while you edit, plus a "Reset to default" button.
- **Saved per device:** a TV and a phone usually want different sizes. It also works over the home
  network without a password change, because it is a viewing preference like volume.

## 4. Playback speed and audio language

- **Speed:**
  - the chosen speed is remembered on the device and carries to the next episode;
  - keyboard: `Shift + >` faster and `Shift + <` slower (YouTube's keys);
  - a small flash shows the new speed.
- **Audio language:** a new setting, *Preferred audio language*: "Original" (the default) or a
  language code such as `pt`.
  - Downloads ask yt-dlp for that dubbed audio track when YouTube has one (`ba[language^=pt]`),
    and fall back to the original audio when it doesn't.
  - It applies to new downloads. To change an already downloaded episode, delete its file and
    download it again; the setting's help text says so.
- **Limits:**
  - **Videos not downloaded yet:** there is no audio-language switch for these. The YouTube player
    has no public way to change the audio track.
  - **Downloaded videos:** a switch while playing isn't possible either. Browsers can't reliably
    switch between several audio tracks inside one MP4, so the language is chosen at download time.

## 7. Watched / unwatched

- **Storage:** "watched" reuses progress, so nothing new needs to move with the catalog.
  - **Mark watched** saves progress at the end of the episode (its duration). Continue watching,
    resume and the progress bars all treat the episode as finished.
  - **Mark unwatched** removes the episode's progress.
- **One route:** `POST /watched {watched, episodeIds | seasonId | titleId}`, allowed for the
  household like progress saving.
  - When several episodes are marked, they are timestamped in play order. "Continue watching"
    then offers the episode after the last one marked, and nothing when the whole series is
    marked.
  - An episode with an unknown duration still counts as finished.
- **Title list:** each title gets `watchedCount`, so the UI can tell a fully watched title.
- **UI:**
  - **Title details:** a ✓ button on each episode toggles watched; the season gets "Mark season as
    watched / unwatched"; the title gets "Mark as watched / unwatched" beside Play.
  - **Cards:** a small "Watched" check on fully watched titles.
  - **Series and Movies pages:** a "Hide watched" switch next to the genre and channel filters,
    remembered on the device.

## Tests (written first)

- **Server:**
  - subtitle args (official only: never `--write-auto-subs`) and paths;
  - the subtitle run failing doesn't fail the download;
  - "none" is remembered, and "Check again" retries;
  - subtitles are kept when only the file is deleted, removed with the last episode using that
    video, and kept while the video is shared;
  - the subtitle routes reject bad language codes and missing episodes;
  - the audio format string with and without a language;
  - the new settings validate and travel with the catalog;
  - mark and unmark for an episode, a season and a title;
  - continue watching after marking;
  - `watchedCount`.
- **Browser check on a throwaway catalog copy:**
  - captions show and switch, for both a downloaded and a YouTube episode;
  - the style editor changes font, size, colors, edge and position, and the preview matches the
    player;
  - speed is remembered;
  - watched marks and "Hide watched" work;
  - the phone layout still fits.

## Not included

- Auto-generated or auto-translated subtitles.
- Burning subtitles into the video, or editing their text or timing.
- Switching the audio track while playing.
- Per-profile watched state (that comes with ROADMAP item 1, Profiles).
