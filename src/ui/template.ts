import { SHOT_GUIDE, SHOT_LIST } from './shots';

/** Static markup only; all dynamic text is written through textContent. */
export const TEMPLATE = /* html */ `
<section class="screen loading" data-screen="loading">
  <p class="loading-text" role="status">Loading the arena</p>
  <div class="bar"><i data-ref="loadBar"></i></div>
</section>

<section class="screen menu" data-screen="menu" hidden>
  <div class="menu-column">
    <h1 class="logo"><span>Ping</span><span>Pong<b>3D</b></span></h1>
    <p class="tagline">First to 11. Win by two.</p>
    <button class="btn primary big" data-action="play">Play match</button>
    <fieldset class="choice" data-setting="difficulty">
      <legend>Opponent level</legend>
      <label><input type="radio" name="difficulty" value="easy" /><span>Easy</span></label>
      <label><input type="radio" name="difficulty" value="medium" /><span>Medium</span></label>
      <label><input type="radio" name="difficulty" value="hard" /><span>Hard</span></label>
    </fieldset>
    <fieldset class="choice" data-setting="quality">
      <legend>Graphics</legend>
      <label><input type="radio" name="quality" value="low" /><span>Low</span></label>
      <label><input type="radio" name="quality" value="medium" /><span>Medium</span></label>
      <label><input type="radio" name="quality" value="high" /><span>High</span></label>
    </fieldset>
    <div class="sound-row">
      <label class="volume">Volume <input type="range" min="0" max="100" step="5" data-ref="volume" /></label>
      <button class="btn small" data-action="mute" data-ref="menuMute"></button>
    </div>
    <button class="btn text" data-action="help">Shots and controls</button>
  </div>
</section>

<section class="screen dialog" data-screen="help" role="dialog" aria-modal="true" aria-labelledby="help-title" hidden>
  <div class="panel wide">
    <h2 id="help-title">Shots and controls</h2>
    <p class="lead"><span class="for-mouse">The paddle follows your mouse. Let the ball bounce on your side, then make one of these moves as you hit it.<br />On the keyboard, move with the <kbd>←</kbd> <kbd>↑</kbd> <kbd>↓</kbd> <kbd>→</kbd> or <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> keys and press a hit key as the ball reaches you.</span><span class="for-touch">Drag anywhere to move the paddle. Let the ball bounce on your side, then make one of these moves as you hit it.</span></p>
    <ul class="guide">${SHOT_GUIDE}</ul>
    <p class="lead">Forehand, backhand and paddle height are automatic.<span class="for-mouse"> Press H to show or hide the shot list in a match, and Esc or P to pause.</span><span class="for-touch"> Tap ? to show or hide the shot list in a match.</span></p>
    <button class="btn primary" data-action="closeHelp">Got it</button>
  </div>
</section>

<section class="hud" data-ref="hud" hidden>
  <div class="scoreboard" aria-label="Score">
    <div class="team left" data-ref="teamPlayer"><i class="serve-dot"></i><span class="name">You</span><strong data-ref="scorePlayer">0</strong></div>
    <div class="team right" data-ref="teamOpponent"><strong data-ref="scoreOpponent">0</strong><span class="name" data-ref="opponentName"></span><i class="serve-dot"></i></div>
    <p class="status" data-ref="status"></p>
  </div>
  <button class="btn icon" data-action="pause" aria-label="Pause">
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/></svg>
  </button>
  <button class="btn icon shots-toggle" data-action="toggleShots" data-ref="shotsToggle" aria-label="Shot list">?</button>
  <ul class="shots" data-ref="shots" aria-label="Shots">${SHOT_LIST}</ul>
  <div class="call" data-ref="call" role="status" aria-live="polite"><strong data-ref="callTitle"></strong><span data-ref="callReason"></span></div>
  <p class="hint" data-ref="hint"></p>
</section>

<section class="screen dialog" data-screen="pause" role="dialog" aria-modal="true" aria-labelledby="pause-title" hidden>
  <div class="panel">
    <h2 id="pause-title">Paused</h2>
    <button class="btn primary" data-action="resume">Resume</button>
    <button class="btn" data-action="help">Shots and controls</button>
    <button class="btn" data-action="restart">Restart match</button>
    <button class="btn" data-action="mute" data-ref="pauseMute"></button>
    <button class="btn" data-action="menu">Main menu</button>
  </div>
</section>

<section class="screen result" data-screen="result" aria-labelledby="result-title" hidden>
  <div class="panel">
    <h2 id="result-title" data-ref="resultTitle"></h2>
    <p class="final"><span data-ref="finalPlayer"></span><i></i><span data-ref="finalOpponent"></span></p>
    <p class="final-names"><span>You</span><span data-ref="resultOpponent"></span></p>
    <dl class="stats">
      <div><dt>Match time</dt><dd data-ref="duration"></dd></div>
      <div><dt>Longest rally</dt><dd data-ref="longest"></dd></div>
    </dl>
    <button class="btn primary" data-action="restart">Play again</button>
    <button class="btn" data-action="menu">Main menu</button>
  </div>
</section>

<section class="screen dialog" data-screen="error" role="alert" hidden>
  <div class="panel">
    <h2>The game could not start</h2>
    <p data-ref="errorText"></p>
    <button class="btn primary" data-action="reload">Try again</button>
  </div>
</section>
`;
