// The musicd logo in the top-left corner. Clicking it opens a small panel
// with what musicd is, what it is listening to, settings, shortcuts and links.
import { isTauri } from '../feed/native';
import { Mark } from './mark';

export interface Settings {
  /** Which picture: the GPU form, or Cosmos (drawn on the CPU). */
  scene: 'form' | 'cosmos';
  /** 0.5..1.5, multiplies the picture's brightness. */
  brightness: number;
  /** Draw at about 30 frames a second to save power. */
  saver: boolean;
  /** Hide the logo completely while you watch (it comes back when the mouse moves). */
  hideLogo: boolean;
  /** Hide the cursor while you watch. */
  hideCursor: boolean;
  debug: boolean;
}

export const DEFAULTS: Settings = {
  scene: 'form',
  brightness: 1,
  saver: false,
  hideLogo: false,
  hideCursor: true,
  debug: false,
};

const KEY = 'musicd.settings';

export const LINKS = {
  site: 'https://livlign.github.io/musicd/',
  github: 'https://github.com/livlign/musicd',
  issues: 'https://github.com/livlign/musicd/issues/new',
};

function loadSettings(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

const toggle = (name: string, title: string, help: string) => `
  <label class="setting">
    <span><b>${title}</b><small>${help}</small></span>
    <input type="checkbox" role="switch" name="${name}">
  </label>`;

export class Menu {
  readonly mark = new Mark(34);
  readonly settings = loadSettings();
  /** Called whenever a setting changes (and once at start). */
  onChange: (s: Settings) => void = () => {};
  /** Choose again what musicd listens to. */
  onChangeSource: () => void = () => {};
  /** Start or stop the debug recording. */
  onRecord: () => void = () => {};
  /** Scenes this device can draw (Form needs WebGL2). */
  scenes: Settings['scene'][] = ['form', 'cosmos'];
  private root: HTMLDivElement;
  private panel: HTMLDivElement;
  private button: HTMLButtonElement;
  private statusEl: HTMLParagraphElement;
  private tools: HTMLElement;
  private recordBtn: HTMLButtonElement;
  private recordHelp: HTMLElement;
  private recPill: HTMLButtonElement;

  constructor() {
    this.root = document.createElement('div');
    this.root.className = 'brand';
    this.button = document.createElement('button');
    this.button.className = 'brand-button';
    this.button.type = 'button';
    this.button.setAttribute('aria-expanded', 'false');
    this.button.setAttribute('aria-controls', 'musicd-panel');
    this.button.title = 'About musicd and settings';
    const word = document.createElement('span');
    word.className = 'wordmark';
    word.textContent = 'musicd';
    this.button.append(this.mark.svg, word);

    this.panel = document.createElement('div');
    this.panel.className = 'panel';
    this.panel.id = 'musicd-panel';
    this.panel.hidden = true;
    this.panel.innerHTML = `
      <p class="panel-lede">Play any song on your computer and watch it become a landscape of light.</p>
      <p class="panel-status"></p>
      <p class="panel-actions">
        <button type="button" class="pill change-source">Change what musicd listens to</button>
        <button type="button" class="pill fullscreen">Fullscreen</button>
      </p>
      <section>
        <h2>Picture</h2>
        <div class="setting setting-col">
          <span><b>Scene</b><small>How the music is drawn.</small></span>
          <div class="seg" role="radiogroup" aria-label="Scene">
            <label><input type="radio" name="scene" value="form"><span>Form</span></label>
            <label><input type="radio" name="scene" value="cosmos"><span>Cosmos</span></label>
          </div>
        </div>
        <label class="setting setting-col">
          <span><b>Brightness</b><small class="brightness-value"></small></span>
          <input type="range" name="brightness" min="0.5" max="1.5" step="0.05">
        </label>
        ${toggle('saver', 'Battery saver', 'Draw half as many frames. Smoother on slow computers, gentler on laptops.')}
      </section>
      <section>
        <h2>While watching</h2>
        ${toggle('hideLogo', 'Hide the logo', 'The logo fades away completely when the mouse is still.')}
        ${toggle('hideCursor', 'Hide the cursor', 'The cursor disappears when the mouse is still.')}
      </section>
      <section>
        <h2>Advanced</h2>
        ${toggle('debug', 'Debug mode', 'Show the parts musicd recognises in the music, and how long each has been playing.')}
        <div class="debug-note">
          <p>In debug mode musicd also measures, by itself, how far its picture runs behind the sound, and shows
            it at the bottom right.</p>
          <p><button type="button" class="record">Start recording</button></p>
          <small class="record-help">Records what musicd hears and everything it detects and shows, from now until
            you stop. Stopping saves two files to your downloads: the audio (.wav) and a log (.json).</small>
        </div>
        <p class="panel-actions"><button type="button" class="pill reset">Reset all settings</button></p>
      </section>
      <section>
        <h2>How to use</h2>
        <dl class="keys">
          <dt>Drop a song file</dt><dd>play it with full AI separation</dd>
          <dt><kbd>Space</kbd></dt><dd>pause or resume a dropped song</dd>
          <dt><kbd>Esc</kbd></dt><dd>back to live listening</dd>
          <dt><kbd>D</kbd></dt><dd>debug mode on or off</dd>
          <dt>Double-click</dt><dd>fullscreen</dd>
        </dl>
      </section>
      <section>
        <h2>Links</h2>
        <ul class="links">
          <li><a href="${LINKS.site}" target="_blank" rel="noopener">Website<small>${LINKS.site.replace('https://', '')}</small></a></li>
          <li><a href="${LINKS.github}" target="_blank" rel="noopener">Source code on GitHub<small>${LINKS.github.replace('https://', '')}</small></a></li>
          <li><a href="${LINKS.issues}" target="_blank" rel="noopener">Report a problem or suggest an idea</a></li>
        </ul>
      </section>
      <p class="panel-foot">musicd ${__APP_VERSION__} · recognition by YAMNet, separation by Demucs, notes by Basic Pitch</p>`;
    this.statusEl = this.panel.querySelector('.panel-status')!;
    for (const name of ['saver', 'hideLogo', 'hideCursor', 'debug'] as const) {
      const box = this.input(name);
      box.addEventListener('change', () => this.set({ [name]: box.checked }));
    }
    for (const r of this.panel.querySelectorAll<HTMLInputElement>('input[name=scene]')) {
      r.addEventListener('change', () => r.checked && this.set({ scene: r.value as Settings['scene'] }));
    }
    const bright = this.input('brightness');
    bright.addEventListener('input', () => this.set({ brightness: Number(bright.value) }));
    this.panel.querySelector('.reset')!.addEventListener('click', () => this.set({ ...DEFAULTS }));
    this.panel.querySelector('.fullscreen')!.addEventListener('click', () => {
      if (document.fullscreenElement) void document.exitFullscreen();
      else void document.documentElement.requestFullscreen().catch(() => {});
    });
    document.addEventListener('fullscreenchange', () => {
      this.panel.querySelector('.fullscreen')!.textContent = document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen';
    });
    this.tools = this.panel.querySelector('.debug-note')!;
    // The desktop app opens links in the default browser rather than in its own window.
    if (isTauri) {
      for (const a of this.panel.querySelectorAll<HTMLAnchorElement>('.links a')) {
        a.addEventListener('click', (e) => {
          e.preventDefault();
          void import('@tauri-apps/api/core').then(({ invoke }) => invoke('open_link', { url: a.href }));
        });
      }
    }
    this.recordBtn = this.panel.querySelector('.record')!;
    this.recordHelp = this.panel.querySelector('.record-help')!;
    this.recordBtn.addEventListener('click', () => this.onRecord());
    this.panel.querySelector('.change-source')!.addEventListener('click', () => this.onChangeSource());
    // While recording, a button under the logo shows the time and stops it.
    this.recPill = document.createElement('button');
    this.recPill.type = 'button';
    this.recPill.className = 'rec';
    this.recPill.hidden = true;
    this.recPill.title = 'Stop recording and save the files';
    this.recPill.addEventListener('click', () => this.onRecord());

    this.root.append(this.button, this.recPill, this.panel);
    document.body.append(this.root);

    this.button.addEventListener('click', (e) => {
      this.toggle();
      // After a mouse click, give focus back so Space keeps controlling playback.
      if (e.detail) this.button.blur();
    });
    document.addEventListener('pointerdown', (e) => {
      if (this.isOpen && !this.root.contains(e.target as Node)) this.toggle(false);
    });
    // Clicks and keys inside the panel are not meant for the visuals.
    this.root.addEventListener('dblclick', (e) => e.stopPropagation());
    queueMicrotask(() => {
      // Scenes are known once main has created them.
      if (!this.scenes.includes(this.settings.scene)) this.settings.scene = this.scenes[0];
      for (const r of this.panel.querySelectorAll<HTMLInputElement>('input[name=scene]')) {
        r.disabled = !this.scenes.includes(r.value as Settings['scene']);
        r.parentElement!.title = r.disabled ? 'Needs WebGL2, which this browser does not offer' : '';
      }
      this.sync();
      this.onChange(this.settings);
    });
  }

  private input(name: string) {
    return this.panel.querySelector<HTMLInputElement>(`input[name=${name}]`)!;
  }

  /** Show the current settings in the controls. */
  private sync() {
    const s = this.settings;
    for (const name of ['saver', 'hideLogo', 'hideCursor', 'debug'] as const) this.input(name).checked = s[name];
    for (const r of this.panel.querySelectorAll<HTMLInputElement>('input[name=scene]')) r.checked = r.value === s.scene;
    this.input('brightness').value = String(s.brightness);
    this.panel.querySelector('.brightness-value')!.textContent = `${Math.round(s.brightness * 100)}%`;
    this.tools.hidden = !s.debug;
  }

  get isOpen() {
    return !this.panel.hidden;
  }

  toggle(open = !this.isOpen) {
    this.panel.hidden = !open;
    this.root.classList.toggle('open', open);
    this.button.setAttribute('aria-expanded', String(open));
  }

  set(patch: Partial<Settings>) {
    Object.assign(this.settings, patch);
    if (!this.scenes.includes(this.settings.scene)) this.settings.scene = this.scenes[0];
    this.sync();
    try {
      localStorage.setItem(KEY, JSON.stringify(this.settings));
    } catch {
      /* private mode: settings last for this visit only */
    }
    this.onChange(this.settings);
  }

  /** Show the recording state: seconds so far, or null when not recording. */
  setRecording(seconds: number | null, message?: string) {
    const on = seconds !== null;
    const time = on ? `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}` : '';
    const btn = on ? `Stop recording (${time})` : 'Start recording';
    if (this.recordBtn.textContent !== btn) this.recordBtn.textContent = btn;
    this.recordBtn.classList.toggle('on', on);
    this.recPill.hidden = !on;
    const pill = `● REC ${time} · stop`;
    if (on && this.recPill.textContent !== pill) this.recPill.textContent = pill;
    if (message !== undefined) this.recordHelp.textContent = message;
  }

  setStatus(text: string) {
    if (this.statusEl.textContent !== text) this.statusEl.textContent = text;
  }
}
