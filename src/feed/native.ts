// The musicd desktop app (Tauri) hears this computer's sound natively: Rust
// captures what the speakers play (on Linux the PipeWire/PulseAudio monitor;
// Windows and macOS are not built yet) and streams it here as raw PCM. A small worklet turns it
// back into a MediaStream, so the rest of musicd treats it like any live input.

/** Running inside the desktop app. */
export const isTauri = '__TAURI_INTERNALS__' in window;

// Interleaved stereo float32 in, two output channels out. Keeps only a short
// backlog: if the page falls behind, old sound is dropped rather than delayed.
const WORKLET = `
class MusicdPcm extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Float32Array(48000 * 2);
    this.read = 0;
    this.write = 0;
    this.port.onmessage = (e) => this.push(new Float32Array(e.data));
  }
  get size() { return (this.write - this.read + this.buf.length) % this.buf.length; }
  push(pcm) {
    const n = this.buf.length;
    for (let i = 0; i < pcm.length; i++) this.buf[(this.write + i) % n] = pcm[i];
    this.write = (this.write + pcm.length) % n;
    // More than ~60 ms waiting: skip ahead, keeping ~20 ms.
    const max = Math.round(sampleRate * 0.06) * 2;
    if (this.size > max) this.read = (this.write - Math.round(sampleRate * 0.02) * 2 + n) % n;
  }
  process(_in, outputs) {
    const [l, r] = outputs[0];
    const n = this.buf.length;
    const frames = Math.min(l.length, this.size >> 1);
    for (let i = 0; i < frames; i++) {
      l[i] = this.buf[this.read];
      r[i] = this.buf[(this.read + 1) % n];
      this.read = (this.read + 2) % n;
    }
    for (let i = frames; i < l.length; i++) l[i] = r[i] = 0;
    return true;
  }
}
registerProcessor('musicd-pcm', MusicdPcm);
`;

/** Start hearing the computer's sound through the desktop app. */
export async function captureSystem(ctx: AudioContext): Promise<MediaStream> {
  const { invoke, Channel } = await import('@tauri-apps/api/core');
  const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
  await ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
  const node = new AudioWorkletNode(ctx, 'musicd-pcm', { numberOfInputs: 0, outputChannelCount: [2] });
  const dest = ctx.createMediaStreamDestination();
  node.connect(dest);
  const audio = new Channel<ArrayBuffer>();
  audio.onmessage = (pcm) => node.port.postMessage(pcm, [pcm]);
  await invoke('listen_system', { sampleRate: ctx.sampleRate, onAudio: audio });
  return dest.stream;
}
