/**
 * Mattel Electronics Basketball (1978, Model 2437) — Core Game Engine & Defender AI
 *
 * Authentic 4x5 half-court LED grid + 1 centered Basket LED (21 court LEDs total):
 *   Columns: 0 (Left Wing), 1 (Left Lane), 2 (Right Lane), 3 (Right Wing)
 *   Rows:    0 (Baseline / Rim), 1 (Low Post), 2 (Free-Throw), 3 (Top of Key), 4 (Backcourt)
 *   Basket:  Centered directly above (col 1..2, row 0)
 *
 * Features:
 *   - 5-defender zone/pursuit AI with distinct roles (rim protector, wing guards, ball chasers)
 *   - 24-second shot clock & 4 x 12.0-minute compressed quarters (+ OT if tied)
 *   - PRO 1 (Standard) and PRO 2 (Fast/Pro) difficulty levels
 *   - 1P (Home vs CPU Visitor) and 2P (Pass & Play: Visitor vs Home)
 *   - Authentic shot trajectory, block detection, distance/contest probability & rebounding
 */
(function (global) {
  'use strict';

  const COLS = 4;
  const ROWS = 5;

  // Quarter lasts 12.0 simulated minutes (120 tenths). Each tenth = 500ms => 60s real-time quarter.
  const QUARTER_START_TENTHS = 120;
  const OT_START_TENTHS = 40;
  const TENTH_MS = 500;
  const SHOT_CLOCK_START = 24;

  const SKILL_CONFIG = {
    1: {
      label: 'ROOKIE',
      defenderTickMs: 650,
      defendersPerTick: 1,
      jitterChance: 0.24,
      blockFrontChance: 0.40,
      blockLaneChance: 0.12,
      contestPenalty: 0.06,
      cpuMoveMs: 540,
      cpuAggression: 0.34,
    },
    2: {
      label: 'PRO',
      defenderTickMs: 500,
      defendersPerTick: 2,
      jitterChance: 0.14,
      blockFrontChance: 0.54,
      blockLaneChance: 0.20,
      contestPenalty: 0.09,
      cpuMoveMs: 440,
      cpuAggression: 0.46,
    },
    3: {
      label: 'ALL-STAR',
      defenderTickMs: 360,
      defendersPerTick: 2,
      jitterChance: 0.07,
      blockFrontChance: 0.70,
      blockLaneChance: 0.30,
      contestPenalty: 0.13,
      cpuMoveMs: 340,
      cpuAggression: 0.58,
    },
    4: {
      label: 'LEGEND',
      defenderTickMs: 265,
      defendersPerTick: 3,
      jitterChance: 0.03,
      blockFrontChance: 0.82,
      blockLaneChance: 0.40,
      contestPenalty: 0.16,
      cpuMoveMs: 265,
      cpuAggression: 0.68,
    },
  };

  // Base uncontested shot make probability by (row, col)
  const SHOT_ODDS = [
    // row 0: Baseline corners & right under the rim
    [0.72, 0.90, 0.90, 0.72],
    // row 1: Low wings & paint/low post
    [0.60, 0.76, 0.76, 0.60],
    // row 2: Mid wings & free-throw line
    [0.46, 0.58, 0.58, 0.46],
    // row 3: Perimeter wings & top of key
    [0.30, 0.40, 0.40, 0.30],
    // row 4: Backcourt / half-court heave
    [0.14, 0.18, 0.18, 0.14],
  ];

  // Classic 2-3 half-court defensive shell starting coordinates
  // Role 0: Rim Protector (Center)
  // Role 1: Left Wing / Guard
  // Role 2: Right Wing / Guard
  // Role 3: Left High Pressure Chaser
  // Role 4: Right High Pressure Chaser
  function initialDefenders(inboundCol) {
    return [
      { id: 0, role: 'rim', col: inboundCol <= 1 ? 1 : 2, row: 0 },
      { id: 1, role: 'wingL', col: 0, row: 1 },
      { id: 2, role: 'wingR', col: 3, row: 1 },
      { id: 3, role: 'chaser', col: 1, row: 2 },
      { id: 4, role: 'chaser', col: 2, row: 2 },
    ];
  }

  class BasketballEngine {
    constructor(audio, onUpdate) {
      this.audio = audio;
      this.onUpdate = onUpdate || (() => {});

      this.power = true;
      this.skill = 2; // 1 = ROOKIE, 2 = PRO, 3 = ALL-STAR, 4 = LEGEND
      this.playerMode = 1; // 1 = 1P vs CPU, 2 = 2P Pass & Play

      this.timers = [];
      this.defenderInterval = null;
      this.clockInterval = null;
      this.shotClockInterval = null;
      this.cpuInterval = null;
      this.defenderTurnCursor = 0;

      this.resetMatch(false);
    }

    get config() {
      return SKILL_CONFIG[this.skill];
    }

    clearAllTimers() {
      this.timers.forEach((id) => clearTimeout(id));
      this.timers = [];
      if (this.defenderInterval) {
        clearInterval(this.defenderInterval);
        this.defenderInterval = null;
      }
      if (this.clockInterval) {
        clearInterval(this.clockInterval);
        this.clockInterval = null;
      }
      if (this.shotClockInterval) {
        clearInterval(this.shotClockInterval);
        this.shotClockInterval = null;
      }
      if (this.cpuInterval) {
        clearInterval(this.cpuInterval);
        this.cpuInterval = null;
      }
    }

    schedule(fn, ms) {
      const id = setTimeout(() => {
        this.timers = this.timers.filter((t) => t !== id);
        fn();
      }, ms);
      this.timers.push(id);
      return id;
    }

    setPower(on, skillLevel) {
      if (!on) {
        this.clearAllTimers();
        this.power = false;
        this.phase = 'OFF';
        this.statusText = 'POWER OFF — SLIDE POWER SWITCH TO ON';
        this.audio.switchClick();
        this.emit();
        return;
      }
      const wasOff = !this.power;
      const changedSkill = skillLevel && SKILL_CONFIG[skillLevel] && skillLevel !== this.skill;
      if (skillLevel && SKILL_CONFIG[skillLevel]) this.skill = skillLevel;
      this.power = true;
      if (wasOff) {
        this.audio.powerOn();
        this.resetMatch(false);
      } else if (changedSkill) {
        this.audio.switchClick();
        if (this.phase === 'PLAYING' || this.phase === 'CPU_TURN') {
          this.restartActiveLoops();
        }
        this.statusText = `DIFFICULTY: ${this.config.label}`;
        this.emit();
      }
    }

    setDifficulty(level) {
      if (!SKILL_CONFIG[level] || level === this.skill) return;
      this.skill = level;
      this.audio.switchClick();
      if (this.power) {
        if (this.phase === 'PLAYING' || this.phase === 'CPU_TURN') {
          this.restartActiveLoops();
        }
        this.statusText = `DIFFICULTY SET TO ${this.config.label}`;
      }
      this.emit();
    }

    setPlayerMode(mode) {
      if (mode !== 1 && mode !== 2) return;
      if (this.playerMode === mode) return;
      this.playerMode = mode;
      this.audio.switchClick();
      if (this.power) {
        this.resetMatch(false);
      } else {
        this.emit();
      }
    }

    resetMatch(playWhistle = true) {
      this.clearAllTimers();
      this.quarter = 1; // 1..4, 5 = OT
      this.clockTenths = QUARTER_START_TENTHS;
      this.shotClock = SHOT_CLOCK_START;
      this.scores = { home: 0, visitor: 0 };
      // In 1P mode Home always starts with the ball for instant fun; in 2P Visitor tips off first (classic Mattel!)
      this.possession = this.playerMode === 1 ? 'home' : 'visitor';
      this.showScoreOverlay = false;
      this.paused = false;
      this.lastEvent = 'TIPOFF';
      this.stats = {
        home: { fga: 0, fgm: 0, blocked: 0, oreb: 0, tov: 0 },
        visitor: { fga: 0, fgm: 0, blocked: 0, oreb: 0, tov: 0 },
      };

      this.ballPos = null; // { col, row } or 'BASKET' during shot/rebound animation
      this.basketState = 'off'; // 'off' | 'score' | 'miss'
      this.blockedCell = null; // { col, row } flash on rejection
      this.reboundCell = null; // { col, row } flash on rebound

      this.setupPossession(
        this.playerMode === 1
          ? 'TIP-OFF! ARROW KEYS TO DRIBBLE, SPACE TO SHOOT'
          : 'TIP-OFF! VISITOR BALL — ARROWS TO MOVE, SPACE TO SHOOT'
      );

      if (playWhistle && this.power) {
        this.audio.whistle();
      }
      this.emit();
    }

    setupPossession(customStatus) {
      this.clearAllTimers();
      const inboundCol = Math.random() < 0.5 ? 1 : 2;
      this.player = { col: inboundCol, row: ROWS - 1 };
      this.defenders = initialDefenders(inboundCol);
      this.shotClock = SHOT_CLOCK_START;
      this.ballPos = null;
      this.basketState = 'off';
      this.blockedCell = null;
      this.reboundCell = null;
      this.defenderTurnCursor = 0;
      this.clockRunning = false;

      if (this.playerMode === 1 && this.possession === 'visitor') {
        this.phase = 'CPU_TURN';
        this.statusText = customStatus || 'VISITOR (CPU) POSSESSION...';
        this.emit();
        this.startCpuPossession();
      } else {
        this.phase = 'READY';
        const teamLabel = this.possession === 'home' ? 'HOME' : 'VISITOR';
        this.statusText = customStatus || `${teamLabel} BALL — MOVE TO START 24s CLOCK`;
        this.emit();
      }
    }

    /**
     * Start clocks and defender AI once the offensive player makes their first move.
     */
    beginLivePlay() {
      if (this.phase !== 'READY') return;
      this.phase = 'PLAYING';
      this.clockRunning = true;
      this.showScoreOverlay = false;
      this.restartActiveLoops();
    }

    restartActiveLoops() {
      if (this.defenderInterval) clearInterval(this.defenderInterval);
      if (this.clockInterval) clearInterval(this.clockInterval);
      if (this.shotClockInterval) clearInterval(this.shotClockInterval);

      this.defenderInterval = setInterval(() => {
        if (!this.paused && (this.phase === 'PLAYING' || this.phase === 'CPU_TURN')) {
          this.stepDefenders();
        }
      }, this.config.defenderTickMs);

      this.clockInterval = setInterval(() => {
        if (!this.paused && this.clockRunning) {
          this.tickGameClock();
        }
      }, TENTH_MS);

      this.shotClockInterval = setInterval(() => {
        if (!this.paused && this.clockRunning) {
          this.tickShotClock();
        }
      }, 1000);
    }

    tickGameClock() {
      if (this.clockTenths > 0) {
        this.clockTenths -= 1;
      }
      if (this.clockTenths <= 0) {
        this.clockTenths = 0;
        // If a shot is mid-flight, allow the buzzer beater to resolve!
        if (this.phase === 'SHOOTING') {
          this.clockRunning = false;
          this.emit();
          return;
        }
        this.handleQuarterEnd();
        return;
      }
      this.emit();
    }

    tickShotClock() {
      if (this.phase !== 'PLAYING' && this.phase !== 'CPU_TURN') return;
      this.shotClock = Math.max(0, this.shotClock - 1);
      if (this.shotClock > 0 && this.shotClock <= 5) {
        this.audio.shotClockPip();
      }
      if (this.shotClock === 0) {
        this.handleShotClockViolation();
        return;
      }
      this.emit();
    }

    handleShotClockViolation() {
      this.clearAllTimers();
      this.clockRunning = false;
      this.phase = 'TURNOVER_ANIM';
      this.stats[this.possession].tov += 1;
      this.statusText = '24-SEC VIOLATION! TURNOVER';
      this.lastEvent = 'VIOLATION';
      this.audio.buzzer(0.5);
      this.emit();

      this.schedule(() => {
        if (!this.power) return;
        this.switchPossession();
      }, 1300);
    }

    handleQuarterEnd() {
      this.clearAllTimers();
      this.clockRunning = false;
      this.audio.buzzer(0.75);

      if (this.quarter >= 4 && this.scores.home !== this.scores.visitor) {
        this.phase = 'GAME_OVER';
        this.showScoreOverlay = true;
        const winner = this.scores.home > this.scores.visitor ? 'HOME' : 'VISITOR';
        this.statusText = `FINAL BUZZER — ${winner} WINS ${this.scores.home}–${this.scores.visitor}!`;
        this.lastEvent = 'FINAL';
        this.emit();
        return;
      }

      this.phase = 'QUARTER_END';
      this.showScoreOverlay = true;
      if (this.quarter === 2) {
        this.statusText = `HALFTIME — VIS ${this.scores.visitor} • HOME ${this.scores.home} (PRESS SPACE)`;
      } else if (this.quarter >= 4) {
        this.statusText = `TIED ${this.scores.home}–${this.scores.visitor}! OVERTIME COMING UP (PRESS SPACE)`;
      } else {
        this.statusText = `END OF Q${this.quarter} — VIS ${this.scores.visitor} • HOME ${this.scores.home} (PRESS SPACE)`;
      }
      this.lastEvent = 'QUARTER_END';
      this.emit();
    }

    advanceQuarter() {
      if (this.phase !== 'QUARTER_END') return;
      this.quarter += 1;
      this.clockTenths = this.quarter > 4 ? OT_START_TENTHS : QUARTER_START_TENTHS;
      this.showScoreOverlay = false;
      // Alternate quarter-opening possession
      if (this.playerMode === 1) {
        this.possession = this.quarter % 2 === 1 ? 'home' : 'visitor';
      } else {
        this.possession = this.possession === 'home' ? 'visitor' : 'home';
      }
      this.audio.whistle();
      const qLabel = this.quarter > 4 ? `OT${this.quarter - 4}` : `Q${this.quarter}`;
      const teamLabel = this.possession === 'home' ? 'HOME' : 'VISITOR';
      this.setupPossession(`${qLabel} TIP-OFF — ${teamLabel} BALL!`);
    }

    switchPossession(customStatus) {
      if (this.clockTenths <= 0) {
        this.handleQuarterEnd();
        return;
      }
      this.possession = this.possession === 'home' ? 'visitor' : 'home';
      this.showScoreOverlay = false;
      this.setupPossession(customStatus);
    }

    toggleScoreDisplay() {
      if (!this.power) return;
      if (this.phase === 'GAME_OVER' || this.phase === 'QUARTER_END') {
        this.audio.scoreBeep();
        return;
      }
      this.showScoreOverlay = !this.showScoreOverlay;
      this.paused = this.showScoreOverlay && (this.phase === 'PLAYING' || this.phase === 'CPU_TURN');
      this.audio.scoreBeep();
      this.statusText = this.showScoreOverlay
        ? `SCOREBOARD — VISITOR ${this.scores.visitor} • HOME ${this.scores.home} (PAUSED)`
        : `${this.possession.toUpperCase()} BALL — PLAY RESUMED`;
      this.emit();
    }

    isOccupiedByDefender(col, row, excludeId = -1) {
      return this.defenders.some((d) => d.id !== excludeId && d.col === col && d.row === row);
    }

    isPlayerInputAllowed() {
      if (!this.power || this.paused) return false;
      if (this.playerMode === 1 && this.possession === 'visitor') return false;
      return this.phase === 'READY' || this.phase === 'PLAYING';
    }

    /**
     * Move offensive player by (dc, dr).
     */
    movePlayer(dc, dr) {
      if (!this.power) return;
      if (this.phase === 'QUARTER_END') {
        this.advanceQuarter();
        return;
      }
      if (this.phase === 'GAME_OVER') {
        this.resetMatch(true);
        return;
      }
      if (this.paused) {
        this.toggleScoreDisplay();
        return;
      }
      if (!this.isPlayerInputAllowed()) return;

      if (this.phase === 'READY') {
        this.beginLivePlay();
      }

      const nc = this.player.col + dc;
      const nr = this.player.row + dr;

      // Court boundaries
      if (nc < 0 || nc >= COLS || nr < 0 || nr >= ROWS) {
        this.audio.bump();
        return;
      }

      // Blocked by a defender LED
      if (this.isOccupiedByDefender(nc, nr)) {
        this.audio.bump();
        this.statusText = 'LANE BLOCKED — WEAVE AROUND THE DEFENSE!';
        this.emit();
        return;
      }

      this.player.col = nc;
      this.player.row = nr;
      this.audio.dribble();

      // Provide subtle zone callout on the play-by-play ticker
      const odds = this.getCurrentShotOdds();
      const pct = Math.round(odds * 100);
      const teamLabel = this.possession === 'home' ? 'HOME' : 'VISITOR';
      this.statusText = `${teamLabel} DRIBBLING — SHOT WINDOW ~${pct}%`;
      this.emit();
    }

    /**
     * Count how many open orthogonal squares the offensive player can move into,
     * optionally simulating defender `simId` moved to `(simCol, simRow)`.
     */
    countPlayerOpenMoves(simId = -1, simCol = -1, simRow = -1) {
      const dirs = [
        { dc: 0, dr: -1 },
        { dc: 0, dr: 1 },
        { dc: -1, dr: 0 },
        { dc: 1, dr: 0 },
      ];
      let open = 0;
      for (const dir of dirs) {
        const nc = this.player.col + dir.dc;
        const nr = this.player.row + dir.dr;
        if (nc < 0 || nc >= COLS || nr < 0 || nr >= ROWS) continue;
        const blocked = this.defenders.some((d) => {
          const dc = d.id === simId ? simCol : d.col;
          const dr = d.id === simId ? simRow : d.row;
          return dc === nc && dr === nr;
        });
        if (!blocked) open += 1;
      }
      return open;
    }

    /**
     * If the offensive player somehow dribbled into a 0-exit dead end,
     * shift one adjacent defender back toward the paint to open a lane.
     */
    releaseTrapIfPinned() {
      if (this.countPlayerOpenMoves() > 0) return false;

      const adjacent = this.defenders.filter(
        (d) => Math.abs(d.col - this.player.col) + Math.abs(d.row - this.player.row) === 1
      );
      const dirs = [
        { dc: 0, dr: -1 },
        { dc: -1, dr: 0 },
        { dc: 1, dr: 0 },
        { dc: 0, dr: 1 },
      ];

      for (const d of adjacent) {
        const maxRow = d.role === 'rim' ? 2 : ROWS - 2; // Stay in frontcourt rows 0..3
        for (const dir of dirs) {
          const nc = d.col + dir.dc;
          const nr = d.row + dir.dr;
          if (nc < 0 || nc >= COLS || nr < 0 || nr > maxRow) continue;
          if (nc === this.player.col && nr === this.player.row) continue;
          if (this.isOccupiedByDefender(nc, nr, d.id)) continue;
          if (this.countPlayerOpenMoves(d.id, nc, nr) > 0) {
            d.col = nc;
            d.row = nr;
            return true;
          }
        }
      }
      return false;
    }

    /**
     * 5-Defender Zone + Pursuit AI
     * Moves 2 defenders per beat (rotating fairly) to create authentic 1978 LED rhythm.
     * Guarantees the player is never permanently boxed in with 0 exits.
     */
    stepDefenders() {
      let anyMoved = this.releaseTrapIfPinned();
      const count = this.config.defendersPerTick;

      for (let i = 0; i < count; i++) {
        const idx = (this.defenderTurnCursor + i) % this.defenders.length;
        const d = this.defenders[idx];
        const moved = this.moveSingleDefender(d);
        if (moved) anyMoved = true;
      }

      // Keep the defense subtly shifting if everyone stalled (prevents static lockups)
      if (!anyMoved) {
        for (let i = 0; i < this.defenders.length; i++) {
          const d = this.defenders[(this.defenderTurnCursor + i) % this.defenders.length];
          if (this.moveSingleDefender(d, true)) {
            anyMoved = true;
            break;
          }
        }
      }

      this.defenderTurnCursor = (this.defenderTurnCursor + count) % this.defenders.length;
      if (anyMoved) {
        this.audio.defenderStep();
        this.emit();
      }
    }

    moveSingleDefender(d, forcePatrol = false) {
      // Half-court defense stays in rows 0..3 so the backcourt inbound line (row 4)
      // stays open for dribbling and setting up plays — never trapping you in a back corner.
      const maxRow = d.role === 'rim' ? 2 : ROWS - 2; // 0..2 for rim, 0..3 for perimeter/chasers

      // Determine role-specific target coordinate
      let targetCol = this.player.col;
      let targetRow = Math.min(maxRow, this.player.row);

      if (d.role === 'rim') {
        // Center anchors the rim/paint directly between shooter and basket
        targetRow = this.player.row <= 1 ? 0 : 1;
        targetCol = this.player.col <= 1 ? 1 : 2;
      } else if (d.role === 'wingL') {
        // Left wing protects left lane & steps out toward left-side shooter
        targetCol = Math.min(2, this.player.col);
        targetRow = Math.max(0, Math.min(maxRow, this.player.row - 1));
      } else if (d.role === 'wingR') {
        // Right wing protects right lane & steps out toward right-side shooter
        targetCol = Math.max(1, this.player.col);
        targetRow = Math.max(0, Math.min(maxRow, this.player.row - 1));
      } else if (d.id === 3) {
        // Primary on-ball defender stays directly between ball carrier and basket
        targetCol = this.player.col;
        targetRow = Math.max(0, Math.min(maxRow, this.player.row - 1));
      } else {
        // Help defender shades the driving lane one column toward center
        targetCol = this.player.col <= 1 ? Math.min(2, this.player.col + 1) : Math.max(1, this.player.col - 1);
        targetRow = Math.max(1, Math.min(maxRow, this.player.row - 1));
      }

      const candidates = [
        { dc: 0, dr: -1 },
        { dc: 0, dr: 1 },
        { dc: -1, dr: 0 },
        { dc: 1, dr: 0 },
      ];

      const valid = [];
      for (const m of candidates) {
        const nc = d.col + m.dc;
        const nr = d.row + m.dr;
        if (nc < 0 || nc >= COLS || nr < 0 || nr > maxRow) continue;
        // Never overlap player or another defender
        if (nc === this.player.col && nr === this.player.row) continue;
        if (this.isOccupiedByDefender(nc, nr, d.id)) continue;
        // Anti-box-in invariant: never seal the offensive player's last remaining exit
        if (this.countPlayerOpenMoves(d.id, nc, nr) === 0) continue;

        const dist = Math.abs(nc - targetCol) + Math.abs(nr - targetRow);
        // Bonus for standing directly between player and hoop (shot-blocking lane!)
        const inShotLane = nr < this.player.row && Math.abs(nc - this.player.col) <= 1 ? -0.35 : 0;
        valid.push({ nc, nr, score: dist + inShotLane });
      }

      if (valid.length === 0) return false;

      // Current distance to target — stay put if already locking the exact ideal spot
      const currentDist = Math.abs(d.col - targetCol) + Math.abs(d.row - targetRow);
      valid.sort((a, b) => a.score - b.score);

      // Slight Mattel-style jitter or forced patrol keeps lanes breathing naturally
      if (forcePatrol || Math.random() < this.config.jitterChance) {
        const pick = valid[Math.floor(Math.random() * Math.min(2, valid.length))];
        d.col = pick.nc;
        d.row = pick.nr;
        return true;
      }

      if (currentDist === 0 && d.role === 'rim') {
        return false; // Hold the paint!
      }

      const best = valid[0];
      if (best.score <= currentDist + 0.1) {
        d.col = best.nc;
        d.row = best.nr;
        return true;
      }
      return false;
    }

    /**
     * Compute discrete LED flight path from shooter's cell up to the basket.
     */
    computeShotPath(fromCol, fromRow) {
      const path = [];
      let c = fromCol;
      let r = fromRow;
      const goalCol = fromCol <= 1 ? 1 : 2;

      while (r > 0 || c !== goalCol) {
        if (r > 0) r -= 1;
        if (c < goalCol) c += 1;
        else if (c > goalCol) c -= 1;
        path.push({ col: c, row: r });
      }
      path.push('BASKET');
      return path;
    }

    countAdjacentDefenders(col, row) {
      let count = 0;
      for (const d of this.defenders) {
        const manhattan = Math.abs(d.col - col) + Math.abs(d.row - row);
        if (manhattan === 1) count += 1;
      }
      return count;
    }

    getCurrentShotOdds() {
      const base = SHOT_ODDS[this.player.row][this.player.col];
      const adj = this.countAdjacentDefenders(this.player.col, this.player.row);
      const path = this.computeShotPath(this.player.col, this.player.row);
      let blockFactor = 1;
      if (path[0] && path[0] !== 'BASKET' && this.isOccupiedByDefender(path[0].col, path[0].row)) {
        blockFactor *= 1 - this.config.blockFrontChance;
      } else if (path[1] && path[1] !== 'BASKET' && this.isOccupiedByDefender(path[1].col, path[1].row)) {
        blockFactor *= 1 - this.config.blockLaneChance;
      }
      const makeIfUnblocked = Math.max(0.08, base - adj * this.config.contestPenalty);
      return makeIfUnblocked * blockFactor;
    }

    /**
     * Trigger a jump shot / layup toward the hoop!
     */
    shoot() {
      if (!this.power) return;
      if (this.phase === 'QUARTER_END') {
        this.advanceQuarter();
        return;
      }
      if (this.phase === 'GAME_OVER') {
        this.resetMatch(true);
        return;
      }
      if (this.paused) {
        this.toggleScoreDisplay();
        return;
      }
      if (this.phase === 'CPU_TURN') return;
      if (this.phase !== 'READY' && this.phase !== 'PLAYING') return;

      this.executeShot();
    }

    executeShot() {
      const shooterTeam = this.possession;
      this.stats[shooterTeam].fga += 1;

      if (this.defenderInterval) {
        clearInterval(this.defenderInterval);
        this.defenderInterval = null;
      }
      if (this.cpuInterval) {
        clearInterval(this.cpuInterval);
        this.cpuInterval = null;
      }

      this.phase = 'SHOOTING';
      this.statusText = `${shooterTeam.toUpperCase()} SHOOTS!`;
      this.lastEvent = 'SHOT';

      const path = this.computeShotPath(this.player.col, this.player.row);
      const adj = this.countAdjacentDefenders(this.player.col, this.player.row);
      const baseOdds = SHOT_ODDS[this.player.row][this.player.col];
      const makeProb = Math.max(0.08, baseOdds - adj * this.config.contestPenalty);

      // Determine if shot gets blocked along the trajectory
      let blockedAtIndex = -1;
      for (let i = 0; i < path.length - 1; i++) {
        const step = path[i];
        if (this.isOccupiedByDefender(step.col, step.row)) {
          const chance = i === 0 ? this.config.blockFrontChance : this.config.blockLaneChance;
          if (Math.random() < chance) {
            blockedAtIndex = i;
            break;
          }
        }
      }

      const isMade = blockedAtIndex === -1 && Math.random() < makeProb;
      const stepDelay = 125;

      // Animate ball LED step-by-step toward the basket
      const totalSteps = blockedAtIndex >= 0 ? blockedAtIndex + 1 : path.length;

      for (let i = 0; i < totalSteps; i++) {
        this.schedule(() => {
          if (!this.power) return;
          this.ballPos = path[i];
          this.audio.shotStep(i);
          this.emit();
        }, i * stepDelay);
      }

      // Resolve shot outcome right after flight finishes
      this.schedule(() => {
        if (!this.power) return;
        if (blockedAtIndex >= 0) {
          this.resolveBlockedShot(path[blockedAtIndex], shooterTeam);
        } else if (isMade) {
          this.resolveMadeBasket(shooterTeam);
        } else {
          this.resolveMissedShot(shooterTeam);
        }
      }, totalSteps * stepDelay + 60);
    }

    resolveBlockedShot(cell, shooterTeam) {
      this.clockRunning = false;
      this.phase = 'BLOCKED_ANIM';
      this.blockedCell = { col: cell.col, row: cell.row };
      this.ballPos = null;
      const defendingTeam = shooterTeam === 'home' ? 'visitor' : 'home';
      this.stats[defendingTeam].blocked += 1;
      this.statusText = 'SHOT BLOCKED! DEFENSIVE REJECTION!';
      this.lastEvent = 'BLOCKED';
      this.audio.shotBlocked();
      this.emit();

      this.schedule(() => {
        if (!this.power) return;
        this.blockedCell = null;
        this.switchPossession();
      }, 1250);
    }

    resolveMadeBasket(shooterTeam) {
      this.clockRunning = false;
      this.phase = 'SCORE_ANIM';
      this.basketState = 'score';
      this.ballPos = 'BASKET';
      this.scores[shooterTeam] += 2;
      this.stats[shooterTeam].fgm += 1;

      const buzzerBeater = this.clockTenths === 0;
      const label = shooterTeam.toUpperCase();
      this.statusText = buzzerBeater
        ? `BUZZER BEATER!! +2 ${label}! (${this.scores.visitor}–${this.scores.home})`
        : `SWISH! +2 ${label}! (VIS ${this.scores.visitor} • HOME ${this.scores.home})`;
      this.lastEvent = 'SCORE';
      this.audio.scoreFanfare();
      this.emit();

      this.schedule(() => {
        if (!this.power) return;
        this.basketState = 'off';
        this.ballPos = null;
        if (this.clockTenths <= 0) {
          this.handleQuarterEnd();
        } else {
          this.switchPossession();
        }
      }, 1500);
    }

    resolveMissedShot(shooterTeam) {
      this.phase = 'REBOUND_ANIM';
      this.basketState = 'miss';
      this.ballPos = null;
      this.audio.rimClank();

      // Bounce off rim into a cell in rows 0..2
      const bounceRow = Math.floor(Math.random() * 3);
      const bounceCol = Math.floor(Math.random() * COLS);
      this.reboundCell = { col: bounceCol, row: bounceRow };
      this.statusText = 'OFF THE RIM — REBOUND SCRAMBLE!';
      this.lastEvent = 'MISS';
      this.emit();

      this.schedule(() => {
        if (!this.power) return;
        this.basketState = 'off';

        if (this.clockTenths <= 0) {
          this.reboundCell = null;
          this.handleQuarterEnd();
          return;
        }

        // Who is closer to the rebound bounce?
        const playerDist =
          Math.abs(this.player.col - bounceCol) + Math.abs(this.player.row - bounceRow);
        let nearestDefDist = 99;
        for (const d of this.defenders) {
          const dist = Math.abs(d.col - bounceCol) + Math.abs(d.row - bounceRow);
          if (dist < nearestDefDist) nearestDefDist = dist;
        }

        const offensiveBoard =
          playerDist < nearestDefDist ||
          (playerDist === nearestDefDist && Math.random() < 0.45) ||
          (this.player.row <= 1 && Math.random() < 0.22);

        this.reboundCell = null;

        if (offensiveBoard) {
          // Offensive Rebound! Reset 24-second shot clock and continue play
          this.stats[shooterTeam].oreb += 1;
          this.shotClock = SHOT_CLOCK_START;
          // Move shooter toward rebound cell if open
          if (!this.isOccupiedByDefender(bounceCol, bounceRow)) {
            this.player.col = bounceCol;
            this.player.row = bounceRow;
          }
          this.audio.offensiveRebound();
          this.statusText = `OFFENSIVE REBOUND (${shooterTeam.toUpperCase()})! SHOT CLOCK RESET TO 24`;
          this.lastEvent = 'OREB';

          if (this.playerMode === 1 && shooterTeam === 'visitor') {
            this.phase = 'CPU_TURN';
            this.clockRunning = true;
            this.restartActiveLoops();
            this.startCpuDribbleLoop();
          } else {
            this.phase = 'PLAYING';
            this.clockRunning = true;
            this.restartActiveLoops();
          }
          this.emit();
        } else {
          // Defensive Rebound -> Turnover
          this.clockRunning = false;
          this.audio.turnover();
          this.statusText = 'DEFENSIVE REBOUND — CHANGE OF POSSESSION';
          this.lastEvent = 'DREB';
          this.emit();
          this.schedule(() => {
            if (!this.power) return;
            this.switchPossession();
          }, 850);
        }
      }, 650);
    }

    /**
     * Brisk, authentic animated CPU possession on the 4x5 LED grid (1P mode Visitor turns).
     */
    startCpuPossession() {
      this.clockRunning = true;
      this.restartActiveLoops();
      this.startCpuDribbleLoop();
    }

    startCpuDribbleLoop() {
      if (this.cpuInterval) clearInterval(this.cpuInterval);
      let stepsTaken = 0;
      const maxSteps = 4 + Math.floor(Math.random() * 5);

      this.cpuInterval = setInterval(() => {
        if (!this.power || this.paused || this.phase !== 'CPU_TURN') return;

        stepsTaken += 1;
        const odds = this.getCurrentShotOdds();

        // Shoot if in a good spot, clock is low, or after several dribbles
        if (
          this.shotClock <= 3 ||
          this.clockTenths <= 2 ||
          (this.player.row <= 1 && odds > 0.55) ||
          (stepsTaken >= maxSteps && odds > 0.32) ||
          stepsTaken >= maxSteps + 3
        ) {
          this.executeShot();
          return;
        }

        // Otherwise pick an open move advancing toward the basket or weaving laterally
        const moves = [
          { dc: 0, dr: -1 },
          { dc: -1, dr: 0 },
          { dc: 1, dr: 0 },
          { dc: 0, dr: 1 },
        ];
        const valid = moves
          .map((m) => ({ nc: this.player.col + m.dc, nr: this.player.row + m.dr }))
          .filter(
            (p) =>
              p.nc >= 0 &&
              p.nc < COLS &&
              p.nr >= 0 &&
              p.nr < ROWS &&
              !this.isOccupiedByDefender(p.nc, p.nr)
          );

        if (valid.length === 0) {
          // Boxed in — hoist a shot!
          this.executeShot();
          return;
        }

        // Prefer moving closer to basket (row 0, col 1 or 2) with slight lateral juke
        valid.sort((a, b) => {
          const scoreA = a.nr * 1.4 + Math.abs(a.nc - 1.5) * 0.6 + Math.random() * 1.1;
          const scoreB = b.nr * 1.4 + Math.abs(b.nc - 1.5) * 0.6 + Math.random() * 1.1;
          return scoreA - scoreB;
        });

        this.player.col = valid[0].nc;
        this.player.row = valid[0].nr;
        this.audio.dribble();
        this.emit();
      }, this.config.cpuMoveMs);
    }

    getSnapshot() {
      return {
        power: this.power,
        skill: this.skill,
        playerMode: this.playerMode,
        phase: this.phase,
        quarter: this.quarter,
        clockTenths: this.clockTenths,
        shotClock: this.shotClock,
        scores: { ...this.scores },
        possession: this.possession,
        showScoreOverlay: this.showScoreOverlay,
        paused: this.paused,
        player: { ...this.player },
        defenders: this.defenders.map((d) => ({ ...d })),
        ballPos: this.ballPos,
        basketState: this.basketState,
        blockedCell: this.blockedCell,
        reboundCell: this.reboundCell,
        statusText: this.statusText,
        lastEvent: this.lastEvent,
        shotOdds: this.power ? this.getCurrentShotOdds() : 0,
        shotOddsGrid: SHOT_ODDS,
        stats: {
          home: { ...this.stats.home },
          visitor: { ...this.stats.visitor },
        },
      };
    }

    emit() {
      this.onUpdate(this.getSnapshot());
    }
  }

  global.MattelEngine = {
    BasketballEngine,
    COLS,
    ROWS,
    SHOT_ODDS,
    SKILL_CONFIG,
  };
})(window);
