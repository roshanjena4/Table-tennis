# Ping Pong 3D

A single-player 3D table tennis match in the browser. Three.js, TypeScript, Vite and Rapier; no backend.

```
npm install
npm run dev        # development server
npm test           # physics, rules and full simulated matches
npm run build      # type-check and production build in dist/
npm run preview    # serve the production build
```

`dist/` is a static site with relative paths. Upload it to any static host. It must be served over HTTP; opening `index.html` from disk does not work.

## Controls

| | Mouse | Keyboard | Touch |
|---|---|---|---|
| Move paddle | Move the mouse | Arrow keys or WASD | Drag anywhere |
| Serve | Aim, then click | Aim, then Space | Drag to aim, lift finger |
| Hit | See below | Space drive, X power, C slice; hold left or right for angle | See below |
| Pause | Pause button | Esc or P | Pause button |

Mouse and keyboard can be mixed; whichever was used last controls the paddle. Keyboard strokes steer onto a ball that is within 22 cm (`STEER_RANGE` in `src/player/KeyboardInput.ts`), because keys cannot be as precise as a mouse.

| Shot | Movement as you hit the ball | Result |
|---|---|---|
| Block | Hold still | Soft, safe return |
| Drive | Move up smoothly | Steady attack, some topspin |
| Power topspin | Flick up fast | Fastest shot; too hard lands long |
| Slice | Pull down | Slow backspin ball |
| Angle left / right | Add sideways movement to any shot | Placement and sidespin |

The same guide is in the game under **Shots and controls** (main menu and pause). A compact list shows during matches; toggle it with H or the ? button. Its text lives in `src/ui/shots.ts` and the thresholds in `classifyShot` in `src/player/PlayerShot.ts`.

## How it fits together

`src/core/Simulation.ts` runs a whole match with no rendering, audio or DOM. `src/core/Game.ts` connects it to everything visible. That split is what lets the tests play complete matches.

| Folder | Responsibility |
|---|---|
| `core` | App lifecycle, simulation loop (240 Hz fixed step), saved settings |
| `physics` | Flight (gravity, drag, Magnus), bounce and paddle impulses, Rapier world, trajectory prediction, shot solvers |
| `player` | Mouse and touch input, paddle movement, turning a swing into a shot |
| `ai` | Opponent and difficulty profiles |
| `match` | Rally referee, scoring, serve, match flow |
| `characters` | Model loading, stroke clips, inverse kinematics |
| `scene` | Renderer, camera, table, arena, ball, paddles |
| `audio`, `ui` | Synthesised sound, menus and HUD |

Tuning lives in `src/config.ts` (physics), `src/ai/difficulty.ts` (AI) and `src/player/PlayerShot.ts` (`ASSIST` and the swing mapping).

## Design decisions and limitations

- **Rapier does collision, not ball motion.** It holds the collision shapes and answers swept-sphere queries, which prevents tunnelling. The ball is integrated by custom code because Rapier has no drag or Magnus force.
- **Shots are assisted.** A mouse gives two axes, so paddle height follows the ball and the racket angle is worked out for the player. Position, timing, swing speed and swing direction are the player's own, and missing or overhitting is possible.
- **Serves are timed automatically.** The player chooses placement and when to toss; the racket always meets the toss.
- **Strokes are not motion capture.** Idle, miss, victory and defeat are mocap. Rocketbox has no racket strokes, so ready, forehand, backhand and serve are keyframed torso clips with IK for arms and feet. Replace them in `src/characters/clips.ts` if you get mocap.
- **Spectators are simplified geometry**, kept cheap on purpose.
- **A match is one game to 11**, without best-of-five or change of ends.

## Assets and licences

- Characters and mocap: [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox), MIT. The licence ships in `public/models/`.
- Font: Saira Condensed, SIL Open Font License, via Fontsource.
- Textures and sounds are generated in code.

To rebuild the models, download the source files named in `tools/convert-characters.mjs` and run `node tools/convert-characters.mjs <folder>`.
