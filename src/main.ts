// musicd: open the page, allow audio, watch. The only interface is the logo in
// the corner, which opens a small panel with info and settings.
//
// - On load it asks to hear this computer's sound (the speaker output where the
//   system offers it, otherwise the microphone) and follows it live.
// - Dropping a song file anywhere plays it with full AI separation; when it
//   ends, live listening resumes.
// - Double-click: fullscreen. Space: pause a dropped song.
import './style.css';
import { quickAnalysis } from './analysis/bands';
import { deepAnalysis } from './analysis/deep';
import { Ears } from './analysis/instruments';
import type { SongAnalysis } from './analysis/types';
import { Player } from './audio/player';
import type { Frame } from './feed/frame';
import { idleFrame } from './feed/frame';
import { BeatTracker } from './feed/beat';
import { applyPresence } from './feed/gate';
import { LiveFeed, NoSharedAudioError, NoSpeakerMonitorError, captureSpeakers, captureTab, micGranted } from './feed/live';
import { captureSystem, isTauri } from './feed/native';
import { SpectrumTap } from './feed/spectrum';
import { TimelineFeed } from './feed/timeline';
import { Menu } from './ui/menu';
import { PartsView } from './ui/parts';
import { Recorder } from './ui/recorder';
import { canShareSystem, findsMonitors, SourcePicker, type SourceChoice } from './ui/source';
import { SyncView } from './ui/sync';
import { Cosmos } from './viz/cosmos';
import { Form } from './viz/form';

const canvas = document.getElementById('stage') as HTMLCanvasElement;
const ctx = canvas.getContext('2d', { alpha: false })!;
const player = new Player();
const playerTap = new SpectrumTap(player.ctx, player.output);
const ears = new Ears(player.ctx, new URL('vendor/', document.baseURI).href);
const scene = new Cosmos();
// The GPU scene, unless WebGL2 is missing (then only Cosmos draws). The panel switches between them.
let form: Form | null = null;
try {
  form = new Form();
  form.mount(canvas);
} catch (err) {
  console.info('musicd: GPU scene unavailable, drawing Cosmos', err);
  form = null;
}
let useForm = false;
const beats = new BeatTracker();
let frameTime = 1 / 60;

let mode: 'idle' | 'live' | 'file' = 'idle';
let live: LiveFeed | null = null;
let timeline: TimelineFeed | null = null;
let timelineMode: SongAnalysis['mode'] = 'quick';
let cancelDeep: (() => void) | null = null;
let loadId = 0;
let listening = false;
let sourceLabel = '';
let fileName = '';

const menu = new Menu();
const parts = new PartsView();
const sync = new SyncView();
document.body.append(parts.el, sync.el);
const recorder = new Recorder(player.ctx);
menu.onRecord = async () => {
  if (recorder.recording) {
    const names = await recorder.stop();
    menu.setRecording(null, `Saved ${names.join(' and ')} to your downloads.`);
    return;
  }
  const source = mode === 'live' && live ? live.source : mode === 'file' ? player.output : null;
  if (!source) {
    menu.setRecording(null, 'musicd is not hearing anything yet. Choose what it should listen to, then try again.');
    return;
  }
  await recorder.start(source, { version: __APP_VERSION__, mode, source: mode === 'live' ? sourceLabel : fileName });
  menu.setRecording(0, 'Recording. Stop when the song ends (here, or with the REC button under the logo).');
};
if (!form) menu.scenes = ['cosmos'];
if (new URLSearchParams(location.search).get('scene') === 'cosmos') queueMicrotask(() => menu.set({ scene: 'cosmos' }));
menu.onChange = (s) => {
  parts.show(s.debug);
  sync.show(s.debug);
  useForm = !!form && s.scene === 'form';
  // The stage canvas stays underneath the form, still taking clicks.
  canvas.style.opacity = useForm ? '0' : '1';
  document.body.classList.toggle('scene-cosmos', !useForm);
  document.body.classList.toggle('hide-logo', s.hideLogo);
  document.body.classList.toggle('hide-cursor', s.hideCursor);
  document.body.style.setProperty('--brightness', String(s.brightness));
  document.body.classList.toggle('dimmed', s.brightness !== 1);
};

// Exposed for automated testing in development builds only.
const debug: Record<string, unknown> = { ears, scene };
if (import.meta.env.DEV) (window as unknown as { __musicd: unknown }).__musicd = debug;

// --- canvas -----------------------------------------------------------------------------
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const r = canvas.getBoundingClientRect();
  canvas.width = Math.max(1, Math.round(r.width * dpr));
  canvas.height = Math.max(1, Math.round(r.height * dpr));
  scene.resize(canvas.width, canvas.height, dpr);
  form?.resize(canvas.width, canvas.height, dpr);
}
new ResizeObserver(resize).observe(canvas);
resize();

// --- live listening ---------------------------------------------------------------------
// Browsers only let a page hear other tabs or the whole computer after the person picks
// them. So musicd listens by itself where it can (a speaker "monitor" input), and
// otherwise asks once, with one click: share a tab or the screen, or use the microphone.
// It never opens the microphone on its own: with Bluetooth headphones that switches
// them to call quality, and the microphone can't hear headphones anyway.
const picker = new SourcePicker();
const SOURCE_KEY = 'musicd.source';
let source: 'speakers' | SourceChoice | null = null;

function openMic(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
}

function follow(streams: MediaStream[], label: string, from: typeof source) {
  // A song may have been dropped while a browser prompt was open.
  if ((mode as string) === 'file') {
    streams.forEach((s) => s.getTracks().forEach((t) => t.stop()));
    return;
  }
  live?.stop();
  live = new LiveFeed(player.ctx, streams);
  debug.liveFeed = live;
  debug.live = true;
  ears.listenTo(live.source);
  sourceLabel = label;
  source = from;
  mode = 'live';
  picker.hide();
  void player.ctx.resume();
}

/** Listen without asking where possible; otherwise show the picker. */
async function listen() {
  if (listening || mode !== 'idle') return;
  listening = true;
  try {
    if (isTauri) {
      // The desktop app hears the whole computer by itself.
      try {
        return follow([await captureSystem(player.ctx)], "this computer's sound", 'speakers');
      } catch (err) {
        console.info('musicd: system sound unavailable', err);
      }
    }
    try {
      // Firefox on Linux lists the speaker monitors (asking for permission once); other
      // browsers show them (Stereo Mix, a loopback driver) only once permission was given.
      const r = await captureSpeakers(findsMonitors);
      return follow(r.streams, r.label, 'speakers');
    } catch (err) {
      if (!(err instanceof NoSpeakerMonitorError)) console.info('musicd: speaker sound unavailable', err);
    }
    // The microphone was the choice last time and is still allowed.
    if (localStorage.getItem(SOURCE_KEY) === 'mic' && (await micGranted())) {
      return follow([await openMic()], 'the microphone', 'mic');
    }
    if (mode === 'idle') picker.show();
  } catch (err) {
    console.info('musicd: listening not available yet', err);
    if (mode === 'idle') picker.show();
  } finally {
    listening = false;
  }
}

picker.onPick = async (choice) => {
  void player.ctx.resume();
  picker.busy();
  try {
    if (choice === 'share') {
      const { stream, label } = await captureTab(canShareSystem);
      follow([stream], label, 'share');
    } else {
      follow([await openMic()], 'the microphone', 'mic');
    }
    try {
      localStorage.setItem(SOURCE_KEY, choice);
    } catch {
      /* private mode */
    }
  } catch (err) {
    const name = (err as Error)?.name;
    picker.show(
      err instanceof NoSharedAudioError
        ? err.message
        : name === 'NotAllowedError'
          ? choice === 'mic'
            ? 'The microphone is blocked. Allow it from the icon in the address bar, then try again.'
            : '' // the picker was cancelled
          : 'That didn’t work. Please try again.',
    );
  }
};

function stopLive() {
  live?.stop();
  live = null;
}

menu.onChangeSource = () => {
  menu.toggle(false);
  if (mode === 'file') backToLive(false);
  stopLive();
  mode = 'idle';
  picker.show();
};

// The browser may hold audio until the first interaction.
function wake() {
  void player.ctx.resume();
}
window.addEventListener('pointerdown', wake);
window.addEventListener('keydown', wake);
void listen();

// --- a dropped song ---------------------------------------------------------------------
async function playFile(blob: Blob) {
  const id = ++loadId;
  fileName = blob instanceof File ? blob.name : 'a song';
  void player.ctx.resume();
  cancelDeep?.();
  stopLive();
  picker.hide();
  mode = 'file';
  let mix: AudioBuffer;
  try {
    mix = await player.decode(blob);
  } catch {
    return backToLive();
  }
  if (id !== loadId) return;
  player.load(mix);
  ears.listenTo(player.output);
  const quick = await quickAnalysis(mix);
  if (id !== loadId) return;
  timeline = new TimelineFeed(quick, 0);
  timelineMode = 'quick';
  await player.play();
  const job = deepAnalysis(mix, () => {});
  cancelDeep = job.cancel;
  try {
    const res = await job.promise;
    if (id !== loadId) return;
    timeline = new TimelineFeed(res.analysis, player.time);
    timelineMode = 'deep';
    player.setStems(res.stems);
  } catch (err) {
    console.info('musicd: separation unavailable, staying with the quick analysis', err);
  }
}

function backToLive(listenAgain = true) {
  loadId++;
  cancelDeep?.();
  cancelDeep = null;
  player.pause();
  player.load(null);
  timeline = null;
  mode = 'idle';
  if (listenAgain) void listen();
}
player.onEnded = () => backToLive();

window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  const f = e.dataTransfer?.files[0];
  if (f) void playFile(f);
});
window.addEventListener('keydown', (e) => {
  const typing = e.target instanceof HTMLInputElement;
  if (e.code === 'Escape' && menu.isOpen) {
    menu.toggle(false);
    return;
  }
  if (e.code === 'KeyD' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
    menu.set({ debug: !menu.settings.debug });
    return;
  }
  if (e.code === 'Space' && mode === 'file') {
    e.preventDefault();
    if (player.playing) player.pause();
    else void player.play();
  } else if (e.code === 'Escape' && mode === 'file') backToLive();
});

// --- immersion: fullscreen on double-click, cursor hides when still -----------------------
canvas.addEventListener('dblclick', () => {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen().catch(() => {});
});
let stillTimer = 0;
window.addEventListener('pointermove', () => {
  document.body.classList.remove('still');
  clearTimeout(stillTimer);
  stillTimer = window.setTimeout(() => document.body.classList.add('still'), 1800);
});
document.body.classList.add('still');

// --- what musicd is doing, in words (menu panel and debug view) ----------------------------
function statusText(): string {
  if (mode === 'live') return `Listening to ${sourceLabel.charAt(0).toLowerCase()}${sourceLabel.slice(1)}.`;
  if (mode === 'file') {
    const what = timelineMode === 'deep' ? 'with full separation' : 'separating its parts…';
    return `${player.playing ? 'Playing' : 'Paused'}: ${fileName}, ${what}`;
  }
  return listening ? 'Waiting for permission to listen…' : 'Not listening yet: choose what musicd should listen to.';
}

// --- render loop --------------------------------------------------------------------------
let last = performance.now();
const SAVER_FRAME = 1000 / 32; // a little under 1/30 s, so 60 Hz screens draw every other frame
let clock = 0;
const counts: Record<string, number> = { hits: 0, notes: 0 };
debug.counts = counts;
function loop(now: number) {
  if (menu.settings.saver && now - last < SAVER_FRAME) {
    requestAnimationFrame(loop);
    return;
  }
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  clock += dt;
  let frame: Frame;
  if (mode === 'live' && live) {
    if (live.ended) {
      stopLive();
      mode = 'idle';
      // A monitor input can come back by itself; a shared tab or screen has to be picked again.
      if (source === 'speakers') window.setTimeout(() => void listen(), 800);
      else picker.show();
      frame = idleFrame(clock, dt);
    } else frame = live.next(dt);
  } else if (mode === 'file' && timeline) {
    frame = timeline.next(player.time, player.playing ? dt : dt * 0.25, new Set());
    frame.spectrum = playerTap.read(dt);
    frame.audible = frame.spectrum.audible;
  } else {
    frame = idleFrame(clock, dt);
  }
  if (!frame.idle) applyPresence(frame, ears, mode === 'file' && timelineMode === 'deep');
  // Beats are fired early by the delay between a sound being played and its
  // frame being on screen: the capture delay, and about a frame and a half of drawing.
  frameTime += (dt - frameTime) * 0.05;
  const captureDelay = mode === 'live' && live ? live.captureDelay() : null;
  const lead = (mode === 'live' ? (captureDelay ?? 0.02) : 0) + frameTime * 1.5;
  const beat = beats.update(frame, now / 1000, lead, mode === 'live');
  const bs = beats.state;
  if (beat) frame.beat = beat;
  frame.beatLocked = bs.locked && (frame.drumsSure ?? 1) >= 0.6;
  if (bs.locked) frame.bpm = 60 / bs.period;
  if (form && useForm) form.draw(frame);
  else scene.draw(ctx, frame);
  menu.mark.update({
    dt,
    audible: frame.idle ? 0 : (frame.audible ?? 0),
    level: Math.max(frame.level.drums, frame.level.bass, frame.level.vocals, frame.level.other),
    beat: frame.hits.some((h) => (h.hit === 'kick' || h.hit === 'snare') && h.v > 0.3),
  });
  if (menu.isOpen || menu.settings.debug) {
    const status = statusText();
    menu.setStatus(status);
    parts.setStatus(status);
  }
  parts.update(frame);
  sync.update(frame, now / 1000, captureDelay);
  if (recorder.recording) {
    recorder.log(frame, {
      scene: (form ?? scene).debugState(),
      live: mode === 'live' && live ? { ...live.debugIntensity, ...live.debugDrums, voiceConf: live.debugVoice.conf, voiceP: live.debugVoice.p } : undefined,
      captureDelay,
    });
    menu.setRecording(recorder.elapsed);
  }
  counts.hits += frame.hits.length;
  counts.notes += frame.notes.length;
  for (const h of frame.hits) counts[h.hit] = (counts[h.hit] ?? 0) + 1;
  for (const n of frame.notes) counts[n.voice] = (counts[n.voice] ?? 0) + 1;
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
