// "What should musicd listen to?" — shown when musicd can't hear the computer's
// sound by itself. Browsers only let a page hear other tabs or the system after
// the person picks them, so this offers that pick as one click, with the
// microphone as the fallback (phones, Safari, Firefox without a monitor input).

export type SourceChoice = 'share' | 'mic';

const ua = navigator.userAgent;
const brands = (navigator as Navigator & { userAgentData?: { brands: { brand: string }[]; platform: string; mobile: boolean } })
  .userAgentData;
const mobile = brands?.mobile ?? /Android|iPhone|iPad|Mobi/i.test(ua);
const chromium = brands ? brands.brands.some((b) => /Chromium/.test(b.brand)) : /Chrome\//.test(ua);
const windows = (brands?.platform ?? ua).includes('Win');

/** Chrome and Edge on desktop can share a tab's audio, and on Windows the whole system's. */
export const canShareAudio = !mobile && chromium && typeof navigator.mediaDevices?.getDisplayMedia === 'function';
/** Firefox on desktop lists speaker monitor inputs (PulseAudio/PipeWire) once the microphone is allowed. */
export const findsMonitors = !mobile && /Firefox\//.test(ua);
/** Windows Chrome/Edge: sharing the entire screen also carries every app's sound. */
export const canShareSystem = canShareAudio && windows;

export class SourcePicker {
  readonly el: HTMLDivElement;
  onPick: (choice: SourceChoice) => void = () => {};
  private errorEl: HTMLParagraphElement;
  private buttons: HTMLButtonElement[];

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'source';
    this.el.hidden = true;
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-labelledby', 'source-title');
    const share = canShareSystem
      ? `<button type="button" class="source-main" data-pick="share">Listen to this computer</button>
         <p class="source-hint">Pick <b>Entire screen</b> and turn on <b>Share system audio</b>. Then everything you
           play is heard: Spotify, YouTube, any app.</p>`
      : canShareAudio
        ? `<button type="button" class="source-main" data-pick="share">Listen to a tab</button>
           <p class="source-hint">Pick the tab playing music (YouTube, the Spotify web player…) and keep
             <b>Share tab audio</b> on. To follow another tab later, use <b>Share this tab instead</b> in Chrome.</p>`
        : '';
    const micClass = share ? 'source-alt' : 'source-main';
    this.el.innerHTML = `
      <h1 id="source-title">What should musicd listen to?</h1>
      ${share}
      <button type="button" class="${micClass}" data-pick="mic">Use the microphone</button>
      <p class="source-hint">Hears the music in the room${mobile ? ', from any app' : ''}. It can't hear music
        in headphones.</p>
      <p class="source-error" role="alert"></p>
      <p class="source-foot">or drop a song file anywhere</p>`;
    this.errorEl = this.el.querySelector('.source-error')!;
    this.buttons = [...this.el.querySelectorAll<HTMLButtonElement>('button[data-pick]')];
    for (const b of this.buttons) b.addEventListener('click', () => this.onPick(b.dataset.pick as SourceChoice));
    // Clicks here are not meant for the visuals behind.
    this.el.addEventListener('dblclick', (e) => e.stopPropagation());
    document.body.append(this.el);
  }

  show(error = '') {
    this.errorEl.textContent = error;
    this.el.hidden = false;
    for (const b of this.buttons) b.disabled = false;
  }

  hide() {
    this.el.hidden = true;
  }

  /** While a browser prompt is open. */
  busy() {
    for (const b of this.buttons) b.disabled = true;
  }
}
