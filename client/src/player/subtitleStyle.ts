// How subtitles look. Saved per device (a TV and a phone want different sizes), like the volume.
import type { CSSProperties } from 'react';

export type SubtitleFont = 'sans' | 'serif' | 'mono' | 'rounded' | 'casual';
export type SubtitleEdge = 'none' | 'outline' | 'shadow' | 'raised' | 'depressed';

export interface SubtitleStyle {
  font: SubtitleFont;
  /** Percent of the normal size, 50 to 200. */
  size: number;
  color: string;
  /** 0 to 1. */
  textOpacity: number;
  background: string;
  /** 0 (no box) to 1 (solid). */
  backgroundOpacity: number;
  edge: SubtitleEdge;
  position: 'bottom' | 'top';
  /** Distance from the bottom or top edge, in percent of the player height (2 to 40). */
  offset: number;
}

export const DEFAULT_SUBTITLE_STYLE: SubtitleStyle = {
  font: 'sans',
  size: 100,
  color: '#ffffff',
  textOpacity: 1,
  background: '#000000',
  backgroundOpacity: 0.6,
  edge: 'none',
  position: 'bottom',
  offset: 10,
};

export const FONTS: Record<SubtitleFont, { label: string; family: string }> = {
  sans: { label: 'Sans', family: 'system-ui, "Segoe UI", Roboto, Arial, sans-serif' },
  serif: { label: 'Serif', family: 'Georgia, "Times New Roman", serif' },
  mono: { label: 'Monospace', family: 'Consolas, "Courier New", monospace' },
  rounded: { label: 'Rounded', family: '"Arial Rounded MT Bold", "Varela Round", "Nunito", system-ui, sans-serif' },
  casual: { label: 'Casual', family: '"Comic Sans MS", "Comic Neue", "Chalkboard SE", cursive' },
};

export const EDGES: Record<SubtitleEdge, string> = {
  none: 'None',
  outline: 'Outline',
  shadow: 'Drop shadow',
  raised: 'Raised',
  depressed: 'Depressed',
};

/** What a preset sets: how the text looks. Where it sits (position and distance) stays the viewer's own. */
export type SubtitleLook = Omit<SubtitleStyle, 'position' | 'offset'>;

export interface SubtitlePreset {
  id: string;
  label: string;
  description: string;
  look: SubtitleLook;
}

/**
 * Well-known subtitle looks. Streaming services use plain white sans-serif text with a shadow; broadcast
 * captions (BBC, Ofcom guidance) use white or yellow on a solid black box for contrast; DVDs and many
 * films burn in yellow text with a dark outline.
 */
export const SUBTITLE_PRESETS: SubtitlePreset[] = [
  {
    id: 'default',
    label: 'Default',
    description: 'White on a soft black box',
    look: { font: 'sans', size: 100, color: '#ffffff', textOpacity: 1, background: '#000000', backgroundOpacity: 0.6, edge: 'none' },
  },
  {
    id: 'streaming',
    label: 'Streaming',
    description: 'White text with a drop shadow, no box',
    look: { font: 'sans', size: 100, color: '#ffffff', textOpacity: 1, background: '#000000', backgroundOpacity: 0, edge: 'shadow' },
  },
  {
    id: 'classic-yellow',
    label: 'Classic yellow',
    description: 'Yellow text with a black outline, no box',
    look: { font: 'sans', size: 100, color: '#ffeb3b', textOpacity: 1, background: '#000000', backgroundOpacity: 0, edge: 'outline' },
  },
  {
    id: 'outline',
    label: 'White outline',
    description: 'White text with a black outline, no box',
    look: { font: 'sans', size: 100, color: '#ffffff', textOpacity: 1, background: '#000000', backgroundOpacity: 0, edge: 'outline' },
  },
  {
    id: 'video-site',
    label: 'Video site',
    description: 'White on a dark see-through box',
    look: { font: 'sans', size: 100, color: '#ffffff', textOpacity: 1, background: '#080808', backgroundOpacity: 0.75, edge: 'none' },
  },
  {
    id: 'tv-captions',
    label: 'TV captions',
    description: 'White monospace on a solid black box',
    look: { font: 'mono', size: 100, color: '#ffffff', textOpacity: 1, background: '#000000', backgroundOpacity: 1, edge: 'none' },
  },
  {
    id: 'high-contrast',
    label: 'High contrast',
    description: 'Large yellow text on a solid black box',
    look: { font: 'sans', size: 130, color: '#ffff00', textOpacity: 1, background: '#000000', backgroundOpacity: 1, edge: 'none' },
  },
  {
    id: 'cinema',
    label: 'Cinema',
    description: 'White serif text with a soft shadow',
    look: { font: 'serif', size: 100, color: '#ffffff', textOpacity: 1, background: '#000000', backgroundOpacity: 0, edge: 'raised' },
  },
  {
    id: 'anime',
    label: 'Anime',
    description: 'Bold rounded white text with an outline',
    look: { font: 'rounded', size: 110, color: '#ffffff', textOpacity: 1, background: '#000000', backgroundOpacity: 0, edge: 'outline' },
  },
  {
    id: 'large',
    label: 'Large and easy',
    description: 'Big white text on a dark box, for TVs across the room',
    look: { font: 'sans', size: 160, color: '#ffffff', textOpacity: 1, background: '#000000', backgroundOpacity: 0.8, edge: 'none' },
  },
];

/** The style with a preset's look; position and distance are kept. An unknown id changes nothing. */
export function applyPreset(style: SubtitleStyle, id: string): SubtitleStyle {
  const preset = SUBTITLE_PRESETS.find((p) => p.id === id);
  return preset ? { ...style, ...preset.look } : style;
}

const LOOK_KEYS = Object.keys(SUBTITLE_PRESETS[0].look) as (keyof SubtitleLook)[];

/** The preset whose look the style has exactly, or null once anything was changed by hand. */
export function matchingPreset(style: SubtitleStyle): string | null {
  // Colors compare case-blind: the color picker may write "#FFEB3B".
  const same = (look: SubtitleLook) =>
    LOOK_KEYS.every((k) => String(look[k]).toLowerCase() === String(style[k]).toLowerCase());
  return SUBTITLE_PRESETS.find((p) => same(p.look))?.id ?? null;
}

const STYLE_KEY = 'ytf.subtitleStyle';
const CHANGED = 'ytf-subtitle-style';
const HEX = /^#[0-9a-f]{6}$/i;

const clamp = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

/** Anything stored is checked field by field, so a bad value falls back to the default for that field only. */
export function cleanStyle(raw: unknown): SubtitleStyle {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof SubtitleStyle, unknown>>;
  const d = DEFAULT_SUBTITLE_STYLE;
  return {
    font: typeof s.font === 'string' && s.font in FONTS ? (s.font as SubtitleFont) : d.font,
    size: clamp(s.size, 50, 200, d.size),
    color: typeof s.color === 'string' && HEX.test(s.color) ? s.color : d.color,
    textOpacity: clamp(s.textOpacity, 0.25, 1, d.textOpacity),
    background: typeof s.background === 'string' && HEX.test(s.background) ? s.background : d.background,
    backgroundOpacity: clamp(s.backgroundOpacity, 0, 1, d.backgroundOpacity),
    edge: typeof s.edge === 'string' && s.edge in EDGES ? (s.edge as SubtitleEdge) : d.edge,
    position: s.position === 'top' ? 'top' : 'bottom',
    offset: clamp(s.offset, 2, 40, d.offset),
  };
}

export function loadSubtitleStyle(): SubtitleStyle {
  try {
    return cleanStyle(JSON.parse(localStorage.getItem(STYLE_KEY) ?? '{}'));
  } catch {
    return DEFAULT_SUBTITLE_STYLE;
  }
}

export function saveSubtitleStyle(style: SubtitleStyle): void {
  try {
    localStorage.setItem(STYLE_KEY, JSON.stringify(style));
  } catch {
    // storage unavailable (private window); the style just isn't remembered
  }
  window.dispatchEvent(new CustomEvent(CHANGED));
}

/** Calls back whenever the style is saved, in this tab. Returns the unsubscribe function. */
export function onSubtitleStyleChange(callback: () => void): () => void {
  window.addEventListener(CHANGED, callback);
  return () => window.removeEventListener(CHANGED, callback);
}

function rgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function edgeShadow(edge: SubtitleEdge): string {
  const dark = 'rgba(0, 0, 0, 0.9)';
  const light = 'rgba(255, 255, 255, 0.6)';
  switch (edge) {
    case 'outline':
      return [`-1px -1px 0 ${dark}`, `1px -1px 0 ${dark}`, `-1px 1px 0 ${dark}`, `1px 1px 0 ${dark}`, `0 0 2px ${dark}`].join(', ');
    case 'shadow':
      return `2px 2px 3px ${dark}`;
    case 'raised':
      return `-1px -1px 0 ${light}, 1px 1px 0 ${dark}`;
    case 'depressed':
      return `1px 1px 0 ${light}, -1px -1px 0 ${dark}`;
    default:
      return 'none';
  }
}

/**
 * Styles for the caption box and its text. `scale` is the base font size in px for 100%, so the
 * preview and the player can each pass their own height.
 */
export function captionCss(style: SubtitleStyle, scale: number): { area: CSSProperties; text: CSSProperties } {
  return {
    area: style.position === 'top' ? { top: `${style.offset}%` } : { bottom: `${style.offset}%` },
    text: {
      fontFamily: FONTS[style.font].family,
      fontSize: `${(scale * style.size) / 100}px`,
      lineHeight: 1.3,
      color: rgba(style.color, style.textOpacity),
      backgroundColor: rgba(style.background, style.backgroundOpacity),
      textShadow: edgeShadow(style.edge),
      padding: '0.1em 0.4em',
      borderRadius: '0.15em',
      boxDecorationBreak: 'clone',
      WebkitBoxDecorationBreak: 'clone',
      whiteSpace: 'pre-wrap',
    },
  };
}
