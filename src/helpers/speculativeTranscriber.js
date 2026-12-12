// Decodes a dictation while it is still being spoken: each pause closes a segment and
// sends it to the local engine, so only the words after the last pause are left at stop.
// Counted in the capture worklet's buffers, 50 ms each.
const PAUSE_FRAMES = 12; // 600 ms: a sentence end, not a breath inside one
const MIN_SEGMENT_FRAMES = 60; // 3 s: shorter clips lose context and gain nothing
const MIN_QUIET_RMS = 0.003;

function rmsOf(chunk) {
  let sum = 0;
  for (let i = 0; i < chunk.length; i++) sum += chunk[i] * chunk[i];
  return Math.sqrt(sum / (chunk.length || 1)) / 0x8000;
}

function concat(chunks) {
  const samples = new Int16Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    samples.set(chunk, offset);
    offset += chunk.length;
  }
  return samples;
}

export class SpeculativeTranscriber {
  // `decode(samples, priorText)` resolves to the segment's text ("" for silence) and throws on failure.
  constructor(decode) {
    this._decode = decode;
    this._segment = [];
    this._quiet = 0;
    this._speech = 0;
    this._loudest = 0;
    this._results = [];
    this._queue = Promise.resolve();
    this._failed = false;
    this._samples = 0;
  }

  push(chunk) {
    if (this._failed) return;
    this._segment.push(chunk);
    this._samples += chunk.length;
    const rms = rmsOf(chunk);
    // Relative to this speaker's own level, since the mic has no fixed gain.
    this._loudest = Math.max(this._loudest * 0.998, rms);
    if (rms < Math.max(MIN_QUIET_RMS, this._loudest * 0.12)) this._quiet++;
    else {
      this._quiet = 0;
      this._speech++;
    }
    if (
      this._quiet >= PAUSE_FRAMES &&
      this._speech > 0 &&
      this._segment.length >= MIN_SEGMENT_FRAMES
    )
      this._cut();
  }

  // Half the pause stays with each side, so neither loses an edge of a word.
  _cut() {
    const keep = this._segment.splice(this._segment.length - Math.floor(PAUSE_FRAMES / 2));
    this._enqueue(this._segment);
    this._segment = keep;
    this._quiet = keep.length;
    this._speech = 0;
  }

  _enqueue(chunks) {
    const index = this._results.push("") - 1;
    // One at a time: parallel decodes would compete for the same cores.
    this._queue = this._queue.then(async () => {
      if (this._failed) return;
      try {
        this._results[index] = (await this._decode(concat(chunks), this._text(index))).trim();
      } catch {
        this._failed = true;
      }
    });
  }

  // The whole transcript, or null when the caller must decode the recording itself:
  // nothing was decoded early, a segment failed, or the copy isn't `totalSamples` long.
  async finish(totalSamples) {
    if (this._failed || this._results.length === 0 || this._samples !== totalSamples) {
      this.cancel();
      return null;
    }
    if (this._speech > 0) this._enqueue(this._segment);
    this._segment = [];
    await this._queue;
    if (this._failed) return null;
    return this._text(this._results.length, { last: true }) || null;
  }

  _text(count, { last = false } = {}) {
    const texts = this._results.slice(0, count).filter(Boolean);
    // The model ends every segment with a full stop, even one cut mid-sentence. Without
    // it the cleanup model puts the sentences back together, which is why callers only
    // use this ahead of a cleanup pass.
    return texts
      .map((t, i) => (i < texts.length - 1 || !last ? t.replace(/\.$/, "") : t))
      .join(" ");
  }

  cancel() {
    this._failed = true;
    this._segment = [];
  }
}
