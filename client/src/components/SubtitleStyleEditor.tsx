import { RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  applyPreset,
  captionCss,
  DEFAULT_SUBTITLE_STYLE,
  EDGES,
  FONTS,
  loadSubtitleStyle,
  matchingPreset,
  onSubtitleStyleChange,
  saveSubtitleStyle,
  SUBTITLE_PRESETS,
  type SubtitleEdge,
  type SubtitleFont,
  type SubtitleStyle,
} from '../player/subtitleStyle';

const SAMPLE = ['This is how your subtitles will look.', 'Assim ficam as suas legendas.'];

/** Edits the subtitle style for this device. Every change is saved and shown in the player at once. */
export function SubtitleStyleEditor({ compact = false }: { compact?: boolean }) {
  const [style, setStyle] = useState(loadSubtitleStyle);
  useEffect(() => onSubtitleStyleChange(() => setStyle(loadSubtitleStyle())), []);
  const update = (patch: Partial<SubtitleStyle>) => saveSubtitleStyle({ ...style, ...patch });

  return (
    <div className={`grid gap-5 ${compact ? '' : 'lg:grid-cols-[1fr_minmax(0,420px)]'}`}>
      <Preview style={style} />
      <div className="space-y-4 text-sm">
        <Presets style={style} />
        <Field label="Font">
          <select value={style.font} onChange={(e) => update({ font: e.target.value as SubtitleFont })} className={select}>
            {Object.entries(FONTS).map(([value, f]) => (
              <option key={value} value={value}>
                {f.label}
              </option>
            ))}
          </select>
        </Field>
        <Range label="Size" value={style.size} min={50} max={200} step={10} unit="%" onChange={(size) => update({ size })} />
        <div className="grid grid-cols-2 gap-4">
          <Field label="Text color">
            <input type="color" value={style.color} onChange={(e) => update({ color: e.target.value })} className={swatch} />
          </Field>
          <Field label="Background color">
            <input type="color" value={style.background} onChange={(e) => update({ background: e.target.value })} className={swatch} />
          </Field>
        </div>
        <Range
          label="Text opacity"
          value={Math.round(style.textOpacity * 100)}
          min={25}
          max={100}
          step={5}
          unit="%"
          onChange={(v) => update({ textOpacity: v / 100 })}
        />
        <Range
          label="Background opacity"
          value={Math.round(style.backgroundOpacity * 100)}
          min={0}
          max={100}
          step={5}
          unit="%"
          onChange={(v) => update({ backgroundOpacity: v / 100 })}
        />
        <Field label="Edge">
          <select value={style.edge} onChange={(e) => update({ edge: e.target.value as SubtitleEdge })} className={select}>
            {Object.entries(EDGES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Position">
            <select value={style.position} onChange={(e) => update({ position: e.target.value as SubtitleStyle['position'] })} className={select}>
              <option value="bottom">Bottom</option>
              <option value="top">Top</option>
            </select>
          </Field>
          <Range label="Distance from edge" value={style.offset} min={2} max={40} step={1} unit="%" onChange={(offset) => update({ offset })} />
        </div>
        <button
          type="button"
          onClick={() => saveSubtitleStyle(DEFAULT_SUBTITLE_STYLE)}
          className="flex items-center gap-2 rounded bg-white/10 px-3 py-2 hover:bg-white/20"
        >
          <RotateCcw size={16} /> Reset to default
        </button>
      </div>
    </div>
  );
}

const select = 'w-full rounded border border-white/20 bg-black/60 px-3 py-2 outline-none focus:border-white/60';
const swatch = 'h-10 w-full cursor-pointer rounded border border-white/20 bg-black/60 p-1';

/** One tap picks a well-known look; the controls below fine-tune it. Position and distance stay as they are. */
function Presets({ style }: { style: SubtitleStyle }) {
  const active = matchingPreset(style);
  return (
    <div className="space-y-1.5">
      <span className="text-white/70">Presets</span>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="group" aria-label="Subtitle presets">
        {SUBTITLE_PRESETS.map((preset) => {
          // A small sample drawn exactly like the player would, on a busy background like a real picture.
          const sample = captionCss({ ...style, ...preset.look }, 13).text;
          const pressed = active === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              aria-pressed={pressed}
              title={preset.description}
              onClick={() => saveSubtitleStyle(applyPreset(style, preset.id))}
              className={`overflow-hidden rounded border text-left transition ${
                pressed ? 'border-white ring-1 ring-white' : 'border-white/20 hover:border-white/60'
              }`}
            >
              <span className="flex h-12 items-center justify-center bg-gradient-to-br from-sky-900 via-slate-600 to-amber-600 px-1">
                <span style={sample}>Subtitles</span>
              </span>
              <span className="block truncate px-2 py-1 text-xs">{preset.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-white/70">{label}</span>
      {children}
    </label>
  );
}

function Range({
  label,
  value,
  min,
  max,
  step,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (value: number) => void;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="flex justify-between text-white/70">
        {label} <span className="tabular-nums text-white">{`${value}${unit}`}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-flix-red"
      />
    </label>
  );
}

/** A 16:9 frame that draws the sample the same way the player does, scaled to the frame's height. */
function Preview({ style }: { style: SubtitleStyle }) {
  const frame = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(200);
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setHeight(el.clientHeight || 200));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // Same rule as the player (4.5% of the height), so the preview is the player in miniature.
  const css = captionCss(style, Math.max(8, Math.round(height * 0.045)));
  return (
    <div
      ref={frame}
      className="relative aspect-video w-full overflow-hidden rounded bg-gradient-to-br from-sky-900 via-slate-700 to-amber-700"
      aria-label="Subtitle preview"
    >
      <div className="absolute inset-x-0 flex justify-center px-[6%]" style={css.area}>
        <p className="text-center">
          {SAMPLE.map((line, i) => (
            <span key={line}>
              <span style={css.text}>{line}</span>
              {i < SAMPLE.length - 1 && <br />}
            </span>
          ))}
        </p>
      </div>
    </div>
  );
}
