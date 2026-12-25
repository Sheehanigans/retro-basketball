/**
 * Mattel Electronics Basketball (1978) — Piezo Buzzer Synthesizer
 * Emulates the National Semiconductor MM5799 square-wave ceramic piezo speaker.
 */
(function (global) {
  'use strict';

  class PiezoAudio {
    constructor() {
      this.ctx = null;
      this.muted = false;
      this.masterGain = null;
    }

    ensureContext() {
      if (this.muted) return null;
      if (!this.ctx) {
        const AudioCtx = global.AudioContext || global.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0.16;
        this.masterGain.connect(this.ctx.destination);
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    setMuted(muted) {
      this.muted = Boolean(muted);
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(
          this.muted ? 0 : 0.16,
          this.ctx.currentTime,
          0.01
        );
      }
    }

    /**
     * Play a single raw square-wave pulse filtered to sound like a 1978 piezo disc.
     */
    tone(freq, durationSec, startOffset = 0, volume = 1.0, type = 'square') {
      const ctx = this.ensureContext();
      if (!ctx || this.muted) return;

      const now = ctx.currentTime + startOffset;
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);

      // Ceramic piezo resonance band (nasally 1.2kHz–3.5kHz character)
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(Math.min(3400, Math.max(700, freq * 1.4)), now);
      filter.Q.setValueAtTime(1.6, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(volume, now + 0.004);
      gain.gain.setValueAtTime(volume, now + Math.max(0.005, durationSec - 0.008));
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);

      osc.start(now);
      osc.stop(now + durationSec + 0.01);
    }

    // Crisp mechanical slide-switch click
    switchClick() {
      this.tone(1850, 0.018, 0, 0.45, 'square');
      this.tone(920, 0.015, 0.016, 0.3, 'triangle');
    }

    // Short piezo chirp on dribble/move
    dribble() {
      this.tone(1280, 0.028, 0, 0.42, 'square');
    }

    // Defender body-check / blocked path thud
    bump() {
      this.tone(240, 0.065, 0, 0.6, 'sawtooth');
    }

    // Subtle tick when AI defenders step
    defenderStep() {
      this.tone(620, 0.012, 0, 0.14, 'square');
    }

    // Rising step tone as shot LED arcs toward the hoop
    shotStep(stepIndex) {
      const freq = 900 + stepIndex * 210;
      this.tone(freq, 0.045, 0, 0.55, 'square');
    }

    // Classic 1978 Mattel celebratory basket fanfare!
    scoreFanfare() {
      const notes = [
        { f: 1046, d: 0.08, t: 0.0 },
        { f: 1318, d: 0.08, t: 0.09 },
        { f: 1568, d: 0.08, t: 0.18 },
        { f: 2093, d: 0.22, t: 0.27 },
        { f: 1568, d: 0.09, t: 0.52 },
        { f: 2093, d: 0.30, t: 0.63 },
      ];
      for (const n of notes) {
        this.tone(n.f, n.d, n.t, 0.78, 'square');
      }
    }

    // Shot missed — rim clank
    rimClank() {
      this.tone(580, 0.055, 0, 0.65, 'square');
      this.tone(360, 0.09, 0.065, 0.6, 'sawtooth');
    }

    // Shot rejected by a defender
    shotBlocked() {
      this.tone(310, 0.07, 0, 0.8, 'sawtooth');
      this.tone(210, 0.11, 0.08, 0.85, 'sawtooth');
      this.tone(165, 0.14, 0.20, 0.8, 'sawtooth');
    }

    // Offensive rebound grab
    offensiveRebound() {
      this.tone(980, 0.05, 0, 0.55, 'square');
      this.tone(1320, 0.07, 0.06, 0.65, 'square');
    }

    // Turnover / defensive rebound
    turnover() {
      this.tone(440, 0.09, 0, 0.65, 'square');
      this.tone(330, 0.15, 0.10, 0.7, 'square');
    }

    // Shot clock low warning pip (5..1 seconds)
    shotClockPip() {
      this.tone(1760, 0.035, 0, 0.45, 'square');
    }

    // Authentic raspy low-frequency 1978 buzzer (shot clock / end of quarter)
    buzzer(durationSec = 0.55) {
      const ctx = this.ensureContext();
      if (!ctx || this.muted) return;
      const now = ctx.currentTime;

      // Dual slightly detuned low square waves create that unmistakable Mattel buzz
      [155, 163].forEach((freq) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(0.45, now);
        gain.gain.setValueAtTime(0.45, now + durationSec - 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
        osc.connect(gain);
        gain.connect(this.masterGain);
        osc.start(now);
        osc.stop(now + durationSec + 0.02);
      });
    }

    // Score button press chirp
    scoreBeep() {
      this.tone(1480, 0.05, 0, 0.5, 'square');
    }

    // Power on startup trill
    powerOn() {
      this.tone(880, 0.05, 0, 0.5, 'square');
      this.tone(1174, 0.05, 0.06, 0.55, 'square');
      this.tone(1760, 0.09, 0.12, 0.6, 'square');
    }

    // Tip-off / new quarter whistle-chirp
    whistle() {
      this.tone(2450, 0.12, 0, 0.48, 'square');
      this.tone(2620, 0.16, 0.12, 0.52, 'square');
    }
  }

  global.MattelAudio = PiezoAudio;
})(window);
