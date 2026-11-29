// The player's subtitle helpers are plain TypeScript, so they are tested here with the server's runner.
import { describe, expect, it } from 'vitest';
import {
  applyPreset,
  cleanStyle,
  captionCss,
  DEFAULT_SUBTITLE_STYLE,
  matchingPreset,
  SUBTITLE_PRESETS,
} from '../../client/src/player/subtitleStyle.js';
import { linesAt, parseVtt, plainText } from '../../client/src/player/vtt.js';

const VTT = `WEBVTT
Kind: captions
Language: pt-BR

1
00:00:01.000 --> 00:00:03.500 align:start position:0%
Olá, <c.colorE5E5E5>mundo</c>
&amp; segunda linha

00:00:03.000 --> 00:00:05.000
Outra fala

01:00:00,250 --> 01:00:02,000
<i>Uma hora depois</i>`;

describe('parseVtt', () => {
  const cues = parseVtt(VTT);

  it('reads timings, including hours and commas, and drops the header', () => {
    expect(cues.map((c) => [c.start, c.end])).toEqual([
      [1, 3.5],
      [3, 5],
      [3600.25, 3602],
    ]);
  });

  it('keeps the lines as plain text', () => {
    expect(cues[0].lines).toEqual(['Olá, mundo', '& segunda linha']);
    expect(cues[2].lines).toEqual(['Uma hora depois']);
  });

  it('shows every cue covering a moment, and nothing between cues', () => {
    expect(linesAt(cues, 3.2)).toEqual(['Olá, mundo', '& segunda linha', 'Outra fala']);
    expect(linesAt(cues, 5)).toEqual([]);
    expect(linesAt(cues, 0.5)).toEqual([]);
  });

  it('ignores blocks without a timing line, and Windows line endings', () => {
    expect(parseVtt('WEBVTT\r\n\r\nNOTE hi\r\n\r\n00:01.000 --> 00:02.000\r\nA\r\n')).toEqual([{ start: 1, end: 2, lines: ['A'] }]);
  });

  it('decodes entities and strips timestamp tags', () => {
    expect(plainText('a <00:00:01.000><c>b</c> &lt;c&gt;')).toBe('a b <c>');
  });
});

describe('subtitle style', () => {
  it('keeps valid fields and replaces only the bad ones', () => {
    const style = cleanStyle({ font: 'serif', size: 900, color: 'red', textOpacity: 0.5, edge: 'glow', position: 'top', offset: -4 });
    expect(style).toEqual({
      ...DEFAULT_SUBTITLE_STYLE,
      font: 'serif',
      size: 200,
      textOpacity: 0.5,
      position: 'top',
      offset: 2,
    });
    expect(cleanStyle('nonsense')).toEqual(DEFAULT_SUBTITLE_STYLE);
  });

  it('turns the style into CSS for the given base size', () => {
    const { area, text } = captionCss({ ...DEFAULT_SUBTITLE_STYLE, size: 150, color: '#ff0000', backgroundOpacity: 0 }, 20);
    expect(area).toEqual({ bottom: '10%' });
    expect(text.fontSize).toBe('30px');
    expect(text.color).toBe('rgba(255, 0, 0, 1)');
    expect(text.backgroundColor).toBe('rgba(0, 0, 0, 0)');
  });
});

describe('subtitle presets', () => {
  it('each preset is a valid style with a unique id and a name', () => {
    expect(SUBTITLE_PRESETS.length).toBeGreaterThanOrEqual(6);
    expect(new Set(SUBTITLE_PRESETS.map((p) => p.id)).size).toBe(SUBTITLE_PRESETS.length);
    SUBTITLE_PRESETS.forEach((p) => {
      expect(p.label).not.toBe('');
      const applied = applyPreset(DEFAULT_SUBTITLE_STYLE, p.id);
      expect(cleanStyle(applied)).toEqual(applied);
    });
  });

  it('includes the classic yellow text with an outline and no box', () => {
    const yellow = SUBTITLE_PRESETS.find((p) => p.look.edge === 'outline' && p.look.backgroundOpacity === 0 && /^#ff[cdef]/i.test(p.look.color));
    expect(yellow).toBeDefined();
  });

  it('changes how the text looks but keeps where it sits on screen', () => {
    const mine = { ...DEFAULT_SUBTITLE_STYLE, position: 'top' as const, offset: 25 };
    const preset = SUBTITLE_PRESETS[2];
    const applied = applyPreset(mine, preset.id);
    expect(applied).toMatchObject({ ...preset.look, position: 'top', offset: 25 });
  });

  it('an unknown preset changes nothing', () => {
    const mine = { ...DEFAULT_SUBTITLE_STYLE, size: 140 };
    expect(applyPreset(mine, 'nope')).toEqual(mine);
  });

  it('tells which preset the current style matches, whatever the position', () => {
    const preset = SUBTITLE_PRESETS[3];
    expect(matchingPreset(applyPreset({ ...DEFAULT_SUBTITLE_STYLE, offset: 30 }, preset.id))).toBe(preset.id);
    expect(matchingPreset({ ...applyPreset(DEFAULT_SUBTITLE_STYLE, preset.id), size: 77 })).toBeNull();
  });

  it('the default style is one of the presets', () => {
    expect(matchingPreset(DEFAULT_SUBTITLE_STYLE)).not.toBeNull();
  });
});
