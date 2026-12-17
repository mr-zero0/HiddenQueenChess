# Hidden Queen Chess — 3D Warrior Battle & Python Edition

**Live Web App:** [hidden-queen-chess.vercel.app](https://hidden-queen-chess.vercel.app)

An innovative tactical twist on chess built with **Python**, **FastAPI**, **Three.js (WebGL)**, **Pygame**, and **Stockfish 19** (with automatic pure-Python Minimax fallback).

In **Hidden Queen Chess**, each player secretly designates one of their 8 pawns to be an undercover **Hidden Queen**. To your opponent it looks like an ordinary pawn—until you spring the trap!

---

## 🎯 Game Concept & Rules

1. **On-Board Secret Designation (`SELECT_WHITE_HQ` / `SELECT_BLACK_HQ`)**:
   - At match start, an unobtrusive prompt (`#hqPromptCard`) guides you while all 8 candidate pawns glow with golden 3D aura beacons and 2D highlights.
   - Tap/click any highlighted pawn directly on the 3D Arena or 2D Tactical Map—or click **Auto-Pick HQ**—to crown your secret Queen.
   - During play, your unrevealed Hidden Queen wears a spinning golden crown halo in 3D and a glowing gold badge on the 2D map.
2. **Stealth Movement**:
   - Standard pawn pushes, captures, and en passant moves keep your Hidden Queen disguised as a pawn.
3. **The Ambush Reveal**:
   - Executing any non-pawn Queen move (sliding horizontally, vertically, diagonally, or backwards) shatters the disguise, morphing the pawn into a Warrior Queen mid-action.
4. **Complete FIDE Chess Rules**:
   - Kingside and queenside castling with full rights tracking and rook-capture revocation.
   - En passant captures.
   - Interactive pawn promotion choice (Queen, Rook, Bishop, Knight; revealed/unrevealed Hidden Queens promote only to Queen).
   - Check, Checkmate, Stalemate, Threefold Repetition, 50-Move Rule, and Insufficient Material draw detection.

---

## ✨ Key Features

### 3D Warrior Arena & Responsive Web App (`web_app.py` + `web/`)
- **3D Armored Warrior Standees**: Photographic medieval warrior art combined with volumetric 3D cuirasses, articulated shoulder-pivoted weapon & shield arms, detailed weaponry (swords/greatswords, halberds, pennant lances, runed staves, kite shields), and animated flowing cloth capes.
- **Hyper-Realistic Avatar Combat & Isolated Duel Focus**:
  - During captures and en passant duels, non-combatant pieces fade cleanly out while a theatrical duel spotlight (`duelSpot`) isolates only the two fighters on the shadowed arena.
  - Multi-beat melee choreography with 3/4 chest-to-chest facing stances, crossed blade locks, shield deflections, stone dust clouds, slow-motion time-dilation, disarmed spinning weapons/shields, and ash collapse.
  - **Checkmate Royal Final Duel**: Checkmate triggers a final showdown directly against the doomed enemy King—knocking loose the golden Crown, sword, and shield in `0.20x` slow-motion.
- **Event-Distinct Camera Director**: Distinct camera motions for quiet pawn strides, knight leaps, diagonal bishop orbits, heavy rook dollies, royal queen cranes, castling panoramas, en passant flank tracking, orbiting capture duels, and check whip-pans onto the threatened King.
- **Drag-and-Play + Click-and-Play**: Drag pieces smoothly across both the **3D Arena** and the **2D Tactical Map** (mouse and touch) or click squares normally.
- **Move History Arrow Navigation**: Step backward and forward through every ply via `◀` / `▶` buttons, **Live** jump button, clickable SAN log entries, or keyboard shortcuts (`ArrowLeft`, `ArrowRight`, `Home`, `End`).
- **Match Controls & Themes**:
  - **Arena Themes**: Stone, Ocean, Wood, Forest.
  - **Piece Armor Themes**: Royal, Empire, Jade, Frost.
  - **Match Tools**: Resign Battle, Offer Draw (evaluated via engine score in PvAI; accept/decline prompt in 2-Player), Undo Move, Flip Board, View Toggle (`3D Battle` / `Top-Down`), Chess Clocks, and procedural Web Audio SFX.
- **Serverless-Safe Sessions**: Compressed, HMAC-signed `session_token` synced automatically via `X-Session-Token` for seamless cold-start recovery on Vercel Functions.

### Classic Desktop Pygame App & Chess Engine (`main.py`, `chess_engine/`, `chess_gui/`)
- **Stockfish 19 Integration (3 Difficulty Levels)**: Easy (Skill 1), Medium (Skill 8), Hard (Skill 20), with automatic Python Minimax + Hidden Queen stealth/reveal heuristics fallback when running without a local Stockfish binary (such as Linux serverless containers).
- **Desktop GUI**: Standalone Pygame battleground client launched via `python main.py`.

---

## 🚀 Getting Started

### Prerequisites
- Python 3.10+ (tested cleanly on Python 3.14)
- Optional: Stockfish binary placed at `stockfish/stockfish.exe` (Windows) or `stockfish/stockfish` (Linux/macOS) for local Stockfish play

### 1. Play Online or Run Web App Locally

```bash
git clone https://github.com/mr-zero0/HiddenQueenChess.git
cd HiddenQueenChess
pip install -r requirements-dev.txt

# Launch FastAPI + 3D Web Arena locally
python -m uvicorn web_app:app --host 127.0.0.1 --port 8000
```

Open `http://127.0.0.1:8000` in any desktop, tablet, or mobile browser.

### 2. Run Desktop Pygame Edition

```bash
python main.py
```

### 3. Run Full Test Suite & Syntax Checks

```bash
pytest -v
```

Includes **25 tests** across [test_chess.py](test_chess.py) (17 engine, variant, and AI tests) and [test_web_api.py](test_web_api.py) (8 FastAPI, asset/icon, timeline, check/checkmate event, resign/draw, and serverless cold-start session recovery tests).

### 4. Deploy to Vercel

```bash
vercel deploy --prod
```

Vercel detects the FastAPI entrypoint in [index.py](index.py), promotes `/static` and `/assets` assets cleanly, and uses the lean production requirements in [requirements.txt](requirements.txt).

---

## 📁 Project Architecture

```text
HiddenQueenChess/
├── index.py                     # Vercel serverless FastAPI entrypoint
├── web_app.py                   # FastAPI backend, stateless session tokens & timeline API
├── main.py                      # Local Pygame desktop launcher
├── requirements.txt             # Production web dependencies (FastAPI, Uvicorn, Pydantic, Stockfish)
├── requirements-dev.txt         # Local dev/desktop dependencies (+ pygame-ce, pytest)
├── .vercelignore                # Excludes desktop/dev files from Vercel bundle
├── test_chess.py                # Chess engine, Hidden Queen & AI unit tests (17 tests)
├── test_web_api.py              # Web API, assets, timeline & cold-start tests (8 tests)
├── web/                         # Responsive 3D Warrior Web UI
│   ├── index.html               # Layout, HQ prompt overlay, draw/promo/gameover modals & meta
│   ├── styles.css               # Responsive desktop/tablet/mobile styles & themes
│   ├── app.js                   # App controller, drag & click play, arrow history & audio
│   ├── scene3d.js               # Three.js 3D arena, combat choreography, cameras & piece themes
│   ├── brand-logo.svg           # Vector crest logo
│   ├── favicon.svg              # Vector browser icon
│   ├── favicon.ico              # Multi-platform favicon
│   ├── apple-touch-icon.png     # 180x180 touch/share icon
│   └── vendor/                  # Vendored Three.js ES module & OrbitControls
├── assets/
│   └── images/                  # 2D piece icons & warrior standee art
├── chess_engine/                # Pure Python chess engine & AI
│   ├── __init__.py
│   ├── piece.py                 # Piece model and Hidden Queen disguise state
│   ├── board.py                 # Move generator, SAN, FEN/legality, check/checkmate
│   └── ai.py                    # Stockfish 19 wrapper, Minimax fallback & HQ tactics
└── chess_gui/                   # Desktop Pygame interface
    ├── __init__.py
    ├── assets.py                # Sprite loader, arena themes & procedural audio
    ├── ui_elements.py           # Buttons, clocks, banners & move log
    └── game_app.py              # Pygame main loop
```
