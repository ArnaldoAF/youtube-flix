// A small WebVTT reader: enough for YouTube's subtitles. Our player draws the text itself, so the
// subtitle style applies the same way to downloaded videos and to videos playing from YouTube.

export interface Cue {
  start: number;
  end: number;
  /** Plain text, one entry per line. Formatting tags are dropped. */
  lines: string[];
}

const TIMING = /^((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})\s+-->\s+((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})/;

function seconds(stamp: string): number {
  const parts = stamp.replace(',', '.').split(':').map(Number);
  return parts.reduce((total, part) => total * 60 + part, 0);
}

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&nbsp;': ' ', '&lrm;': '', '&rlm;': '' };

/** Drops <c>, <i>, <00:00:01.000> and similar tags, and decodes the few entities WebVTT allows. */
export function plainText(line: string): string {
  return line.replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|nbsp|lrm|rlm);/g, (m) => ENTITIES[m]);
}

export function parseVtt(text: string): Cue[] {
  const blocks = text.replace(/\r\n?/g, '\n').split(/\n{2,}/);
  const cues: Cue[] = [];
  for (const block of blocks) {
    const lines = block.split('\n');
    const at = lines.findIndex((l) => TIMING.test(l));
    if (at < 0) continue;
    const [, from, to] = TIMING.exec(lines[at]) as RegExpExecArray;
    const body = lines
      .slice(at + 1)
      .map(plainText)
      .map((l) => l.trim())
      .filter(Boolean);
    if (body.length) cues.push({ start: seconds(from), end: seconds(to), lines: body });
  }
  return cues.sort((a, b) => a.start - b.start);
}

/** The lines to show at `time`: every cue that covers it, without repeating a line. */
export function linesAt(cues: Cue[], time: number): string[] {
  const lines = cues.filter((c) => c.start <= time && time < c.end).flatMap((c) => c.lines);
  return lines.filter((l, i) => lines.indexOf(l) === i);
}
