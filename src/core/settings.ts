import type { Settings } from '../ui/UI';

const KEY = 'ping-pong-3d.settings';

const defaults = (): Settings => ({
  difficulty: 'easy',
  // Phones start lighter; everyone can change it in the menu.
  quality: window.matchMedia('(pointer: coarse)').matches ? 'low' : 'medium',
  volume: 0.8,
  muted: false,
  showShots: true,
});

const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(v as T) ? (v as T) : fallback;

export function loadSettings(): Settings {
  const d = defaults();
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (typeof raw !== 'object' || raw === null) return d;
    const s = raw as Record<string, unknown>;
    return {
      difficulty: pick(s.difficulty, ['easy', 'medium', 'hard'], d.difficulty),
      quality: pick(s.quality, ['low', 'medium', 'high'], d.quality),
      volume: typeof s.volume === 'number' && s.volume >= 0 && s.volume <= 1 ? s.volume : d.volume,
      muted: s.muted === true,
      showShots: s.showShots !== false,
    };
  } catch {
    return d; // Storage blocked or corrupt: play with defaults.
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Private mode: settings simply do not persist.
  }
}
