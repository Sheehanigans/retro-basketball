# Mattel Electronics Basketball (1978) — Retro LED Handheld Replica

A playable web replica of the classic **1978 Mattel Electronics Basketball** handheld LED game (Model 2437), featuring a retro molded ivory & burnt-orange faceplate, smoked-acrylic 21-LED half-court display, synthesized 1978 piezo audio, 5-defender zone/pursuit AI, 4 difficulty levels, and a mobile-optimized thumb deck.

## Features
- **Authentic 21-LED Half-Court:** 4 × 5 court LED matrix + 1 centered Basket LED behind a smoked-acrylic lens with silkscreened court lines and custom SVG 7-segment scoreboard digits.
- **5-Defender Zone & Pursuit AI:** Rim protector, wing guards, and lane/help defenders shifting rhythmically on discrete ticks while guaranteeing you are never permanently boxed into a corner.
- **4 Difficulty Levels:** Physical 4-stop slider (`ROOKIE`, `PRO`, `ALL-STAR`, `LEGEND`).
- **1P & 2P Modes:** Play solo against animated CPU possessions (`1P`) or pass-and-play (`2P`), across 4 compressed quarters (+ Overtime) with a 24-second shot clock.
- **1978 Piezo Synthesizer:** Pure Web Audio API square-wave piezo buzzer—dribble chirps, blocked thuds, shot-arc tones, victory fanfare, rim clanks, and end-of-quarter buzzers.
- **Toggleable Court Side Playbook & Mobile Controls:** Full-width inverted-T directional buttons, giant `SHOOT` spacebar, separate utility bar (`SCORE`, `NEW`, `PLAYBOOK`), and zero-latency touch input.

## Controls
- **Move & Dribble:** Arrow keys (`↑ ↓ ← →`), `WASD`, or on-screen directional buttons
- **Shoot:** `Spacebar` or giant `SHOOT` bar
- **Utility:** `P` (Score / Pause), `R` (New Game), `M` (Mute), `B` (Toggle Playbook)

## Run Locally
Zero build step or dependencies required—open `index.html` directly in a browser, or run any static file server:

```bash
python3 -m http.server 8765
```
