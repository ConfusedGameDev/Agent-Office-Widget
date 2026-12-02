// Transcript watcher (PRD §5.2). Tails one session's JSONL transcript, reading only new bytes,
// and extracts what hooks don't carry: model, context size and the AI-written title.
// Growth also counts as activity, so long silent turns don't look stale.
import fs from 'node:fs/promises';
import type { TranscriptInfo } from './types.ts';

/** First read of an existing transcript only looks at its tail (they reach many MB). */
const FIRST_READ_MAX = 512 * 1024;
const CHUNK_MAX = 4 * 1024 * 1024;

export class TranscriptTail {
  private offset = -1;
  private partial = '';
  readonly path: string;

  constructor(path: string) {
    this.path = path;
  }

  /** Read whatever was appended since the last call. Returns null if the file can't be read. */
  async poll(): Promise<TranscriptInfo | null> {
    let size: number;
    try {
      size = (await fs.stat(this.path)).size;
    } catch {
      return null;
    }
    if (this.offset < 0) {
      this.offset = Math.max(0, size - FIRST_READ_MAX);
      this.partial = '';
      const info = await this.readFrom(size, this.offset > 0);
      return { ...info, grew: false };
    }
    if (size < this.offset) {
      this.offset = 0; // rewritten
      this.partial = '';
    }
    if (size === this.offset) return { grew: false };
    return this.readFrom(size, false);
  }

  private async readFrom(size: number, skipFirstLine: boolean): Promise<TranscriptInfo> {
    const start = Math.max(this.offset, size - CHUNK_MAX);
    const skipped = skipFirstLine || start > this.offset; // started mid-line
    if (start > this.offset) this.partial = '';
    const length = size - start;
    const fh = await fs.open(this.path, 'r');
    let text: string;
    try {
      const buf = Buffer.alloc(length);
      await fh.read(buf, 0, length, start);
      text = buf.toString('utf8');
    } finally {
      await fh.close();
    }
    this.offset = size;
    const lines = (this.partial + text).split('\n');
    this.partial = lines.pop() ?? '';
    if (skipped) lines.shift();
    return { ...parseTranscriptLines(lines), grew: true };
  }
}

export function parseTranscriptLines(lines: string[]): Omit<TranscriptInfo, 'grew'> {
  const info: Omit<TranscriptInfo, 'grew'> = {};
  for (const line of lines) {
    // Cheap pre-filter: transcripts hold large request blobs we never need to parse.
    const isAssistant = line.includes('"type":"assistant"');
    const isTitle = line.includes('"type":"ai-title"');
    if (!isAssistant && !isTitle) continue;
    let row: Record<string, any>;
    try {
      row = JSON.parse(line);
    } catch {
      continue;
    }
    if (row.type === 'ai-title' && typeof row.aiTitle === 'string') info.title = row.aiTitle;
    if (row.type === 'assistant' && !row.isSidechain && row.message) {
      if (typeof row.message.model === 'string' && !row.message.model.startsWith('<')) info.model = row.message.model;
      const u = row.message.usage;
      if (u && typeof u.input_tokens === 'number') {
        info.contextTokens = u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
      }
    }
  }
  return info;
}
