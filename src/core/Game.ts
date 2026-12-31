import { CircleGeometry, Mesh, MeshBasicMaterial, RingGeometry, Vector3 } from 'three';
import { AudioManager } from '../audio/AudioManager';
import type { Character } from '../characters/Character';
import { loadCharacters } from '../characters/loadCharacters';
import { other, sideSign, TABLE, type Side } from '../config';
import { describePoint } from '../match/MatchManager';
import { initRapier, type ContactEvent } from '../physics/PhysicsWorld';
import { serveTarget } from '../player/PlayerShot';
import { KeyboardInput } from '../player/KeyboardInput';
import { PointerInput } from '../player/PointerInput';
import { BallView } from '../scene/BallView';
import { SceneManager } from '../scene/SceneManager';
import { UI, type Action, type Settings } from '../ui/UI';
import { loadSettings, saveSettings } from './settings';
import { Simulation, type SimEvent } from './Simulation';

type State = 'loading' | 'menu' | 'playing' | 'paused' | 'result';

const OPPONENT_NAME = 'Marco Varga';

/** Application lifecycle: owns the loop and connects simulation, scene, characters, UI and audio. */
export class Game {
  private state: State = 'loading';
  private readonly settings: Settings = loadSettings();
  private readonly scene: SceneManager;
  private readonly ui: UI;
  private readonly audio = new AudioManager();
  private readonly input: PointerInput;
  private readonly keys = new KeyboardInput();
  private readonly ballView = new BallView();
  private readonly aim: Mesh<RingGeometry, MeshBasicMaterial>;
  private readonly abort = new AbortController();
  private characters: Record<Side, Character> | null = null;
  private sim: Simulation | null = null;
  private lastSwing = -1;
  private firstServer: Side = 'player';
  private helpOpen = false;
  private raf = 0;
  private lastTime = 0;

  private readonly ballPos = new Vector3(0, TABLE.height + 0.02, 0.5);
  private readonly paddlePos: Record<Side, Vector3> = {
    player: new Vector3(0.3, 1, 1.7), opponent: new Vector3(-0.3, 1, -1.7),
  };
  /** Points the player's body must never hide. */
  private readonly watched = [this.ballPos, this.paddlePos.player];
  private readonly still = new Vector3();
  private readonly restNormal: Record<Side, Vector3> = { player: new Vector3(0, 0, -1), opponent: new Vector3(0, 0, 1) };

  constructor(canvas: HTMLCanvasElement, uiRoot: HTMLElement) {
    this.ui = new UI(uiRoot, {
      onAction: (a) => this.onAction(a),
      onSettings: (s) => this.changeSettings(s),
    });
    this.ui.applySettings(this.settings);
    this.ui.setOpponent(OPPONENT_NAME);
    this.scene = new SceneManager(canvas);
    this.scene.setQuality(this.settings.quality);
    this.scene.scene.add(this.ballView.group);
    this.aim = new Mesh(
      new RingGeometry(0.065, 0.085, 40).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ color: '#f2b632', transparent: true, opacity: 0.95, depthWrite: false }),
    );
    this.aim.add(new Mesh(new CircleGeometry(0.016, 20).rotateX(-Math.PI / 2), this.aim.material));
    this.aim.position.y = TABLE.height + 0.004;
    this.aim.visible = false;
    this.scene.scene.add(this.aim);
    this.input = new PointerInput(canvas, this.scene.rig.camera, () => this.serve(), (distance) => {
      // Ignore the tiny jitter of a mouse resting on the desk.
      if (distance >= 4) this.keys.active = false;
    });

    const opts = { signal: this.abort.signal };
    window.addEventListener('resize', () => this.scene.resize(), opts);
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause(); }, opts);
    window.addEventListener('blur', () => this.pause(), opts);
    window.addEventListener('keydown', (e) => this.onKey(e), opts);
    window.addEventListener('keyup', (e) => this.keys.release(e.code), opts);
    this.audio.setVolume(this.settings.volume);
    this.audio.setMuted(this.settings.muted);
  }

  async start(): Promise<void> {
    const [characters] = await Promise.all([loadCharacters((f) => this.ui.setProgress(f)), initRapier()]);
    this.characters = characters;
    for (const c of Object.values(characters)) this.scene.scene.add(c.root, c.paddle);
    this.scene.rig.snap('menu');
    this.scene.renderer.compile(this.scene.scene, this.scene.rig.camera);
    this.toMenu();
    this.lastTime = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private onKey(e: KeyboardEvent): void {
    if (this.helpOpen) {
      if (e.code === 'Escape') this.toggleHelp(false);
      return;
    }
    if (e.code === 'KeyH' && this.state === 'playing') this.onAction('toggleShots');
    else if (e.code === 'Escape' || e.code === 'KeyP') {
      if (this.state === 'playing') this.pause();
      else if (this.state === 'paused') this.resume();
    } else if (this.state === 'playing' && this.sim && KeyboardInput.handles(e.code) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      const { target } = this.sim.player;
      this.keys.activate(target.x, target.z);
      this.keys.press(e.code);
      if (e.repeat) return;
      if (e.code === 'Space' && this.sim.awaitingPlayerServe) this.serve();
      else if (this.sim.match.phase === 'rally') this.keys.swingKey(e.code);
    }
  }

  private onAction(a: Action): void {
    this.audio.unlock();
    this.audio.click();
    switch (a) {
      case 'play': this.startMatch('player'); break;
      case 'restart': this.startMatch(this.state === 'result' ? other(this.firstServer) : this.firstServer); break;
      case 'pause': this.pause(); break;
      case 'resume': this.resume(); break;
      case 'menu': this.toMenu(); break;
      case 'mute': this.changeSettings({ muted: !this.settings.muted }); break;
      case 'help': this.toggleHelp(true); break;
      case 'closeHelp': this.toggleHelp(false); break;
      case 'toggleShots':
        // Keep Space for the paddle instead of re-pressing this button.
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        this.changeSettings({ showShots: !this.settings.showShots }); break;
      case 'reload': window.location.reload(); break;
    }
  }

  /** The guide opens from the menu and from pause, and returns to where it came from. */
  private toggleHelp(open: boolean): void {
    this.helpOpen = open;
    this.ui.show(open ? 'help' : this.state === 'paused' ? 'pause' : 'menu');
  }

  private changeSettings(s: Partial<Settings>): void {
    Object.assign(this.settings, s);
    if (s.quality) this.scene.setQuality(s.quality);
    if (s.volume !== undefined) this.audio.setVolume(s.volume);
    if (s.muted !== undefined) this.audio.setMuted(s.muted);
    this.ui.applySettings(this.settings);
    saveSettings(this.settings);
  }

  private endMatch(): void {
    this.sim?.dispose();
    this.sim = null;
    this.input.enabled = false;
    this.aim.visible = false;
  }

  private toMenu(): void {
    this.endMatch();
    this.state = 'menu';
    this.ui.showHud(false);
    this.ui.show('menu');
    this.scene.rig.setMode('menu');
    this.audio.setPaused(false);
    this.eachCharacter((c, side) => {
      c.setMood('idle');
      c.place(0, 2 * sideSign(side));
    });
    this.ballPos.set(0.2, TABLE.height + 0.02, 0.5);
    this.ballView.resetTrail(this.ballPos);
  }

  private startMatch(firstServer: Side): void {
    this.endMatch();
    this.firstServer = firstServer;
    this.lastSwing = -1;
    this.input.reset();
    this.keys.reset();
    this.sim = new Simulation({
      difficulty: this.settings.difficulty, firstServer, onEvent: (e) => this.onSimEvent(e),
    });
    this.state = 'playing';
    this.input.enabled = true;
    this.ui.show(null);
    this.ui.showHud(true);
    this.ui.setHint('');
    this.ui.setStatus('');
    this.ui.setScore(0, 0, firstServer, null);
    this.ui.call('Match start', firstServer === 'player' ? 'You serve first' : `${OPPONENT_NAME} serves first`, 'neutral', 1.4);
    this.audio.setPaused(false);
    this.audio.matchStart();
    this.scene.arena.excite(0.5);
    this.scene.rig.setMode('match');
    this.eachCharacter((c, side) => {
      c.prefer('forehand');
      c.setMood('play');
      c.place(0, 2 * sideSign(side));
    });
    this.ballView.resetTrail(this.sim.ball.pos);
  }

  private pause(): void {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.keys.releaseAll();
    this.input.enabled = false;
    this.audio.setPaused(true);
    this.ui.show('pause');
  }

  private resume(): void {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.input.enabled = true;
    this.audio.setPaused(false);
    this.ui.show(null);
  }

  private serve(): void {
    if (this.state === 'playing') this.sim?.requestServe();
  }

  private eachCharacter(fn: (c: Character, side: Side) => void): void {
    if (!this.characters) return;
    fn(this.characters.player, 'player');
    fn(this.characters.opponent, 'opponent');
  }

  private onSimEvent(e: SimEvent): void {
    const sim = this.sim;
    switch (e.type) {
      case 'contact': this.onContact(e.contact); break;
      case 'swing': this.characters?.opponent.swing(e.stroke); break;
      case 'shot': this.ui.markShot([e.kind, e.angle]); break;
      case 'toss':
        if (e.side === 'player') this.ui.markShot(['serve']);
        this.characters?.[e.side].swing('serve');
        this.ui.setHint('');
        this.updateStatus('');
        break;
      case 'serveReady': {
        this.eachCharacter((c) => { c.prefer('forehand'); c.setMood('play'); });
        if (sim) this.ballView.resetTrail(sim.ball.pos);
        const mine = e.server === 'player';
        const touch = this.ui.isTouch;
        this.ui.setHint(!mine ? '' : touch ? 'Drag to aim, lift to serve' : 'Aim with the mouse or arrow keys. Click or press Space to serve.');
        this.updateStatus(mine ? 'Your serve' : `${OPPONENT_NAME} to serve`);
        if (sim) this.ui.setScore(sim.match.scoring.player, sim.match.scoring.opponent, e.server, null);
        break;
      }
      case 'point': {
        if (!sim) break;
        const won = e.winner === 'player';
        const { scoring } = sim.match;
        this.ui.setScore(scoring.player, scoring.opponent, scoring.server, e.winner);
        this.ui.call(won ? 'Your point' : `Point ${OPPONENT_NAME}`, describePoint(e.winner, e.reason, OPPONENT_NAME), won ? 'good' : 'bad');
        this.ui.setHint('');
        this.ui.setStatus('');
        if (won) this.audio.pointWon();
        else this.audio.pointLost();
        this.scene.arena.excite(won ? 0.9 : 0.5);
        this.characters?.[other(e.winner)].setMood('miss');
        break;
      }
      case 'let':
        this.ui.call('Let', 'The serve clipped the net. Replay the point.', 'neutral');
        break;
      case 'finished': this.finish(e.winner); break;
      case 'matchStart': break;
    }
  }

  private updateStatus(fallback: string): void {
    const s = this.sim?.match.scoring;
    if (!s) return;
    if (s.matchPoint) this.ui.setStatus(s.matchPoint === 'player' ? 'Match point for you' : `Match point ${OPPONENT_NAME}`);
    else if (s.isDeuce && s.player === s.opponent) this.ui.setStatus('Deuce');
    else this.ui.setStatus(fallback);
  }

  private onContact(c: ContactEvent): void {
    switch (c.kind) {
      case 'paddle':
        this.audio.paddle(c.speed, c.side);
        if (c.side === 'player' && this.sim && this.sim.time - this.lastSwing > 0.4 && this.sim.match.referee.hits > 1) {
          this.swingPlayer(0.26);
        }
        break;
      case 'table': this.audio.table(c.speed); break;
      case 'net': this.audio.net(c.speed); break;
      case 'tableEdge': this.audio.table(c.speed); break;
      case 'floor': this.audio.floor(c.speed); break;
    }
  }

  private finish(winner: Side): void {
    const m = this.sim?.match;
    if (!m) return;
    this.state = 'result';
    this.input.enabled = false;
    this.aim.visible = false;
    const won = winner === 'player';
    this.audio.matchEnd(won);
    this.scene.arena.excite(1);
    if (this.characters) this.scene.rig.setStar(this.characters[winner].root.position);
    this.scene.rig.setMode('result', 2);
    this.characters?.[winner].setMood('victory');
    this.characters?.[other(winner)].setMood('defeat');
    this.ui.showHud(false);
    this.ui.showResult(won, OPPONENT_NAME, m.scoring.player, m.scoring.opponent, m.duration, m.longestRally);
  }

  private swingPlayer(offset: number): void {
    const c = this.characters?.player;
    if (!c || !this.sim) return;
    this.lastSwing = this.sim.time;
    c.swing(this.playerStroke(c), offset);
  }

  /** Forehand or backhand, with hysteresis so the stance does not flicker. */
  private stance: 'forehand' | 'backhand' = 'forehand';
  private playerStroke(c: Character): 'forehand' | 'backhand' {
    const l = c.lateral(this.sim?.player.paddle.pos.x ?? 0);
    if (l < -0.02) this.stance = 'backhand';
    else if (l > 0.22) this.stance = 'forehand';
    return this.stance;
  }

  private readonly frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.25, Math.max(0, (now - this.lastTime) / 1000));
    this.lastTime = now;
    const paused = this.state === 'paused';
    if (this.sim && !paused) this.updateMatch(this.sim, dt);
    if (!paused) this.updateCharacters(Math.min(dt, 0.05));
    this.scene.rig.update(paused ? 0 : dt, this.paddlePos.player.x, this.ballPos.x);
    this.characters?.player.updateFade(this.scene.rig.camera.position, this.watched, paused ? 0 : dt);
    this.scene.render(paused ? 0 : dt);
  };

  private updateMatch(sim: Simulation, dt: number): void {
    if (this.keys.active) {
      this.keys.update(Math.min(dt, 0.1), sim.player.arrivalX);
      sim.player.setPointer(this.keys.x, this.keys.z);
      sim.player.swingOverride = this.keys.swing;
    } else {
      sim.player.setPointer(this.input.target.x, this.input.target.z, this.input.handZ);
      sim.player.swingOverride = null;
    }
    const alpha = this.state === 'playing' ? sim.advance(dt) : 1;
    this.ballPos.lerpVectors(sim.prevBallPos, sim.ball.pos, alpha);
    const { player, ai } = sim;
    this.paddlePos.player.lerpVectors(player.paddle.prevPos, player.paddle.pos, alpha);
    this.paddlePos.opponent.lerpVectors(ai.paddle.prevPos, ai.paddle.pos, alpha);

    const incoming = sim.match.phase === 'rally' && sim.ball.vel.z > 0 && sim.ball.pos.z > 0.1;
    if (incoming && player.paddle.vel.z < -1.8 && sim.time - this.lastSwing > 0.45) this.swingPlayer(0.15);

    this.aim.visible = this.state === 'playing' && sim.awaitingPlayerServe;
    if (this.aim.visible) {
      const t = serveTarget(sim.player.target.x, sim.player.target.z);
      this.aim.position.x = t.x;
      this.aim.position.z = t.z;
    }
    this.ballView.update(this.ballPos, sim.ball.omega, sim.serve.stage === 'none' ? sim.ball.vel.length() : 0, this.scene.rig.camera, dt);
  }

  private updateCharacters(dt: number): void {
    const sim = this.sim;
    this.ballView.group.visible = this.state !== 'result';
    if (!sim) this.ballView.update(this.ballPos, this.still, 0, this.scene.rig.camera, dt);
    this.eachCharacter((c, side) => {
      if (sim && this.state === 'playing') {
        if (sim.serve.stage !== 'none') c.prefer('forehand');
        else if (side === 'player') c.prefer(this.playerStroke(c));
        else c.prefer(sim.ai.stroke);
      }
      const paddle = sim ? (side === 'player' ? sim.player.paddle : sim.ai.paddle) : null;
      const holdsBall = sim !== null && sim.serve.server === side && sim.match.phase !== 'pointOver' &&
        (sim.serve.stage === 'ready' || (sim.serve.stage === 'toss' && sim.serve.time < 0.09));
      c.update(dt, {
        paddlePos: this.paddlePos[side],
        paddleNormal: paddle?.normal ?? this.restNormal[side],
        ballPos: this.ballPos,
        holdsBall,
      });
    });
  }

  /** Read-only view for automated browser tests. */
  get debug(): { state: State; sim: Simulation | null; scene: SceneManager; input: PointerInput } {
    return { state: this.state, sim: this.sim, scene: this.scene, input: this.input };
  }

  showError(message: string): void {
    this.ui.showError(message);
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.abort.abort();
    this.endMatch();
    this.input.dispose();
    this.ui.dispose();
    this.audio.dispose();
    this.eachCharacter((c) => c.dispose());
    this.scene.dispose();
  }
}
