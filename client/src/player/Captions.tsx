// Official subtitles: which languages an episode has, the one chosen on this device, and the overlay
// that draws them in the chosen style.
import { Check, Loader2, RefreshCw, Type } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import type { SubtitleInfo } from '../types';
import { captionCss, loadSubtitleStyle, onSubtitleStyleChange } from './subtitleStyle';
import { linesAt, parseVtt, type Cue } from './vtt';

const LANG_KEY = 'ytf.captions';
export const OFF = 'off';

function loadChoice(): string {
  try {
    return localStorage.getItem(LANG_KEY) || OFF;
  } catch {
    return OFF;
  }
}

function saveChoice(lang: string): void {
  try {
    localStorage.setItem(LANG_KEY, lang);
  } catch {
    // storage unavailable; the choice lasts for this episode only
  }
}

const displayNames = (() => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' });
  } catch {
    return null;
  }
})();

/** "pt-BR" → "Portuguese (Brazil)". Falls back to the code itself. */
export function languageName(code: string): string {
  try {
    return displayNames?.of(code) ?? code;
  } catch {
    return code;
  }
}

/** The language to show for a saved choice: the same code, else the same base language ("pt" for "pt-BR"). */
function pick(choice: string, languages: string[]): string {
  if (choice === OFF) return OFF;
  if (languages.includes(choice)) return choice;
  const base = choice.split('-')[0].toLowerCase();
  return languages.find((l) => l.split('-')[0].toLowerCase() === base) ?? OFF;
}

export interface Captions {
  /** null while the list is loading. */
  info: SubtitleInfo | null;
  lang: string;
  cues: Cue[];
  choose: (lang: string) => void;
  /** Turns captions on with the last language used (or the first one), or off. */
  toggle: () => void;
  recheck: () => void;
  checking: boolean;
}

export function useCaptions(episodeId: number): Captions {
  const [info, setInfo] = useState<SubtitleInfo | null>(null);
  const [lang, setLang] = useState(OFF);
  const [cues, setCues] = useState<Cue[]>([]);
  const [checking, setChecking] = useState(false);

  const apply = useCallback((next: SubtitleInfo) => {
    setInfo(next);
    setLang(pick(loadChoice(), next.languages));
  }, []);

  useEffect(() => {
    let cancelled = false;
    setInfo(null);
    setLang(OFF);
    api
      .subtitles(episodeId)
      .then((next) => !cancelled && apply(next))
      .catch((err: Error) => !cancelled && setInfo({ languages: [], checked: false, error: err.message }));
    return () => {
      cancelled = true;
    };
  }, [episodeId, apply]);

  useEffect(() => {
    setCues([]);
    if (lang === OFF) return;
    const controller = new AbortController();
    fetch(api.subtitleUrl(episodeId, lang), { signal: controller.signal })
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error(res.statusText))))
      .then((text) => setCues(parseVtt(text)))
      .catch(() => undefined);
    return () => controller.abort();
  }, [episodeId, lang]);

  const choose = useCallback((next: string) => {
    saveChoice(next);
    setLang(next);
  }, []);

  const toggle = useCallback(() => {
    const languages = info?.languages ?? [];
    if (lang !== OFF) return choose(OFF);
    const remembered = pick(loadChoice(), languages);
    const next = remembered !== OFF ? remembered : languages[0];
    if (next) choose(next);
  }, [info, lang, choose]);

  const recheck = useCallback(() => {
    setChecking(true);
    api
      .checkSubtitles(episodeId)
      .then(apply)
      .catch((err: Error) => setInfo({ languages: [], checked: false, error: err.message }))
      .finally(() => setChecking(false));
  }, [episodeId, apply]);

  return { info, lang, cues, choose, toggle, recheck, checking };
}

/** Follows the saved subtitle style, including changes made in the style editor while playing. */
export function useSubtitleStyle() {
  const [style, setStyle] = useState(loadSubtitleStyle);
  useEffect(() => onSubtitleStyleChange(() => setStyle(loadSubtitleStyle())), []);
  return style;
}

/** Base text size for 100%: about 4.5% of the player height, never tiny on a phone. */
const baseSize = (height: number) => Math.max(14, Math.round(height * 0.045));

export function CaptionOverlay({ cues, time, lifted }: { cues: Cue[]; time: number; lifted: boolean }) {
  const style = useSubtitleStyle();
  const [height, setHeight] = useState(() => window.innerHeight);
  useEffect(() => {
    const onResize = () => setHeight(window.innerHeight);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const lines = linesAt(cues, time);
  if (!lines.length) return null;
  const css = captionCss(style, baseSize(height));
  // Keep bottom captions clear of the controls while they are showing.
  const area = lifted && style.position === 'bottom' ? { bottom: `${Math.max(style.offset, 24)}%` } : css.area;
  return (
    <div className="pointer-events-none absolute inset-x-0 flex justify-center px-[6%] transition-[bottom] duration-300" style={area}>
      <p className="max-w-full text-center" aria-live="off">
        {lines.map((line, i) => (
          <span key={i}>
            <span style={css.text}>{line}</span>
            {i < lines.length - 1 && <br />}
          </span>
        ))}
      </p>
    </div>
  );
}

export function CaptionsMenu({ captions, onStyle }: { captions: Captions; onStyle: () => void }) {
  const { info, lang, choose, recheck, checking } = captions;
  const row = (selected: boolean) =>
    `flex w-full items-center gap-2 rounded px-3 py-2 text-left text-sm ${selected ? 'font-bold' : 'text-white/80 hover:bg-white/15'}`;

  return (
    <div className="absolute bottom-full right-0 mb-3 w-64 rounded bg-black/90 p-2 shadow-xl" onClick={(e) => e.stopPropagation()}>
      <p className="px-3 pb-2 pt-1 text-sm font-semibold text-white/70">Subtitles</p>
      {info === null ? (
        <p className="flex items-center gap-2 px-3 py-2 text-sm text-white/70">
          <Loader2 size={16} className="animate-spin" /> Looking for subtitles…
        </p>
      ) : (
        <div className="max-h-64 overflow-y-auto">
          <button type="button" onClick={() => choose(OFF)} className={row(lang === OFF)}>
            <Check size={16} className={lang === OFF ? '' : 'invisible'} /> Off
          </button>
          {info.languages.map((code) => (
            <button key={code} type="button" onClick={() => choose(code)} className={row(lang === code)}>
              <Check size={16} className={lang === code ? '' : 'invisible'} /> {languageName(code)}
            </button>
          ))}
          {info.languages.length === 0 && (
            <p className="px-3 py-2 text-sm text-white/60">
              {info.checked ? 'No subtitles for this video.' : "Couldn't get the subtitles right now."}
            </p>
          )}
        </div>
      )}
      <div className="mt-1 border-t border-white/10 pt-1">
        <button type="button" onClick={recheck} disabled={checking || info === null} className={`${row(false)} disabled:opacity-50`}>
          <RefreshCw size={16} className={checking ? 'animate-spin' : ''} /> Check again
        </button>
        <button type="button" onClick={onStyle} className={row(false)}>
          <Type size={16} /> Subtitle style…
        </button>
      </div>
    </div>
  );
}
