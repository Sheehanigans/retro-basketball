/**
 * Mattel Electronics Basketball (1978) — LED Renderer, 7-Segment SVG & Controls Binding
 */
(function (global) {
  'use strict';

  const { BasketballEngine, COLS, ROWS, SHOT_ODDS, SKILL_CONFIG } = global.MattelEngine;
  const PiezoAudio = global.MattelAudio;

  // 7-segment bitmask: [a, b, c, d, e, f, g]
  const SEG_MAP = {
    '0': [1, 1, 1, 1, 1, 1, 0],
    '1': [0, 1, 1, 0, 0, 0, 0],
    '2': [1, 1, 0, 1, 1, 0, 1],
    '3': [1, 1, 1, 1, 0, 0, 1],
    '4': [0, 1, 1, 0, 0, 1, 1],
    '5': [1, 0, 1, 1, 0, 1, 1],
    '6': [1, 0, 1, 1, 1, 1, 1],
    '7': [1, 1, 1, 0, 0, 0, 0],
    '8': [1, 1, 1, 1, 1, 1, 1],
    '9': [1, 1, 1, 1, 0, 1, 1],
    '-': [0, 0, 0, 0, 0, 0, 1],
    ' ': [0, 0, 0, 0, 0, 0, 0],
  };

  // Classic crisp beveled 7-segment SVG polygons (viewBox 0 0 28 48)
  const SEG_POLYS = [
    '5,3 23,3 20,7 8,7',          // a (top)
    '24,5 26,8 24,22 21,23 20,8', // b (top-right)
    '21,25 24,26 22,40 20,43 18,39', // c (bottom-right)
    '5,45 8,41 19,41 21,45',      // d (bottom)
    '4,26 7,25 6,39 3,43 2,40',   // e (bottom-left)
    '6,8 8,23 5,22 3,8 5,5',      // f (top-left)
    '7,24 9,21 19,21 21,24 19,27 9,27', // g (middle)
  ];

  function createSevenSegDigit() {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 28 48');
    svg.setAttribute('class', 'seg-digit');
    svg.setAttribute('aria-hidden', 'true');

    const segs = SEG_POLYS.map((pts) => {
      const poly = document.createElementNS(ns, 'polygon');
      poly.setAttribute('points', pts);
      poly.setAttribute('class', 'seg');
      svg.appendChild(poly);
      return poly;
    });

    return { svg, segs };
  }

  function buildCluster(container, digitCount, dotAfterIndex = -1) {
    container.innerHTML = '';
    const digits = [];
    let dotEl = null;
    for (let i = 0; i < digitCount; i++) {
      const d = createSevenSegDigit();
      container.appendChild(d.svg);
      digits.push(d);
      if (i === dotAfterIndex) {
        dotEl = document.createElement('span');
        dotEl.className = 'seg-dot';
        dotEl.setAttribute('aria-hidden', 'true');
        container.appendChild(dotEl);
      }
    }
    return { digits, dotEl };
  }

  function renderCluster(cluster, text, showDot = false) {
    const padded = text.padStart(cluster.digits.length, ' ');
    for (let i = 0; i < cluster.digits.length; i++) {
      const ch = padded[i] || ' ';
      const mask = SEG_MAP[ch] || SEG_MAP[' '];
      const segs = cluster.digits[i].segs;
      for (let s = 0; s < 7; s++) {
        segs[s].classList.toggle('on', Boolean(mask[s]));
      }
    }
    if (cluster.dotEl) {
      cluster.dotEl.classList.toggle('on', Boolean(showDot));
    }
  }

  // Bind tactile game button with zero-latency pointerdown on touch/mouse + Enter/Space keyboard support
  function bindGameButton(el, handler) {
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      handler();
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handler();
      }
    });
  }

  // Initialize DOM & Controller
  function init() {
    const audio = new PiezoAudio();

    const layoutGrid = document.getElementById('layoutGrid');
    const playbookPanel = document.getElementById('playbookPanel');
    const btnPlaybook = document.getElementById('btnPlaybook');
    const btnHidePlaybook = document.getElementById('btnHidePlaybook');

    const ledGrid = document.getElementById('ledGrid');
    const ledBasket = document.getElementById('ledBasket');
    const courtViewport = document.getElementById('courtViewport');
    const ambientGlow = document.getElementById('ambientGlow');
    const lensBanner = document.getElementById('lensBanner');
    const lensBannerTitle = document.getElementById('lensBannerTitle');
    const lensBannerSub = document.getElementById('lensBannerSub');

    const pipVisitor = document.getElementById('pipVisitor');
    const pipHome = document.getElementById('pipHome');
    const quarterLabel = document.getElementById('quarterLabel');
    const skillBadge = document.getElementById('skillBadge');
    const segShotEl = document.getElementById('segShot');
    const tickerText = document.getElementById('tickerText');
    const tickerDot = document.getElementById('tickerDot');

    // Box score refs
    const rowVisitor = document.getElementById('rowVisitor');
    const rowHome = document.getElementById('rowHome');
    const tagVisitor = document.getElementById('tagVisitor');
    const tagHome = document.getElementById('tagHome');
    const statVisPts = document.getElementById('statVisPts');
    const statVisFg = document.getElementById('statVisFg');
    const statVisOreb = document.getElementById('statVisOreb');
    const statVisBlk = document.getElementById('statVisBlk');
    const statHomePts = document.getElementById('statHomePts');
    const statHomeFg = document.getElementById('statHomeFg');
    const statHomeOreb = document.getElementById('statHomeOreb');
    const statHomeBlk = document.getElementById('statHomeBlk');

    // Playbook drawer visibility: open by default on desktop, closed on mobile so handheld fills screen
    let playbookOpen = global.innerWidth > 820;
    function setPlaybookOpen(open, withSound = false) {
      playbookOpen = Boolean(open);
      playbookPanel.hidden = !playbookOpen;
      layoutGrid.classList.toggle('playbook-hidden', !playbookOpen);
      btnPlaybook.setAttribute('aria-expanded', String(playbookOpen));
      if (withSound) {
        audio.switchClick();
      }
    }
    setPlaybookOpen(playbookOpen, false);

    // Build 7-segment LED clusters
    const clusterVisitor = buildCluster(document.getElementById('segVisitor'), 2);
    const clusterTime = buildCluster(document.getElementById('segTime'), 3, 1); // e.g. 12.0
    const clusterShot = buildCluster(segShotEl, 2);
    const clusterHome = buildCluster(document.getElementById('segHome'), 2);

    // Build 4x5 LED Court Sockets
    const cellNodes = [];
    for (let r = 0; r < ROWS; r++) {
      const rowArr = [];
      for (let c = 0; c < COLS; c++) {
        const socket = document.createElement('div');
        socket.className = 'led-socket';
        socket.dataset.row = String(r);
        socket.dataset.col = String(c);
        socket.dataset.state = 'off';
        socket.setAttribute('role', 'gridcell');
        socket.setAttribute('aria-label', `Row ${r + 1} Column ${c + 1}`);

        const diode = document.createElement('span');
        diode.className = 'led-diode';
        socket.appendChild(diode);

        const pct = document.createElement('span');
        pct.className = 'led-zone-pct';
        pct.textContent = `${Math.round(SHOT_ODDS[r][c] * 100)}%`;
        socket.appendChild(pct);

        ledGrid.appendChild(socket);
        rowArr.push(socket);
      }
      cellNodes.push(rowArr);
    }

    // Format simulated quarter clock (tenths -> "120" with decimal => 12.0)
    function formatClock(tenths) {
      const clamped = Math.max(0, Math.min(999, tenths));
      const whole = Math.floor(clamped / 10);
      const frac = clamped % 10;
      const wholeStr = whole < 10 ? ` ${whole}` : String(whole);
      return `${wholeStr}${frac}`;
    }

    // Main UI Render Callback
    function render(state) {
      // Ambient bounce glow
      ambientGlow.classList.toggle('is-off', !state.power);
      ambientGlow.classList.toggle('is-score', state.power && state.basketState === 'score');

      // Update slide switches visually
      document.getElementById('switchPower').dataset.pos = state.power ? '1' : '0';
      document.getElementById('switchPlayers').dataset.pos = state.playerMode === 1 ? '0' : '1';
      document.getElementById('switchSound').dataset.pos = audio.muted ? '1' : '0';
      document.getElementById('switchDifficulty').dataset.pos = String(state.skill - 1);

      const skillInfo = SKILL_CONFIG[state.skill];
      skillBadge.textContent = skillInfo ? skillInfo.label : 'PRO';

      // Ticker
      tickerText.textContent = state.statusText;
      tickerDot.style.opacity = state.power ? '1' : '0.2';

      // Team labels for 1P vs 2P
      tagVisitor.textContent = state.playerMode === 1 ? 'VISITOR (CPU)' : 'VISITOR (P1)';
      tagHome.textContent = state.playerMode === 1 ? 'HOME (YOU)' : 'HOME (P2)';

      // Box score stats
      statVisPts.textContent = String(state.scores.visitor);
      statVisFg.textContent = `${state.stats.visitor.fgm}/${state.stats.visitor.fga}`;
      statVisOreb.textContent = String(state.stats.visitor.oreb);
      statVisBlk.textContent = String(state.stats.visitor.blocked);

      statHomePts.textContent = String(state.scores.home);
      statHomeFg.textContent = `${state.stats.home.fgm}/${state.stats.home.fga}`;
      statHomeOreb.textContent = String(state.stats.home.oreb);
      statHomeBlk.textContent = String(state.stats.home.blocked);

      rowVisitor.classList.toggle('is-possession', state.power && state.possession === 'visitor');
      rowHome.classList.toggle('is-possession', state.power && state.possession === 'home');

      if (!state.power) {
        renderCluster(clusterVisitor, '  ');
        renderCluster(clusterTime, '   ', false);
        renderCluster(clusterShot, '  ');
        renderCluster(clusterHome, '  ');
        pipVisitor.classList.remove('is-active');
        pipHome.classList.remove('is-active');
        segShotEl.classList.remove('is-urgent');
        ledBasket.dataset.state = 'off';
        for (let r = 0; r < ROWS; r++) {
          for (let c = 0; c < COLS; c++) {
            cellNodes[r][c].dataset.state = 'off';
          }
        }
        lensBanner.hidden = false;
        lensBannerTitle.textContent = 'POWER OFF';
        lensBannerSub.textContent = 'SLIDE POWER SWITCH TO ON';
        return;
      }

      // Powered ON: 7-Segment LED Scoreboard
      const qText = state.quarter > 4 ? `OT${state.quarter - 4}` : `Q${state.quarter}`;
      quarterLabel.textContent = qText;

      const visStr = String(Math.min(99, state.scores.visitor)).padStart(2, '0');
      const homeStr = String(Math.min(99, state.scores.home)).padStart(2, '0');
      const shotStr = String(state.shotClock).padStart(2, '0');

      renderCluster(clusterVisitor, visStr);
      renderCluster(clusterTime, formatClock(state.clockTenths), true);
      renderCluster(clusterShot, shotStr);
      renderCluster(clusterHome, homeStr);

      pipVisitor.classList.toggle('is-active', state.possession === 'visitor');
      pipHome.classList.toggle('is-active', state.possession === 'home');
      segShotEl.classList.toggle('is-urgent', state.shotClock <= 5 && state.phase === 'PLAYING');

      // Reset all 20 court LEDs
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          cellNodes[r][c].dataset.state = 'off';
        }
      }

      // Draw 5 Defenders (dim red LEDs)
      for (const d of state.defenders) {
        if (d.row >= 0 && d.row < ROWS && d.col >= 0 && d.col < COLS) {
          cellNodes[d.row][d.col].dataset.state = 'defender';
        }
      }

      // Draw Offensive Player (bright pulsing LED)
      const isCpu = state.playerMode === 1 && state.possession === 'visitor';
      if (state.player.row >= 0 && state.player.row < ROWS) {
        cellNodes[state.player.row][state.player.col].dataset.state = isCpu
          ? 'cpu-player'
          : 'player';
      }

      // Draw Ball in Flight (overrides cell LED with bright shot dot)
      if (state.ballPos && state.ballPos !== 'BASKET') {
        cellNodes[state.ballPos.row][state.ballPos.col].dataset.state = 'ball';
      }

      // Draw Blocked Shot Flash
      if (state.blockedCell) {
        cellNodes[state.blockedCell.row][state.blockedCell.col].dataset.state = 'blocked';
      }

      // Draw Rebound Bounce Flash
      if (state.reboundCell) {
        cellNodes[state.reboundCell.row][state.reboundCell.col].dataset.state = 'rebound';
      }

      // Basket LED
      if (state.basketState === 'score') {
        ledBasket.dataset.state = 'score';
      } else if (state.basketState === 'miss') {
        ledBasket.dataset.state = 'miss';
      } else if (state.ballPos === 'BASKET') {
        ledBasket.dataset.state = 'ball';
      } else {
        ledBasket.dataset.state = 'off';
      }

      // Overlay Banner for Quarter End / Game Over / Paused Score Check
      if (state.phase === 'GAME_OVER') {
        lensBanner.hidden = false;
        const winner = state.scores.home > state.scores.visitor ? 'HOME WINS' : 'VISITOR WINS';
        lensBannerTitle.textContent = `FINAL • ${winner}`;
        lensBannerSub.textContent = `VIS ${state.scores.visitor} — HOME ${state.scores.home}  •  TAP SHOOT FOR NEW GAME`;
      } else if (state.phase === 'QUARTER_END') {
        lensBanner.hidden = false;
        const title =
          state.quarter === 2
            ? 'HALFTIME'
            : state.quarter >= 4
            ? 'OVERTIME!'
            : `END OF Q${state.quarter}`;
        lensBannerTitle.textContent = title;
        lensBannerSub.textContent = `VIS ${state.scores.visitor} — HOME ${state.scores.home}  •  TAP SHOOT TO CONTINUE`;
      } else if (state.paused && state.showScoreOverlay) {
        lensBanner.hidden = false;
        lensBannerTitle.textContent = 'SCORE / PAUSED';
        lensBannerSub.textContent = `VIS ${state.scores.visitor} — HOME ${state.scores.home}  •  TAP SCORE OR SHOOT TO RESUME`;
      } else {
        lensBanner.hidden = true;
      }
    }

    const engine = new BasketballEngine(audio, render);
    global.mattelGame = engine;

    // Helper for visual key/button feedback
    function pulseElement(el, className = 'is-pressed', duration = 130) {
      if (!el) return;
      el.classList.add(className);
      clearTimeout(el._pulseTimer);
      el._pulseTimer = setTimeout(() => el.classList.remove(className), duration);
    }

    const btnUp = document.getElementById('btnUp');
    const btnDown = document.getElementById('btnDown');
    const btnLeft = document.getElementById('btnLeft');
    const btnRight = document.getElementById('btnRight');
    const btnShoot = document.getElementById('btnShoot');
    const btnScore = document.getElementById('btnScore');
    const btnReset = document.getElementById('btnReset');

    const keyUp = document.getElementById('keyUp');
    const keyDown = document.getElementById('keyDown');
    const keyLeft = document.getElementById('keyLeft');
    const keyRight = document.getElementById('keyRight');
    const keySpace = document.getElementById('keySpace');
    const keyP = document.getElementById('keyP');
    const keyR = document.getElementById('keyR');
    const keyM = document.getElementById('keyM');
    const keyB = document.getElementById('keyB');

    // On-screen Hardware Game Controls (zero-latency pointerdown for mobile!)
    bindGameButton(btnUp, () => {
      pulseElement(btnUp);
      engine.movePlayer(0, -1);
    });
    bindGameButton(btnDown, () => {
      pulseElement(btnDown);
      engine.movePlayer(0, 1);
    });
    bindGameButton(btnLeft, () => {
      pulseElement(btnLeft);
      engine.movePlayer(-1, 0);
    });
    bindGameButton(btnRight, () => {
      pulseElement(btnRight);
      engine.movePlayer(1, 0);
    });
    bindGameButton(btnShoot, () => {
      pulseElement(btnShoot);
      engine.shoot();
    });

    // Utility Bar Buttons
    btnScore.addEventListener('click', () => {
      pulseElement(btnScore);
      engine.toggleScoreDisplay();
    });
    btnReset.addEventListener('click', () => {
      pulseElement(btnReset);
      if (!engine.power) {
        engine.setPower(true);
      } else {
        engine.resetMatch(true);
      }
    });
    btnPlaybook.addEventListener('click', () => {
      pulseElement(btnPlaybook);
      setPlaybookOpen(!playbookOpen, true);
    });
    btnHidePlaybook.addEventListener('click', () => {
      setPlaybookOpen(false, true);
    });

    // Bottom Physical Slide Switches
    document.querySelectorAll('#switchPower .slide-zone').forEach((zone) => {
      zone.addEventListener('click', () => {
        engine.setPower(zone.dataset.power === '1');
      });
    });

    document.querySelectorAll('#switchPlayers .slide-zone').forEach((zone) => {
      zone.addEventListener('click', () => {
        engine.setPlayerMode(Number(zone.dataset.mode));
      });
    });

    document.querySelectorAll('#switchSound .slide-zone').forEach((zone) => {
      zone.addEventListener('click', () => {
        const wantMute = zone.dataset.sound === 'off';
        audio.setMuted(wantMute);
        if (!wantMute) audio.switchClick();
        engine.emit();
      });
    });

    document.querySelectorAll('#switchDifficulty .slide-zone').forEach((zone) => {
      zone.addEventListener('click', () => {
        engine.setDifficulty(Number(zone.dataset.diff));
      });
    });

    // Display Options
    document.getElementById('toggleZones').addEventListener('change', (e) => {
      courtViewport.classList.toggle('show-zones', e.target.checked);
    });

    document.getElementById('toggleHighGlow').addEventListener('change', (e) => {
      document.documentElement.style.setProperty('--glow-scale', e.target.checked ? '1' : '0.45');
    });

    // Native <dialog> Manual Modal
    const manualDialog = document.getElementById('manualDialog');
    document.getElementById('btnOpenManual').addEventListener('click', () => {
      manualDialog.showModal();
    });
    document.getElementById('btnCloseManual').addEventListener('click', () => {
      manualDialog.close();
    });
    manualDialog.addEventListener('click', (e) => {
      if (e.target === manualDialog) manualDialog.close();
    });

    // Keyboard Controls (Arrow keys + WASD + Spacebar + P/R/M/B)
    window.addEventListener('keydown', (e) => {
      if (manualDialog.open) return;

      const key = e.key;
      const lower = key.toLowerCase();

      if (key === 'ArrowUp' || lower === 'w') {
        e.preventDefault();
        pulseElement(btnUp);
        pulseElement(keyUp, 'is-lit');
        engine.movePlayer(0, -1);
      } else if (key === 'ArrowDown' || lower === 's') {
        e.preventDefault();
        pulseElement(btnDown);
        pulseElement(keyDown, 'is-lit');
        engine.movePlayer(0, 1);
      } else if (key === 'ArrowLeft' || lower === 'a') {
        e.preventDefault();
        pulseElement(btnLeft);
        pulseElement(keyLeft, 'is-lit');
        engine.movePlayer(-1, 0);
      } else if (key === 'ArrowRight' || lower === 'd') {
        e.preventDefault();
        pulseElement(btnRight);
        pulseElement(keyRight, 'is-lit');
        engine.movePlayer(1, 0);
      } else if (key === ' ' || e.code === 'Space') {
        e.preventDefault();
        if (e.repeat) return;
        pulseElement(btnShoot);
        pulseElement(keySpace, 'is-lit');
        engine.shoot();
      } else if (lower === 'p') {
        e.preventDefault();
        pulseElement(btnScore);
        pulseElement(keyP, 'is-lit');
        engine.toggleScoreDisplay();
      } else if (lower === 'r') {
        e.preventDefault();
        pulseElement(btnReset);
        pulseElement(keyR, 'is-lit');
        if (!engine.power) engine.setPower(true);
        else engine.resetMatch(true);
      } else if (lower === 'm') {
        e.preventDefault();
        pulseElement(keyM, 'is-lit');
        audio.setMuted(!audio.muted);
        if (!audio.muted) audio.switchClick();
        engine.emit();
      } else if (lower === 'b') {
        e.preventDefault();
        pulseElement(btnPlaybook);
        pulseElement(keyB, 'is-lit');
        setPlaybookOpen(!playbookOpen, true);
      }
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})(window);
