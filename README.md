# Hidden Queen Chess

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
4. **Royal Ambush (no information leaks)**:
   - Until it is revealed, a Hidden Queen only attacks like the pawn it appears to be when the game decides check and which King moves are legal. Otherwise the opponent could unmask it simply by noticing which King moves are forbidden.
   - So a King can unknowingly step onto, or stay on, a Hidden Queen's secret line. If the Hidden Queen then reveals itself by capturing that King, the game ends immediately: **Royal Ambush, the ambusher wins.**
   - A revealed Hidden Queen moving two squares straight ahead is a queen move: it creates no en passant target and does not reset the 50-move clock.
5. **Complete FIDE Chess Rules**:
   - Kingside and queenside castling with full rights tracking and rook-capture revocation.
   - En passant captures.
   - Interactive pawn promotion choice (Queen, Rook, Bishop, Knight; revealed/unrevealed Hidden Queens promote only to Queen).
   - Check, Checkmate, Stalemate, Threefold Repetition, 50-Move Rule, and Insufficient Material draw detection.

---

## ✨ Key Features

### 3D Warrior Arena & Responsive Web App (`web_app.py` + `web/`)
- **Full-Screen Immersive 3D**: The 3D scene fills the whole screen. Floating dark-glass panels show the player cards and clocks, a status banner, a collapsible settings panel, the battle log and a bottom control dock. The 2D Tactical Map is optional. On phones the panels become bottom sheets; on landscape phones the dock becomes a side rail.
- **Castle Throne Hall** ([web/environment.js](web/environment.js)):
  - The board sits on a stepped stone dais in a vaulted hall: flagstones, pointed-arch arcades, columns and timber beams.
  - Torches flicker, crimson banners sway, and moonlit leaded windows cast light shafts full of drifting dust.
  - A carpet runner leads to a gilded throne.
  - The marble and gold reflect the hall itself.
  - The hall dims during duels so the fight stands out.
- **Sculpted Marble Staunton Pieces** ([web/pieces.js](web/pieces.js)):
  - Tournament-profile pieces turned on a lathe in polished, clear-coated marble with gold accents: a crenellated rook, a mitred bishop, a coronet queen, a cross-crowned king and a carved horse-head knight.
  - Your Hidden Queen pawn shows a gold collar band and a floating halo.
  - Quiet moves lift, carry and set the piece down like a hand would. Knights vault.
  - Captures still become warrior duels.
- **Polished Marble Board**:
  - Every square is cut from a different part of the slab, set in a brass inlay grid.
  - A bevelled veined frame carries gold-leaf a–h / 1–8 lettering and corner rosettes.
  - Board styles: Marble, Lapis, Rosso, Verde.
- **Photo-Scanned PBR Materials & Castle HDRI** ([web/materials.js](web/materials.js), [web/realism.js](web/realism.js)): Real CC0 photo-scanned marble, brushed gold, flagstone, wall stone, banner fabric, and a 2K castle interior EXR lighting environment are installed in `web/textures/` (21 files, 21.7 MB) with procedural PBR fallbacks. See [REALISM_ASSETS.md](REALISM_ASSETS.md) for status, tuning, and optional upgrades.
- **Hall Atmosphere (Quality-Gated)** ([web/environment.js](web/environment.js)): Layered volumetric window moonlight shafts (`hall-godray` + `hall-godray-halo`), moonlit dust motes, and analytic contact ambient occlusion (`hall-ao`) along walls, dais tiers, board plinth, throne steps, and column bases (active on higher performance levels).
- **Polished Board Reflections & Contact Shadows** ([web/realism.js](web/realism.js)): A planar Fresnel-weighted `Reflector` mirrors pieces, statue warriors, debris and lights in the marble surface, paired with soft contact shadows under every piece and EXR/HDRI environment loading (`RGBELoader` / `EXRLoader`).
- **3D Armored Statue Warriors & Capture Duels** ([web/warriors.js](web/warriors.js), [web/warriorduel.js](web/warriorduel.js), [web/marbleduel.js](web/marbleduel.js), [web/combat.js](web/combat.js)):
  - During captures and checkmates, marble pieces come alive as articulated statue warriors (footman pawn, mounted knight, war priest bishop, tower guard rook, sword maiden queen, and crowned king) solved with two-bone IK so hands stay on weapons/shields and feet stay planted.
  - Attacks trade parries with sparks and steel rings before a slow-motion finishing blow with a synchronized camera push-in sends cracks racing across the stone, shatters the victim into physics-driven 3D marble fragments, and drops loose weapons and shields that bounce and clatter across the board.
  - Depth of field, directional motion blur on fast weapon swings, volumetric light shafts, film grain, filmic colour grade, lens vignette, impact chromatic aberration, and bloom post-processing run during duels.
  - Real recorded CC0 sound effects (81 Kenney Impact & RPG Audio `.ogg` files in `web/audio/`) routed through the stone-hall reverb, with distinct per-piece synthesized Web Audio foley fallbacks for moves, castling, clashes, impacts, cracks, shatters, rubble, and Hidden Queen reveals.
  - Rigged & animated KayKit CC0 medieval warrior `.glb` models (76 animation clips each, in `web/models/`) with per-piece weapon/shield loadouts, marble/gold/steel statue shading, `SkeletonUtils` cloning, and `AnimationMixer` playback (built-in procedural two-bone IK statue warriors remain as fallback).
  - **Checkmate Royal Final Duel**: Checkmate chains straight from any blocker into a final duel against the enemy King.
  - Background shader/reflection pre-warming eliminates first-capture hitches.
- **Event-Distinct Camera Director**: Distinct camera motions for quiet pawn strides, knight leaps, diagonal bishop orbits, heavy rook dollies, royal queen cranes, castling panoramas, profile-shot capture duels, and check whip-pans onto the threatened King.
- **Drag-and-Play + Click-and-Play**: Drag pieces smoothly across both the **3D Arena** and the **2D Tactical Map** (mouse and touch) or click squares normally.
- **Move History Arrow Navigation**: Step backward and forward through every ply via `◀` / `▶` buttons, **Live** jump button, clickable SAN log entries, or keyboard shortcuts (`ArrowLeft`, `ArrowRight`, `Home`, `End`).
- **Match Controls & Themes**:
  - **Board Themes**: Marble, Lapis, Rosso, Verde.
  - **Piece Themes**: Royal (white/black marble, gold), Empire (ivory/amethyst), Jade (jade/cinnabar), Frost (ice/black, silver). The duel warriors use matching armour colours.
  - **Match Tools**: Resign Battle, Offer Draw (evaluated via engine score in PvAI; accept/decline prompt in 2-Player), Undo Move, Flip Board, View Toggle (`3D Battle` / `Top-Down`), Chess Clocks, and procedural Web Audio SFX.
- **Serverless-Safe Sessions**: An encrypted and HMAC-authenticated `session_token`, synced automatically via `X-Session-Token`, restores games after Vercel cold starts. The token never exposes either side's Hidden Queen, and in AI mode the AI side's legal moves are never sent to the browser.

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

> **`SESSION_SECRET`**: Set this to a long random value in production (Vercel → Project → Settings → Environment Variables). Without it, the server generates a random key at startup and logs a warning. Games still work, but sessions can't be recovered across serverless cold starts or instances.

### 2. Run Desktop Pygame Edition

```bash
python main.py
```

### 3. Run Full Test Suite & Syntax Checks

```bash
pytest -v
```

Includes **37 tests**:
- [test_chess.py](test_chess.py): 24 engine, variant, Royal Ambush and AI tests.
- [test_web_api.py](test_web_api.py): 13 FastAPI tests covering assets and icons, the timeline, check and checkmate events, resign and draw, cold-start recovery, token secrecy and tampering, and AI-mode move privacy.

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
├── test_chess.py                # Chess engine, Hidden Queen & AI unit tests (24 tests)
├── test_web_api.py              # Web API, assets, timeline, cold-start & token secrecy tests (13 tests)
├── REALISM_ASSETS.md            # Realism status, installed PBR/EXR guide & optional model/SFX sources
├── tools/
│   └── install_realism_assets.py # Installs downloaded CC0 textures/HDRI into web/textures/
├── web/                         # Responsive 3D Warrior Web UI
│   ├── index.html               # Layout, HQ prompt overlay, draw/promo/gameover modals & meta
│   ├── styles.css               # Responsive desktop/tablet/mobile styles & themes
│   ├── app.js                   # App controller, drag/click play, per-piece audio & optional SFX/IR loader
│   ├── scene3d.js               # Three.js scene: marble board, cameras, prewarm & duel staging
│   ├── combat.js                # Duel VFX, sparks/dust/slash FX, DoF, motion blur & cinematic shader
│   ├── marbleduel.js            # Marble fracture overlay, shatter physics, slow-mo push-in & base director
│   ├── warriors.js              # Articulated marble statue warriors, two-bone IK & optional glTF loader
│   ├── warriorduel.js           # Statue-warrior combat choreography, swing blur & loose weapon physics
│   ├── realism.js               # Planar board Reflector, contact shadows & HDRI/EXR loader
│   ├── pieces.js                # Sculpted Staunton marble & gold chess pieces
│   ├── environment.js           # Castle throne hall: architecture, torches, banners, god rays & AO
│   ├── materials.js             # Procedural PBR marble/gold/stone/velvet + photo-texture drop-in
│   ├── textures/                # Installed CC0 PBR textures, env/castle.exr & manifest.json (21.7 MB)
│   ├── models/                  # Installed KayKit CC0 rigged warrior .glb models + manifest.json (17.2 MB)
│   ├── audio/                   # Installed Kenney CC0 recorded .ogg SFX + manifest.json (0.74 MB)
│   ├── brand-logo.svg           # Vector crest logo
│   ├── favicon.svg              # Vector browser icon
│   ├── favicon.ico              # Multi-platform favicon
│   ├── apple-touch-icon.png     # 180x180 touch/share icon
│   └── vendor/                  # Vendored Three.js r170, OrbitControls, Reflector, GLTFLoader, EXR/RGBE & post-FX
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
