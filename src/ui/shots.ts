import type { ShotAngle, ShotKind } from '../player/PlayerShot';

export type ShotId = 'serve' | ShotKind | ShotAngle;

interface ShotInfo {
  id: ShotId;
  name: string;
  /** Inner SVG on a 48 x 48 grid: the paddle plus the movement to make. */
  icon: string;
  /** Short movement label for the in-match list. */
  short: { mouse: string; touch: string };
  /** Keys that play the shot; joined with "or" / "+" text in between. */
  keys: string;
  how: { mouse: string; touch: string };
  result: string;
}

const paddle = (x: number, y: number): string => `<circle class="pad" cx="${x}" cy="${y}" r="7"/>`;
const arrow = (d: string): string => `<path class="arrow" d="${d}"/>`;

export const SHOTS: readonly ShotInfo[] = [
  {
    id: 'serve', name: 'Serve',
    icon: `<ellipse class="arrow" cx="24" cy="14" rx="11" ry="5"/><circle class="ball" cx="24" cy="14" r="2.5"/>${paddle(24, 36)}`,
    short: { mouse: 'Aim, then click', touch: 'Drag, then lift' },
    keys: '<kbd>Space</kbd>',
    how: {
      mouse: 'Move the mouse to place the yellow marker, then left-click.',
      touch: 'Drag to place the yellow marker, then lift your finger.',
    },
    result: 'Up aims deep, down aims short. Wide serves curve.',
  },
  {
    id: 'block', name: 'Block',
    icon: `${paddle(24, 30)}<path class="arrow" d="M13 17h22"/>`,
    short: { mouse: 'Hold still', touch: 'Hold still' },
    keys: 'No key',
    how: {
      mouse: 'Put the paddle in the ball\'s path and keep the mouse still.',
      touch: 'Put the paddle in the ball\'s path and keep your finger still.',
    },
    result: 'A soft, safe return.',
  },
  {
    id: 'drive', name: 'Drive',
    icon: `${paddle(24, 36)}${arrow('M24 25V13M18 18l6-6 6 6')}`,
    short: { mouse: 'Move up', touch: 'Drag up' },
    keys: '<kbd>Space</kbd>',
    how: {
      mouse: 'Move the mouse up smoothly as the ball arrives.',
      touch: 'Drag up smoothly as the ball arrives.',
    },
    result: 'A steady attack with some topspin.',
  },
  {
    id: 'power', name: 'Power topspin',
    icon: `${paddle(24, 39)}${arrow('M24 28V6M17 21l7-7 7 7M17 13l7-7 7 7')}`,
    short: { mouse: 'Flick up fast', touch: 'Flick up fast' },
    keys: '<kbd>X</kbd>',
    how: {
      mouse: 'Flick the mouse up fast through the ball.',
      touch: 'Flick your finger up fast through the ball.',
    },
    result: 'The fastest shot, and it dips. Swing too hard and it lands long.',
  },
  {
    id: 'slice', name: 'Slice',
    icon: `${paddle(24, 12)}${arrow('M24 23v12M18 30l6 6 6-6')}`,
    short: { mouse: 'Pull down', touch: 'Pull down' },
    keys: '<kbd>C</kbd>',
    how: {
      mouse: 'Pull the mouse down as the ball reaches the paddle.',
      touch: 'Drag down as the ball reaches the paddle.',
    },
    result: 'A slow, floating ball with backspin.',
  },
  {
    id: 'left', name: 'Angle left',
    icon: `${paddle(36, 32)}${arrow('M26 26L11 15M12 24l-1-9 9-1')}`,
    short: { mouse: 'Swing left', touch: 'Swing left' },
    keys: '<kbd>←</kbd> + hit key',
    how: {
      mouse: 'Move the mouse left during any shot.',
      touch: 'Drag left during any shot.',
    },
    result: 'Sends the ball left with sidespin.',
  },
  {
    id: 'right', name: 'Angle right',
    icon: `${paddle(12, 32)}${arrow('M22 26l15-11M36 24l1-9-9-1')}`,
    short: { mouse: 'Swing right', touch: 'Swing right' },
    keys: '<kbd>→</kbd> + hit key',
    how: {
      mouse: 'Move the mouse right during any shot.',
      touch: 'Drag right during any shot.',
    },
    result: 'Sends the ball right with sidespin.',
  },
];

const svg = (icon: string): string => `<svg class="gesture" viewBox="0 0 48 48" aria-hidden="true">${icon}</svg>`;
const both = (t: { mouse: string; touch: string }): string =>
  `<span class="for-mouse">${t.mouse}</span><span class="for-touch">${t.touch}</span>`;

/** Full instructions, one entry per shot. */
export const SHOT_GUIDE = SHOTS.map((s) => `
  <li>${svg(s.icon)}<div><h3>${s.name}<span class="for-mouse keys">${s.keys}</span></h3><p>${both(s.how)}</p><p class="outcome">${s.result}</p></div></li>`).join('');

/** Compact list shown during a match. */
export const SHOT_LIST = SHOTS.map((s) => `
  <li data-shot="${s.id}">${svg(s.icon)}<b>${s.name}</b>${both(s.short)}<span class="for-mouse keys">${s.keys}</span></li>`).join('');
