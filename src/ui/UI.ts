import gsap from 'gsap';
import type { Difficulty } from '../ai/difficulty';
import type { Side } from '../config';
import type { Quality } from '../scene/SceneManager';
import './style.css';
import type { ShotId } from './shots';
import { TEMPLATE } from './template';

export type Screen = 'loading' | 'menu' | 'help' | 'pause' | 'result' | 'error';
export type Action = 'play' | 'pause' | 'resume' | 'restart' | 'menu' | 'mute' | 'help' | 'closeHelp' | 'toggleShots' | 'reload';

export interface Settings {
  difficulty: Difficulty;
  quality: Quality;
  volume: number;
  muted: boolean;
  /** Shot list visible during matches. */
  showShots: boolean;
}

export interface UICallbacks {
  onAction: (a: Action) => void;
  onSettings: (s: Partial<Settings>) => void;
}

const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** DOM overlay: menus, scoreboard and messages. Contains no game logic. */
export class UI {
  private readonly refs = new Map<string, HTMLElement>();
  private readonly screens = new Map<string, HTMLElement>();
  private readonly abort = new AbortController();
  private shotTimer: gsap.core.Tween | null = null;
  private callTween: gsap.core.Timeline | null = null;

  constructor(private readonly root: HTMLElement, cb: UICallbacks) {
    root.innerHTML = TEMPLATE;
    root.querySelectorAll<HTMLElement>('[data-ref]').forEach((e) => this.refs.set(e.dataset.ref!, e));
    root.querySelectorAll<HTMLElement>('[data-screen]').forEach((e) => this.screens.set(e.dataset.screen!, e));
    const opts = { signal: this.abort.signal };
    root.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLElement>('[data-action]');
      if (b) cb.onAction(b.dataset.action as Action);
    }, opts);
    root.addEventListener('change', (e) => {
      const i = e.target as HTMLInputElement;
      if (i.name === 'difficulty') cb.onSettings({ difficulty: i.value as Difficulty });
      if (i.name === 'quality') cb.onSettings({ quality: i.value as Quality });
    }, opts);
    this.ref('volume').addEventListener('input', (e) => {
      cb.onSettings({ volume: Number((e.target as HTMLInputElement).value) / 100 });
    }, opts);
    const touch = window.matchMedia('(pointer: coarse)');
    const setTouch = (): void => { document.documentElement.classList.toggle('touch', touch.matches); };
    setTouch();
    touch.addEventListener('change', setTouch, opts);
  }

  private ref(name: string): HTMLElement {
    const e = this.refs.get(name);
    if (!e) throw new Error(`Missing UI element: ${name}`);
    return e;
  }

  private text(name: string, value: string): void {
    const e = this.ref(name);
    if (e.textContent !== value) e.textContent = value;
  }

  get isTouch(): boolean {
    return document.documentElement.classList.contains('touch');
  }

  setProgress(f: number): void {
    this.ref('loadBar').style.transform = `scaleX(${Math.min(1, f)})`;
  }

  /** Shows one screen (or none, during play) with a short entrance. */
  show(screen: Screen | null): void {
    this.screens.forEach((el, name) => { el.hidden = name !== screen; });
    if (!screen) return;
    const el = this.screens.get(screen)!;
    const parts = el.querySelectorAll('.menu-column > *, .panel');
    if (!REDUCED && parts.length) {
      gsap.killTweensOf(parts);
      gsap.fromTo(parts, { y: 14, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.35, stagger: 0.035, ease: 'power2.out', clearProps: 'all' });
    }
    el.scrollTop = 0;
    el.querySelector<HTMLElement>('.btn.primary')?.focus({ preventScroll: true });
  }

  showHud(visible: boolean): void {
    this.ref('hud').hidden = !visible;
    if (!visible) this.clearCall();
  }

  showError(message: string): void {
    this.text('errorText', message);
    this.show('error');
  }

  applySettings(s: Settings): void {
    this.root.querySelectorAll<HTMLInputElement>('input[type=radio]').forEach((i) => {
      i.checked = i.value === (i.name === 'difficulty' ? s.difficulty : s.quality);
    });
    (this.ref('volume') as HTMLInputElement).value = String(Math.round(s.volume * 100));
    for (const r of ['menuMute', 'pauseMute']) this.text(r, s.muted ? 'Sound is off' : 'Sound is on');
    this.ref('shots').hidden = !s.showShots;
    this.ref('shotsToggle').setAttribute('aria-pressed', String(s.showShots));
  }

  /** Lights up the shot that was just played in the in-match list. */
  markShot(ids: Array<ShotId | null>): void {
    for (const row of this.ref('shots').querySelectorAll<HTMLElement>('[data-shot]')) {
      const on = ids.includes(row.dataset.shot as ShotId);
      row.classList.toggle('played', on);
    }
    this.shotTimer?.kill();
    this.shotTimer = gsap.delayedCall(1.1, () => {
      this.ref('shots').querySelectorAll('.played').forEach((e) => e.classList.remove('played'));
    });
  }

  setOpponent(name: string): void {
    this.text('opponentName', name);
    this.text('resultOpponent', name);
  }

  setScore(player: number, opponent: number, server: Side, changed: Side | null): void {
    this.text('scorePlayer', String(player));
    this.text('scoreOpponent', String(opponent));
    this.ref('teamPlayer').classList.toggle('serving', server === 'player');
    this.ref('teamOpponent').classList.toggle('serving', server === 'opponent');
    if (changed && !REDUCED) {
      gsap.fromTo(this.ref(changed === 'player' ? 'scorePlayer' : 'scoreOpponent'),
        { scale: 1.45 }, { scale: 1, duration: 0.5, ease: 'power3.out' });
    }
  }

  setStatus(s: string): void {
    this.text('status', s);
  }

  setHint(s: string): void {
    this.text('hint', s);
  }

  /** Announces who won a point and why. */
  call(title: string, reason: string, tone: 'good' | 'bad' | 'neutral', seconds = 1.7): void {
    this.clearCall();
    this.text('callTitle', title);
    this.text('callReason', reason);
    const el = this.ref('call');
    el.dataset.tone = tone;
    this.callTween = gsap.timeline()
      .fromTo(el, { autoAlpha: 0, y: REDUCED ? 0 : -10 }, { autoAlpha: 1, y: 0, duration: 0.2, ease: 'power2.out' })
      .to(el, { autoAlpha: 0, duration: 0.25 }, seconds);
  }

  private clearCall(): void {
    this.callTween?.kill();
    this.callTween = null;
    gsap.set(this.ref('call'), { autoAlpha: 0 });
  }

  showResult(won: boolean, opponentName: string, player: number, opponent: number, duration: number, longest: number): void {
    this.text('resultTitle', won ? 'You win the match' : `${opponentName} wins the match`);
    this.text('finalPlayer', String(player));
    this.text('finalOpponent', String(opponent));
    const s = Math.round(duration);
    this.text('duration', `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
    this.text('longest', `${longest} ${longest === 1 ? 'hit' : 'hits'}`);
    this.show('result');
  }

  dispose(): void {
    this.abort.abort();
    this.callTween?.kill();
    this.shotTimer?.kill();
    this.root.replaceChildren();
  }
}
