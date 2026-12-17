/**
 * Hidden Queen Chess — 3D Responsive Web Controller
 * Connects FastAPI /api/game/* backend to the Three.js Arena3D battlefield,
 * handles piece selection tooltips, camera presets, clocks, and combat audio.
 */
import { Arena3D } from '/static/scene3d.js';

class CombatAudio {
  constructor() {
    this.enabled = true;
    this.ctx = null;
  }

  ensureCtx() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  playTone(freqs, duration = 0.12, gainPeak = 0.18, noiseMix = 0.0) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    freqs.forEach(([freq, amp]) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.72), now + duration);
      gain.gain.setValueAtTime(amp * gainPeak, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration);
    });

    if (noiseMix > 0) {
      const bufferSize = Math.floor(ctx.sampleRate * duration);
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp((-6 * i) / bufferSize);
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(noiseMix * gainPeak, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      noise.connect(nGain);
      nGain.connect(ctx.destination);
      noise.start(now);
    }
  }

  playMove() {
    this.playTone([[150, 0.7], [95, 0.5]], 0.1, 0.16, 0.35);
  }

  playParry() {
    this.playTone([[1760, 0.45], [2420, 0.35]], 0.13, 0.16, 0.45);
  }

  playClash() {
    this.playTone([[1320, 0.45], [1920, 0.35], [2680, 0.25], [140, 0.65]], 0.24, 0.24, 0.78);
  }

  playCheck() {
    this.playTone([[880, 0.5], [660, 0.4], [220, 0.6]], 0.26, 0.18, 0.1);
  }

  playReveal() {
    this.playTone([[523, 0.45], [659, 0.45], [784, 0.55], [1046, 0.65]], 0.42, 0.2, 0.12);
  }
}

const THEMES = [
  { id: 'battleground', className: 'theme-battleground', label: 'Arena: Stone' },
  { id: 'ocean', className: 'theme-ocean', label: 'Arena: Ocean' },
  { id: 'wood', className: 'theme-wood', label: 'Arena: Wood' },
  { id: 'forest', className: 'theme-forest', label: 'Arena: Forest' },
];

const PIECE_THEMES = [
  { id: 'royal', label: 'Pieces: Royal' },
  { id: 'empire', label: 'Pieces: Empire' },
  { id: 'jade', label: 'Pieces: Jade' },
  { id: 'frost', label: 'Pieces: Frost' },
];

const PIECE_NAMES = {
  pawn: 'Footman (Pawn)',
  rook: 'Citadel Warden (Rook)',
  knight: 'Cavalry Lancer (Knight)',
  bishop: 'Battle Templar (Bishop)',
  queen: 'Warrior Queen',
  king: 'Warlord King',
};

function sqToAlg(r, c) {
  return `${String.fromCharCode(97 + c)}${8 - r}`;
}

class HiddenQueen3DApp {
  constructor() {
    this.audio = new CombatAudio();
    this.sessionId = localStorage.getItem('hq_chess_session') || '';
    this.game = null;
    this.flipped = false;
    this.themeIdx = 0;
    this.pieceThemeIdx = 0;
    this.cameraPreset = 'battle';
    this.selectedSq = null;
    this.pendingPromoMoves = [];
    this.isBusy = false;

    this.whiteClock = 600;
    this.blackClock = 600;
    this.clockInterval = null;

    this.bindDOM();
    this.arena = new Arena3D(this.els.arena3d, this.els.calloutLayer, {
      onSquareClick: (r, c) => this.handleSquareTap(r, c),
      onSquareHover: (sq) => this.handleSquareHover(sq),
    });

    this.startNewGame();
  }

  bindDOM() {
    const $ = (id) => document.getElementById(id);
    this.els = {
      arena3d: $('arena3d'),
      calloutLayer: $('calloutLayer'),
      pieceTooltip: $('pieceTooltip'),
      statusBanner: $('statusBanner'),
      topHud: $('topHud'),
      bottomHud: $('bottomHud'),
      topHudMobile: $('topHudMobile'),
      bottomHudMobile: $('bottomHudMobile'),
      topPlayerName: $('topPlayerName'),
      bottomPlayerName: $('bottomPlayerName'),
      topPlayerNameMobile: $('topPlayerNameMobile'),
      bottomPlayerNameMobile: $('bottomPlayerNameMobile'),
      topClock: $('topClock'),
      bottomClock: $('bottomClock'),
      topClockMobile: $('topClockMobile'),
      bottomClockMobile: $('bottomClockMobile'),
      miniBoardDesktop: $('miniBoardDesktop'),
      miniBoardMobile: $('miniBoardMobile'),
      topThinking: $('topThinking'),
      engineBadgeDesktop: $('engineBadgeDesktop'),
      engineBadgeMobile: $('engineBadgeMobile'),
      moveLogList: $('moveLogList'),
      moveCountBadge: $('moveCountBadge'),
      promotionModal: $('promotionModal'),
      drawOfferModal: $('drawOfferModal'),
      drawOfferTitle: $('drawOfferTitle'),
      drawOfferSub: $('drawOfferSub'),
      gameOverModal: $('gameOverModal'),
      gameOverTitle: $('gameOverTitle'),
      commandPanel: $('commandPanel'),
      btnMode: $('btnMode'),
      btnDifficulty: $('btnDifficulty'),
      btnTheme: $('btnTheme'),
      btnPieceTheme: $('btnPieceTheme'),
      btnCameraDesktop: $('btnCameraDesktop'),
      btnCameraMobile: $('btnCameraMobile'),
      btnOfferDraw: $('btnOfferDraw'),
      btnResign: $('btnResign'),
      btnSoundDesktop: $('btnSoundDesktop'),
      btnSoundMobile: $('btnSoundMobile'),
      btnToggleDrawer: $('btnToggleDrawer'),
    };

    if (window.innerWidth <= 960) {
      this.els.commandPanel.classList.add('collapsed-mobile');
    }

    $('btnNewDesktop').onclick = () => this.startNewGame();
    $('btnNewMobile').onclick = () => this.startNewGame();
    $('btnPlayAgain').onclick = () => this.startNewGame();
    $('btnUndoDesktop').onclick = () => this.undoMove();
    $('btnUndoMobile').onclick = () => this.undoMove();
    $('btnAutoHqDesktop').onclick = () => this.autoPickHQ();
    $('btnAutoHqMobile').onclick = () => this.autoPickHQ();
    $('btnFlipDesktop').onclick = () => this.toggleFlip();
    $('btnFlipMobile').onclick = () => this.toggleFlip();

    this.els.btnMode.onclick = () => this.toggleMode();
    this.els.btnDifficulty.onclick = () => this.cycleDifficulty();
    this.els.btnTheme.onclick = () => this.cycleTheme();
    this.els.btnPieceTheme.onclick = () => this.cyclePieceTheme();
    this.els.btnCameraDesktop.onclick = () => this.toggleCamera();
    this.els.btnCameraMobile.onclick = () => this.toggleCamera();
    this.els.btnOfferDraw.onclick = () => this.offerDraw();
    this.els.btnResign.onclick = () => this.resignGame();
    $('btnAcceptDraw').onclick = () => this.respondDraw('accept');
    $('btnDeclineDraw').onclick = () => this.respondDraw('decline');
    this.els.btnSoundDesktop.onclick = () => this.toggleSound();
    this.els.btnSoundMobile.onclick = () => this.toggleSound();

    this.els.btnToggleDrawer.onclick = () => {
      const collapsed = this.els.commandPanel.classList.toggle('collapsed-mobile');
      this.els.btnToggleDrawer.innerHTML = collapsed ? 'More &#9662;' : 'Less &#9652;';
    };

    document.querySelectorAll('.promo-choice').forEach((btn) => {
      btn.onclick = () => {
        const choice = btn.dataset.promo;
        this.els.promotionModal.classList.add('hidden');
        const move = this.pendingPromoMoves.find((m) => m.promotion_choice === choice);
        this.pendingPromoMoves = [];
        if (move) this.submitMove(move.from_sq, move.to_sq, choice);
      };
    });
  }

  async api(path, body) {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.detail || `Request failed (${res.status})`);
    }
    return res.json();
  }

  startClockTicker() {
    if (this.clockInterval) clearInterval(this.clockInterval);
    this.clockInterval = setInterval(() => {
      if (!this.game || this.game.state !== 'PLAYING' || this.isBusy) return;
      if (this.game.turn === 'white') this.whiteClock = Math.max(0, this.whiteClock - 1);
      else this.blackClock = Math.max(0, this.blackClock - 1);
      this.renderClocks();
    }, 1000);
  }

  formatTime(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  async startNewGame() {
    if (this.isBusy) return;
    this.selectedSq = null;
    this.pendingPromoMoves = [];
    this.els.promotionModal.classList.add('hidden');
    this.els.drawOfferModal.classList.add('hidden');
    this.els.gameOverModal.classList.add('hidden');

    const data = await this.api('/api/game/new', {
      session_id: this.sessionId || null,
      mode: this.game ? this.game.game_mode : 'ai',
      difficulty: this.game ? this.game.difficulty : 'medium',
    });
    this.sessionId = data.session_id;
    localStorage.setItem('hq_chess_session', this.sessionId);
    this.whiteClock = 600;
    this.blackClock = 600;
    this.startClockTicker();
    this.arena.clearAnimations();
    this.applyState(data);
  }

  async selectHQ(r, c) {
    if (this.isBusy) return;
    this.audio.playReveal();
    const data = await this.api('/api/game/select-hq', {
      session_id: this.sessionId,
      square: [r, c],
    });
    this.applyState(data);
  }

  async autoPickHQ() {
    if (!this.game || !this.game.state.startsWith('SELECT_') || this.isBusy) return;
    this.audio.playReveal();
    const data = await this.api('/api/game/select-hq', {
      session_id: this.sessionId,
      auto: true,
    });
    this.applyState(data);
  }

  async submitMove(fromSq, toSq, promotionChoice = null) {
    if (this.isBusy) return;
    this.isBusy = true;
    this.selectedSq = null;
    try {
      const data = await this.api('/api/game/move', {
        session_id: this.sessionId,
        from_sq: fromSq,
        to_sq: toSq,
        promotion_choice: promotionChoice,
      });
      await this.presentMoveTransition(data);

      if (this.game.state === 'PLAYING' && this.game.game_mode === 'ai' && this.game.turn === 'black') {
        await this.triggerAIMove();
      }
    } finally {
      this.isBusy = false;
      this.renderClocks();
    }
  }

  async triggerAIMove() {
    this.els.topThinking.classList.remove('hidden');
    try {
      const data = await this.api('/api/game/ai-move', { session_id: this.sessionId });
      this.els.topThinking.classList.add('hidden');
      await this.presentMoveTransition(data);
    } catch (e) {
      this.els.topThinking.classList.add('hidden');
      console.error(e);
    }
  }

  presentMoveTransition(data) {
    return new Promise((resolve) => {
      const ev = data.last_move_event;
      if (!ev) {
        this.applyState(data);
        resolve();
        return;
      }

      this.audio.playMove();
      this.game = data;
      this.arena.syncHighlights(data, null);
      this.renderMiniBoards();
      this.renderHUD();
      this.renderMoveLog();

      this.arena.startMoveAnimation(
        ev,
        data.grid,
        (stage) => {
          if (stage === 'clash1' || stage === 'clash2') this.audio.playParry();
          else this.audio.playClash();
        },
        () => {
          if (ev.reveals_hidden_queen) this.audio.playReveal();
          if (ev.is_check) this.audio.playCheck();
          this.applyState(data);
          resolve();
        }
      );
    });
  }

  async undoMove() {
    if (!this.game || this.isBusy || (this.game.state !== 'PLAYING' && this.game.state !== 'GAME_OVER')) return;
    this.selectedSq = null;
    this.els.gameOverModal.classList.add('hidden');
    const data = await this.api('/api/game/undo', { session_id: this.sessionId });
    this.arena.clearAnimations();
    this.applyState(data);
  }

  async toggleMode() {
    if (!this.game || this.isBusy) return;
    const nextMode = this.game.game_mode === 'ai' ? 'pvp' : 'ai';
    this.selectedSq = null;
    const data = await this.api('/api/game/settings', {
      session_id: this.sessionId,
      mode: nextMode,
    });
    this.whiteClock = 600;
    this.blackClock = 600;
    this.arena.clearAnimations();
    this.applyState(data);
  }

  async cycleDifficulty() {
    if (!this.game || this.isBusy) return;
    const order = ['easy', 'medium', 'hard'];
    const next = order[(order.indexOf(this.game.difficulty) + 1) % order.length];
    const data = await this.api('/api/game/settings', {
      session_id: this.sessionId,
      difficulty: next,
    });
    this.applyState(data);
  }

  toggleFlip() {
    this.flipped = !this.flipped;
    this.arena.setFlipped(this.flipped);
    this.renderMiniBoards();
    this.renderHUD();
    this.renderClocks();
  }

  cycleTheme() {
    this.themeIdx = (this.themeIdx + 1) % THEMES.length;
    const theme = THEMES[this.themeIdx];
    document.body.className = theme.className;
    this.els.btnTheme.textContent = theme.label;
    this.arena.setTheme(theme.id);
  }

  cyclePieceTheme() {
    this.pieceThemeIdx = (this.pieceThemeIdx + 1) % PIECE_THEMES.length;
    const pt = PIECE_THEMES[this.pieceThemeIdx];
    this.els.btnPieceTheme.textContent = pt.label;
    this.arena.setPieceTheme(pt.id, this.game ? this.game.grid : null);
    this.renderMiniBoards();
  }

  async resignGame() {
    if (!this.game || this.isBusy || this.game.state === 'GAME_OVER') return;
    this.els.drawOfferModal.classList.add('hidden');
    const data = await this.api('/api/game/resign', { session_id: this.sessionId });
    this.applyState(data);
  }

  async offerDraw() {
    if (!this.game || this.isBusy || this.game.state !== 'PLAYING') return;
    const data = await this.api('/api/game/offer-draw', { session_id: this.sessionId });
    if (data.draw_pending) {
      const proposer = data.draw_offered_by === 'white' ? 'White' : 'Black';
      const responder = data.draw_offered_by === 'white' ? 'Black' : 'White';
      this.els.drawOfferTitle.textContent = `${proposer} Offers a Draw`;
      this.els.drawOfferSub.textContent = `${responder}, do you accept the draw?`;
      this.els.drawOfferModal.classList.remove('hidden');
      if (data.banner) {
        this.els.statusBanner.textContent = data.banner.text;
        this.els.statusBanner.className = `status-banner tone-${data.banner.tone || 'gold'}`;
      }
      return;
    }
    this.applyState(data);
  }

  async respondDraw(decision) {
    this.els.drawOfferModal.classList.add('hidden');
    if (!this.game || this.isBusy) return;
    const data = await this.api('/api/game/offer-draw', {
      session_id: this.sessionId,
      decision,
    });
    this.applyState(data);
  }

  toggleCamera() {
    this.cameraPreset = this.cameraPreset === 'battle' ? 'top' : 'battle';
    this.arena.applyCameraPreset(this.cameraPreset, false);
    this.els.btnCameraDesktop.textContent = this.cameraPreset === 'battle' ? 'Cam: 3D Battle' : 'Cam: Top-Down';
    this.els.btnCameraMobile.textContent = this.cameraPreset === 'battle' ? 'Cam: 3D' : 'Cam: Top';
  }

  toggleSound() {
    this.audio.enabled = !this.audio.enabled;
    const icon = this.audio.enabled ? '&#128266;' : '&#128263;';
    this.els.btnSoundDesktop.innerHTML = icon;
    this.els.btnSoundMobile.innerHTML = icon;
  }

  applyState(data) {
    this.game = data;
    this.arena.syncBoardPieces(data.grid);
    this.arena.syncHighlights(data, this.selectedSq);
    this.renderMiniBoards();
    this.renderHUD();
    this.renderClocks();
    this.renderMoveLog();

    if (data.banner) {
      this.els.statusBanner.textContent = data.banner.text;
      this.els.statusBanner.className = `status-banner tone-${data.banner.tone || 'gold'}`;
    }

    if (data.state === 'GAME_OVER') {
      this.els.gameOverTitle.textContent = data.game_over_reason || 'Game Over';
      this.els.gameOverModal.classList.remove('hidden');
    } else {
      this.els.gameOverModal.classList.add('hidden');
    }
  }

  handleSquareHover(sq) {
    if (!this.game || !sq) {
      this.els.pieceTooltip.classList.add('hidden');
      return;
    }
    const p = this.game.grid[sq.row][sq.col];
    if (!p) {
      this.els.pieceTooltip.classList.add('hidden');
      return;
    }
    const colorLabel = p.color === 'white' ? 'White' : 'Black';
    const typeLabel = PIECE_NAMES[p.display_type] || p.display_type;
    const hqTag = p.show_hq_badge ? ' ★ Hidden Queen' : p.is_revealed_hq ? ' (Revealed HQ)' : '';
    this.els.pieceTooltip.textContent = `${colorLabel} ${typeLabel}${hqTag} • ${sqToAlg(sq.row, sq.col)}`;
    this.els.pieceTooltip.classList.remove('hidden');
  }

  handleSquareTap(r, c) {
    if (!this.game || this.isBusy) return;

    if (this.game.state === 'SELECT_WHITE_HQ' || this.game.state === 'SELECT_BLACK_HQ') {
      const activeColor = this.game.state === 'SELECT_WHITE_HQ' ? 'white' : 'black';
      const expectedRow = activeColor === 'white' ? 6 : 1;
      const p = this.game.grid[r][c];
      if (p && p.color === activeColor && p.display_type === 'pawn' && r === expectedRow) {
        this.selectHQ(r, c);
      }
      return;
    }

    if (this.game.state !== 'PLAYING') return;

    if (this.selectedSq) {
      const [sr, sc] = this.selectedSq;
      const matches = this.game.legal_moves.filter(
        (m) => m.from_sq[0] === sr && m.from_sq[1] === sc && m.to_sq[0] === r && m.to_sq[1] === c
      );
      if (matches.length > 0) {
        if (matches.length > 1 && matches.some((m) => m.promotion_choice)) {
          this.openPromotionModal(matches);
        } else {
          this.submitMove([sr, sc], [r, c], matches[0].promotion_choice || null);
        }
        return;
      }
    }

    const clicked = this.game.grid[r][c];
    if (clicked && clicked.color === this.game.turn) {
      if (this.selectedSq && this.selectedSq[0] === r && this.selectedSq[1] === c) {
        this.selectedSq = null;
      } else {
        this.selectedSq = [r, c];
        this.handleSquareHover({ row: r, col: c });
      }
    } else {
      this.selectedSq = null;
    }
    this.arena.syncHighlights(this.game, this.selectedSq);
    this.renderMiniBoards();
  }

  renderMiniBoards() {
    if (!this.game) return;
    const targets = [this.els.miniBoardDesktop, this.els.miniBoardMobile].filter(Boolean);
    if (targets.length === 0) return;

    const g = this.game;
    const hqRank = g.state === 'SELECT_WHITE_HQ' ? 6 : g.state === 'SELECT_BLACK_HQ' ? 1 : -1;
    const lastSet = new Set((g.last_move_squares || []).map((sq) => `${sq[0]},${sq[1]}`));

    const targetMap = new Map();
    if (this.selectedSq && g.state === 'PLAYING') {
      const [sr, sc] = this.selectedSq;
      for (const m of g.legal_moves) {
        if (m.from_sq[0] === sr && m.from_sq[1] === sc) {
          const key = `${m.to_sq[0]},${m.to_sq[1]}`;
          if (!targetMap.has(key)) targetMap.set(key, m);
        }
      }
    }

    for (const boardEl of targets) {
      boardEl.innerHTML = '';
      for (let dispR = 0; dispR < 8; dispR++) {
        for (let dispC = 0; dispC < 8; dispC++) {
          const r = this.flipped ? 7 - dispR : dispR;
          const c = this.flipped ? 7 - dispC : dispC;
          const key = `${r},${c}`;

          const sq = document.createElement('div');
          sq.className = `mini-sq ${(r + c) % 2 === 0 ? 'light' : 'dark'}`;
          if (r === hqRank) sq.classList.add('hq-candidate');
          if (lastSet.has(key)) sq.classList.add('last-move');
          if (this.selectedSq && this.selectedSq[0] === r && this.selectedSq[1] === c) {
            sq.classList.add('selected');
          }
          if (g.king_in_check_sq && g.king_in_check_sq[0] === r && g.king_in_check_sq[1] === c) {
            sq.classList.add('in-check');
          }

          const p = g.grid[r][c];
          if (p) {
            const img = document.createElement('img');
            img.className = 'mini-piece';
            img.src = `/assets/images/${p.color}-${p.display_type}-alt.png`;
            img.alt = `${p.color} ${p.display_type}`;
            img.draggable = false;
            sq.appendChild(img);

            if (p.show_hq_badge) {
              const dot = document.createElement('span');
              dot.className = 'mini-hq-dot';
              sq.appendChild(dot);
            }
          }

          const tm = targetMap.get(key);
          if (tm) {
            const ind = document.createElement('span');
            if (tm.is_capture) ind.className = 'mini-cap';
            else ind.className = `mini-dot ${tm.reveals_hidden_queen ? 'reveal' : ''}`;
            sq.appendChild(ind);
          }

          sq.onclick = () => this.handleSquareTap(r, c);
          boardEl.appendChild(sq);
        }
      }
    }
  }

  openPromotionModal(matches) {
    this.pendingPromoMoves = matches;
    const color = this.game.turn;
    this.els.promotionModal.querySelectorAll('.promo-choice').forEach((btn) => {
      const img = btn.querySelector('img');
      img.src = `/assets/images/${color}-${btn.dataset.promo}-warrior.png`;
    });
    this.els.promotionModal.classList.remove('hidden');
  }

  renderHUD() {
    if (!this.game) return;
    const g = this.game;
    const topIsBlack = !this.flipped;
    const topColor = topIsBlack ? 'black' : 'white';
    const bottomColor = topIsBlack ? 'white' : 'black';

    const blackLabel =
      g.game_mode === 'ai'
        ? `Black (AI: ${g.difficulty.charAt(0).toUpperCase() + g.difficulty.slice(1)})`
        : 'Black (Player 2)';
    const whiteLabel = g.game_mode === 'ai' ? 'White (You)' : 'White (Player 1)';

    this.els.topPlayerName.textContent = topColor === 'black' ? blackLabel : whiteLabel;
    this.els.bottomPlayerName.textContent = bottomColor === 'white' ? whiteLabel : blackLabel;

    this.els.topHud.querySelector('.army-dot').className = `army-dot army-${topColor}`;
    this.els.bottomHud.querySelector('.army-dot').className = `army-dot army-${bottomColor}`;

    this.els.topHud.classList.toggle('active-turn', g.state === 'PLAYING' && g.turn === topColor);
    this.els.bottomHud.classList.toggle('active-turn', g.state === 'PLAYING' && g.turn === bottomColor);

    // Sync mobile compact HUDs
    if (this.els.topPlayerNameMobile) {
      const mTop = topColor === 'black' ? (g.game_mode === 'ai' ? 'Black AI' : 'Black P2') : 'White';
      const mBot = bottomColor === 'white' ? (g.game_mode === 'ai' ? 'White' : 'White P1') : (g.game_mode === 'ai' ? 'Black AI' : 'Black P2');
      this.els.topPlayerNameMobile.textContent = mTop;
      this.els.bottomPlayerNameMobile.textContent = mBot;
      this.els.topHudMobile.querySelector('.army-dot').className = `army-dot army-${topColor}`;
      this.els.bottomHudMobile.querySelector('.army-dot').className = `army-dot army-${bottomColor}`;
      this.els.topHudMobile.classList.toggle('active-turn', g.state === 'PLAYING' && g.turn === topColor);
      this.els.bottomHudMobile.classList.toggle('active-turn', g.state === 'PLAYING' && g.turn === bottomColor);
    }

    this.els.engineBadgeDesktop.textContent = `${g.engine} • ${g.difficulty_label}`;
    this.els.engineBadgeMobile.textContent = `${g.engine} • ${g.difficulty}`;
    this.els.btnMode.textContent = g.game_mode === 'ai' ? 'Mode: vs AI' : 'Mode: 2-Player';
    this.els.btnDifficulty.textContent = `AI: ${g.difficulty.charAt(0).toUpperCase() + g.difficulty.slice(1)}`;
    const activePlay = g.state === 'PLAYING';
    this.els.btnOfferDraw.disabled = !activePlay;
    this.els.btnOfferDraw.style.opacity = activePlay ? '1' : '0.5';
    this.els.btnResign.disabled = g.state === 'GAME_OVER';
    this.els.btnResign.style.opacity = g.state === 'GAME_OVER' ? '0.5' : '1';
  }

  renderClocks() {
    if (!this.game) return;
    const topIsBlack = !this.flipped;
    const topTime = topIsBlack ? this.blackClock : this.whiteClock;
    const bottomTime = topIsBlack ? this.whiteClock : this.blackClock;
    const topStr = this.formatTime(topTime);
    const bottomStr = this.formatTime(bottomTime);
    this.els.topClock.textContent = topStr;
    this.els.bottomClock.textContent = bottomStr;
    if (this.els.topClockMobile) {
      this.els.topClockMobile.textContent = topStr;
      this.els.bottomClockMobile.textContent = bottomStr;
    }
  }

  renderMoveLog() {
    if (!this.game) return;
    const list = this.els.moveLogList;
    const pairs = this.game.move_history || [];
    const totalPlies = pairs.reduce((acc, p) => acc + (p[1] ? 2 : 1), 0);
    this.els.moveCountBadge.textContent = `${totalPlies} ${totalPlies === 1 ? 'move' : 'moves'}`;

    if (pairs.length === 0) {
      list.innerHTML = `<div class="empty-log">No moves yet. Choose your Hidden Queen!</div>`;
      return;
    }

    list.innerHTML = pairs
      .map(
        ([w, b], i) => `
        <div class="move-row">
          <span class="move-num">${i + 1}.</span>
          <span>${w}</span>
          <span>${b || ''}</span>
        </div>`
      )
      .join('');
    list.scrollTop = list.scrollHeight;
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.hqApp = new HiddenQueen3DApp();
});
