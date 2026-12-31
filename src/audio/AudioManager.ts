import type { Side } from '../config';

/** Procedural Web Audio sound: every effect is synthesised, so there are no audio files to load. */
export class AudioManager {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private ambience: GainNode | null = null;
  private volume = 0.8;
  private muted = false;

  /** Must be called from a user gesture (browser autoplay policy). */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
      return;
    }
    if (typeof AudioContext === 'undefined') return;
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    this.ctx = ctx;
    const limiter = ctx.createDynamicsCompressor();
    limiter.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = this.level;
    this.master.connect(limiter);
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.startAmbience(ctx, this.master, this.noise);
  }

  private get level(): number {
    return this.muted ? 0 : this.volume;
  }

  private applyLevel(): void {
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(this.level, this.ctx.currentTime, 0.02);
  }

  setVolume(v: number): void {
    this.volume = v;
    this.applyLevel();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    this.applyLevel();
  }

  /** Quiets the hall while paused. */
  setPaused(paused: boolean): void {
    if (this.ctx && this.ambience) this.ambience.gain.setTargetAtTime(paused ? 0.02 : 0.09, this.ctx.currentTime, 0.2);
  }

  private startAmbience(ctx: AudioContext, out: AudioNode, noise: AudioBuffer): void {
    this.ambience = ctx.createGain();
    this.ambience.gain.value = 0.09;
    this.ambience.connect(out);
    for (const [freq, q, gain, rate] of [[260, 0.7, 0.9, 0.13], [620, 1.4, 0.45, 0.21], [1150, 2, 0.14, 0.34]] as const) {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      src.playbackRate.value = 0.5 + rate;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = freq;
      bp.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = gain;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = rate;
      const depth = ctx.createGain();
      depth.gain.value = gain * 0.35;
      lfo.connect(depth).connect(g.gain);
      src.connect(bp).connect(g).connect(this.ambience);
      src.start(0, rate);
      lfo.start();
    }
  }

  private burst(freq: number, q: number, gain: number, decay: number, type: BiquadFilterType = 'bandpass', delay = 0): void {
    const { ctx, master, noise } = this;
    if (!ctx || !master || !noise || ctx.state !== 'running') return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    src.connect(f).connect(g).connect(master);
    src.start(t, Math.random() * 1.5, decay + 0.02);
  }

  private tone(freq: number, gain: number, decay: number, delay = 0, type: OscillatorType = 'sine', drop = 1, attack = 0.001): void {
    const { ctx, master } = this;
    if (!ctx || !master || ctx.state !== 'running') return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (drop !== 1) o.frequency.exponentialRampToValueAtTime(freq * drop, t + decay);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + attack + decay + 0.02);
  }

  paddle(speed: number, side: Side): void {
    const v = Math.min(1, 0.3 + speed / 14);
    const pitch = (side === 'player' ? 1 : 0.92) * (0.96 + Math.random() * 0.08);
    this.tone(1020 * pitch, 0.5 * v, 0.05, 0, 'sine', 0.7);
    this.tone(420 * pitch, 0.35 * v, 0.07, 0, 'triangle', 0.8);
    this.burst(1900, 0.9, 0.5 * v, 0.03);
  }

  table(speed: number): void {
    const v = Math.min(1, 0.18 + speed / 7);
    const p = 0.97 + Math.random() * 0.06;
    this.tone(1480 * p, 0.34 * v, 0.032, 0, 'sine', 0.85);
    this.tone(720 * p, 0.28 * v, 0.045, 0, 'sine', 0.9);
    this.burst(3200, 1.2, 0.22 * v, 0.014);
  }

  net(speed: number): void {
    const v = Math.min(1, 0.25 + speed / 8);
    this.burst(700, 0.8, 0.5 * v, 0.13);
    this.tone(170, 0.25 * v, 0.09, 0, 'triangle', 0.7);
  }

  floor(speed: number): void {
    const v = Math.min(1, speed / 7);
    this.tone(560, 0.22 * v, 0.05, 0, 'sine', 0.7);
    this.burst(1300, 1, 0.12 * v, 0.03);
  }

  private applause(strength: number, length: number): void {
    const claps = Math.floor(90 * length * strength);
    for (let i = 0; i < claps; i++) {
      const at = Math.random() ** 1.4 * length;
      const fade = 1 - at / length;
      this.burst(1000 + Math.random() * 1500, 1.4, 0.085 * strength * (0.3 + fade), 0.025 + Math.random() * 0.03, 'bandpass', at);
    }
  }

  pointWon(): void {
    this.tone(660, 0.13, 0.22, 0, 'triangle', 1, 0.008);
    this.tone(990, 0.13, 0.34, 0.09, 'triangle', 1, 0.008);
    this.applause(0.9, 1.5);
  }

  pointLost(): void {
    this.tone(392, 0.13, 0.24, 0, 'triangle', 1, 0.008);
    this.tone(294, 0.13, 0.36, 0.11, 'triangle', 1, 0.008);
    this.applause(0.35, 0.9);
  }

  matchStart(): void {
    [523, 659, 784].forEach((f, i) => this.tone(f, 0.12, 0.35, i * 0.12, 'triangle', 1, 0.01));
    this.applause(0.6, 1.4);
  }

  matchEnd(won: boolean): void {
    const notes = won ? [523, 659, 784, 1047] : [440, 392, 330, 262];
    notes.forEach((f, i) => {
      this.tone(f, 0.15, i === 3 ? 1.1 : 0.3, i * 0.16, 'triangle', 1, 0.012);
      this.tone(f / 2, 0.08, i === 3 ? 1.1 : 0.3, i * 0.16, 'sine', 1, 0.012);
    });
    this.applause(1, 3.2);
  }

  click(): void {
    this.tone(880, 0.07, 0.04, 0, 'sine', 0.8);
  }

  dispose(): void {
    void this.ctx?.close();
    this.ctx = null;
  }
}
