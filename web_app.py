"""
FastAPI web server for Hidden Queen Chess (Responsive Web Edition).
Exposes the Python chess_engine and Stockfish/Minimax AI over a clean JSON API
and serves the responsive warrior-battle web UI and assets.
"""
import os
import random
import uuid
from typing import Dict, List, Optional, Tuple
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from chess_engine.board import Board, Move, algebraic_to_square, square_to_algebraic
from chess_engine.ai import ChessAI, DIFFICULTY_LEVELS

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
WEB_DIR = os.path.join(BASE_DIR, "web")
ASSETS_DIR = os.path.join(BASE_DIR, "assets")

app = FastAPI(title="Hidden Queen Chess - Warrior Battle Web Edition")

if os.path.isdir(ASSETS_DIR):
    app.mount("/assets", StaticFiles(directory=ASSETS_DIR), name="assets")
if os.path.isdir(WEB_DIR):
    app.mount("/static", StaticFiles(directory=WEB_DIR), name="static")


class GameSession:
    def __init__(self, session_id: str, mode: str = "ai", difficulty: str = "medium"):
        self.session_id = session_id
        self.game_mode = mode if mode in ("ai", "pvp") else "ai"
        self.difficulty = difficulty if difficulty in DIFFICULTY_LEVELS else "medium"
        self.ai = ChessAI(color="black", difficulty=self.difficulty)
        self.board = Board()
        self.state = "SELECT_WHITE_HQ"  # SELECT_WHITE_HQ | SELECT_BLACK_HQ | PLAYING | GAME_OVER
        self.game_over_reason: Optional[str] = None
        self.white_hq_square: Optional[Tuple[int, int]] = None
        self.black_hq_square: Optional[Tuple[int, int]] = None

    def reset(self):
        self.board = Board()
        self.state = "SELECT_WHITE_HQ"
        self.game_over_reason = None
        self.white_hq_square = None
        self.black_hq_square = None

    def serialize(self, last_move_event: Optional[dict] = None, banner: Optional[dict] = None) -> dict:
        grid_data = []
        for r in range(8):
            row_data = []
            for c in range(8):
                p = self.board.grid[r][c]
                if p is None:
                    row_data.append(None)
                else:
                    show_hq_badge = False
                    if p.is_hidden_queen and not p.is_revealed:
                        if p.color == "white":
                            show_hq_badge = True
                        elif self.game_mode == "pvp" and p.color == "black":
                            show_hq_badge = True
                    row_data.append({
                        "id": p.id,
                        "color": p.color,
                        "display_type": p.display_type,
                        "is_revealed_hq": bool(p.is_hidden_queen and p.is_revealed),
                        "show_hq_badge": show_hq_badge,
                    })
            grid_data.append(row_data)

        legal_moves_data = []
        if self.state == "PLAYING":
            for m in self.board.get_legal_moves():
                legal_moves_data.append({
                    "from_sq": list(m.from_sq),
                    "to_sq": list(m.to_sq),
                    "is_capture": bool(m.captured_piece or m.is_en_passant),
                    "is_en_passant": m.is_en_passant,
                    "is_castling": m.is_castling,
                    "promotion_choice": m.promotion_choice,
                    "reveals_hidden_queen": m.reveals_hidden_queen,
                    "san": m.san,
                })

        history_pairs = []
        pair = []
        for m, _ in self.board.move_history:
            pair.append(m.san)
            if len(pair) == 2:
                history_pairs.append([pair[0], pair[1]])
                pair = []
        if pair:
            history_pairs.append([pair[0], None])

        last_move_squares = None
        if self.board.move_history:
            lm, _ = self.board.move_history[-1]
            last_move_squares = [list(lm.from_sq), list(lm.to_sq)]

        king_in_check_sq = None
        if self.state == "PLAYING" and self.board.is_in_check(self.board.turn):
            ksq = self.board.find_king(self.board.turn)
            if ksq:
                king_in_check_sq = list(ksq)

        return {
            "session_id": self.session_id,
            "state": self.state,
            "turn": self.board.turn,
            "game_mode": self.game_mode,
            "difficulty": self.difficulty,
            "difficulty_label": DIFFICULTY_LEVELS[self.difficulty]["name"],
            "engine": "Stockfish 19" if self.ai.stockfish else "Minimax Engine",
            "grid": grid_data,
            "legal_moves": legal_moves_data,
            "move_history": history_pairs,
            "last_move_squares": last_move_squares,
            "king_in_check_sq": king_in_check_sq,
            "game_over_reason": self.game_over_reason,
            "last_move_event": last_move_event,
            "banner": banner,
        }


# Session store with simple capacity cap
SESSIONS: Dict[str, GameSession] = {}
MAX_SESSIONS = 200


def get_or_create_session(session_id: Optional[str], mode: str = "ai", difficulty: str = "medium") -> GameSession:
    if session_id and session_id in SESSIONS:
        return SESSIONS[session_id]
    sid = session_id or uuid.uuid4().hex
    if len(SESSIONS) >= MAX_SESSIONS:
        oldest_key = next(iter(SESSIONS))
        SESSIONS.pop(oldest_key, None)
    sess = GameSession(sid, mode=mode, difficulty=difficulty)
    SESSIONS[sid] = sess
    return sess


def build_move_event(move: Move, board_after: Board) -> dict:
    captured_sq = None
    if move.is_en_passant:
        captured_sq = [move.from_sq[0], move.to_sq[1]]
    elif move.captured_piece:
        captured_sq = list(move.to_sq)

    rook_from_sq = None
    rook_to_sq = None
    if move.is_castling:
        row = move.from_sq[0]
        if move.to_sq[1] == 6:
            rook_from_sq = [row, 7]
            rook_to_sq = [row, 5]
        elif move.to_sq[1] == 2:
            rook_from_sq = [row, 0]
            rook_to_sq = [row, 3]

    attacker_start_type = "pawn" if move.reveals_hidden_queen else move.piece.display_type
    attacker_end_type = move.promotion_choice or ("queen" if move.reveals_hidden_queen else move.piece.display_type)

    return {
        "from_sq": list(move.from_sq),
        "to_sq": list(move.to_sq),
        "attacker_color": move.piece.color,
        "attacker_start_type": attacker_start_type,
        "attacker_end_type": attacker_end_type,
        "is_capture": bool(move.captured_piece or move.is_en_passant),
        "is_en_passant": move.is_en_passant,
        "captured_sq": captured_sq,
        "captured_color": move.captured_piece.color if move.captured_piece else None,
        "captured_type": move.captured_piece.display_type if move.captured_piece else None,
        "is_castling": move.is_castling,
        "rook_from_sq": rook_from_sq,
        "rook_to_sq": rook_to_sq,
        "reveals_hidden_queen": move.reveals_hidden_queen,
        "promotion_choice": move.promotion_choice,
        "is_check": board_after.is_in_check(board_after.turn),
        "san": move.san,
    }


def apply_move_to_session(sess: GameSession, move: Move) -> dict:
    event = build_move_event(move, sess.board)
    sess.board.make_move(move)
    is_check = sess.board.is_in_check(sess.board.turn)
    event["is_check"] = is_check
    event["check_king_sq"] = None
    if is_check:
        ksq = sess.board.find_king(sess.board.turn)
        if ksq:
            event["check_king_sq"] = list(ksq)
    event["is_checkmate"] = False

    banner = None
    if move.reveals_hidden_queen:
        owner = "White" if move.piece.color == "white" else "Black"
        banner = {"text": f"AMBUSH! {owner}'s Hidden Queen Revealed!", "tone": "gold"}
    elif event["is_check"]:
        banner = {"text": "CHECK!", "tone": "red"}

    is_over, reason = sess.board.is_game_over()
    if is_over:
        sess.state = "GAME_OVER"
        sess.game_over_reason = reason
        event["is_checkmate"] = "checkmate" in (reason or "").lower()
        banner = {"text": reason or "Game Over", "tone": "gold"}

    return sess.serialize(last_move_event=event, banner=banner)


class NewGameRequest(BaseModel):
    session_id: Optional[str] = None
    mode: str = "ai"
    difficulty: str = "medium"


class SelectHQRequest(BaseModel):
    session_id: str
    square: Optional[List[int]] = None
    auto: bool = False


class MoveRequest(BaseModel):
    session_id: str
    from_sq: List[int]
    to_sq: List[int]
    promotion_choice: Optional[str] = None


class SessionActionRequest(BaseModel):
    session_id: str


class SettingsRequest(BaseModel):
    session_id: str
    mode: Optional[str] = None
    difficulty: Optional[str] = None


class ResignRequest(BaseModel):
    session_id: str
    color: Optional[str] = None


class OfferDrawRequest(BaseModel):
    session_id: str
    decision: Optional[str] = None  # None | 'accept' | 'decline'


@app.get("/")
def serve_index():
    return FileResponse(os.path.join(WEB_DIR, "index.html"))


@app.get("/api/health")
def health():
    probe = ChessAI(color="black", difficulty="medium")
    return {
        "ok": True,
        "engine": "Stockfish 19" if probe.stockfish else "Minimax Engine",
    }


@app.post("/api/game/new")
def new_game(req: NewGameRequest):
    sess = get_or_create_session(req.session_id, mode=req.mode, difficulty=req.difficulty)
    sess.game_mode = req.mode if req.mode in ("ai", "pvp") else sess.game_mode
    if req.difficulty in DIFFICULTY_LEVELS:
        sess.difficulty = req.difficulty
        sess.ai.set_difficulty(req.difficulty)
    sess.reset()
    engine = "Stockfish" if sess.ai.stockfish else "Minimax"
    return sess.serialize(
        banner={"text": f"Tap any White pawn to deploy your Hidden Queen ({engine})", "tone": "gold"}
    )


@app.post("/api/game/select-hq")
def select_hq(req: SelectHQRequest):
    sess = SESSIONS.get(req.session_id)
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found")

    if sess.state not in ("SELECT_WHITE_HQ", "SELECT_BLACK_HQ"):
        raise HTTPException(status_code=400, detail="Not in Hidden Queen selection phase")

    active_color = "white" if sess.state == "SELECT_WHITE_HQ" else "black"
    expected_row = 6 if active_color == "white" else 1

    if req.auto or req.square is None:
        col = random.randint(0, 7)
    else:
        if len(req.square) != 2:
            raise HTTPException(status_code=400, detail="Invalid square")
        r, c = req.square
        piece = sess.board.get_piece(r, c)
        if not piece or piece.color != active_color or piece.piece_type != "pawn" or r != expected_row:
            raise HTTPException(status_code=400, detail="Select a pawn on your starting rank")
        col = c

    pawn_id = f"{active_color}-pawn-{col + 1}"
    sess.board.set_hidden_queen(active_color, pawn_id)
    alg = square_to_algebraic(expected_row, col)

    if active_color == "white":
        if sess.game_mode == "ai":
            ai_pawn = sess.ai.choose_hidden_queen_pawn(sess.board)
            sess.board.set_hidden_queen("black", ai_pawn)
            sess.state = "PLAYING"
            return sess.serialize(
                banner={"text": f"Hidden Queen: {alg.upper()} • Battle Started! White to move.", "tone": "gold"}
            )
        else:
            sess.state = "SELECT_BLACK_HQ"
            return sess.serialize(
                banner={"text": "Black (Player 2): Tap any Black pawn for your Hidden Queen!", "tone": "gold"}
            )
    else:
        sess.state = "PLAYING"
        return sess.serialize(
            banner={"text": "Both Hidden Queens ready! White to move.", "tone": "gold"}
        )


@app.post("/api/game/move")
def make_player_move(req: MoveRequest):
    sess = SESSIONS.get(req.session_id)
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found")
    if sess.state != "PLAYING":
        raise HTTPException(status_code=400, detail="Game is not in playing state")

    from_sq = tuple(req.from_sq)
    to_sq = tuple(req.to_sq)
    legal = sess.board.get_legal_moves()
    matches = [m for m in legal if m.from_sq == from_sq and m.to_sq == to_sq]
    if not matches:
        raise HTTPException(status_code=400, detail="Illegal move")

    chosen: Optional[Move] = None
    if len(matches) > 1 and any(m.promotion_choice for m in matches):
        promo = req.promotion_choice or "queen"
        chosen = next((m for m in matches if m.promotion_choice == promo), matches[0])
    else:
        chosen = matches[0]

    return apply_move_to_session(sess, chosen)


@app.post("/api/game/ai-move")
def make_ai_move(req: SessionActionRequest):
    sess = SESSIONS.get(req.session_id)
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found")
    if sess.state != "PLAYING" or sess.game_mode != "ai" or sess.board.turn != "black":
        return sess.serialize()

    ai_move = sess.ai.get_best_move(sess.board)
    if not ai_move:
        is_over, reason = sess.board.is_game_over()
        if is_over:
            sess.state = "GAME_OVER"
            sess.game_over_reason = reason
        return sess.serialize()

    return apply_move_to_session(sess, ai_move)


@app.post("/api/game/undo")
def undo_move(req: SessionActionRequest):
    sess = SESSIONS.get(req.session_id)
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found")
    if sess.state not in ("PLAYING", "GAME_OVER"):
        return sess.serialize()

    if sess.game_mode == "ai" and sess.board.turn == "white" and len(sess.board.move_history) >= 2:
        sess.board.undo_move()
        sess.board.undo_move()
    elif len(sess.board.move_history) >= 1:
        sess.board.undo_move()

    sess.state = "PLAYING"
    sess.game_over_reason = None
    return sess.serialize(banner={"text": "Move Undone", "tone": "blue"})


@app.post("/api/game/settings")
def update_settings(req: SettingsRequest):
    sess = SESSIONS.get(req.session_id)
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found")

    banner = None
    if req.difficulty and req.difficulty in DIFFICULTY_LEVELS:
        sess.difficulty = req.difficulty
        sess.ai.set_difficulty(req.difficulty)
        banner = {"text": f"Difficulty: {DIFFICULTY_LEVELS[req.difficulty]['name']}", "tone": "blue"}

    if req.mode and req.mode in ("ai", "pvp") and req.mode != sess.game_mode:
        sess.game_mode = req.mode
        sess.reset()
        label = "2-Player Local" if req.mode == "pvp" else "Player vs Computer"
        banner = {"text": f"Mode: {label} • Pick White Hidden Queen", "tone": "gold"}

    return sess.serialize(banner=banner)


@app.post("/api/game/resign")
def resign_game(req: ResignRequest):
    sess = SESSIONS.get(req.session_id)
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found")
    if sess.state == "GAME_OVER":
        return sess.serialize()

    resigning = req.color if req.color in ("white", "black") else (
        "white" if sess.game_mode == "ai" else sess.board.turn
    )
    winner = "Black" if resigning == "white" else "White"
    reason = f"{winner} Wins ({resigning.capitalize()} Resigned)"
    sess.state = "GAME_OVER"
    sess.game_over_reason = reason
    return sess.serialize(banner={"text": reason, "tone": "red"})


@app.post("/api/game/offer-draw")
def offer_draw(req: OfferDrawRequest):
    sess = SESSIONS.get(req.session_id)
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found")
    if sess.state != "PLAYING":
        raise HTTPException(status_code=400, detail="Can only offer draw during active play")

    if sess.game_mode == "ai":
        score = sess.ai._evaluate_board(sess.board)
        moves_played = len(sess.board.move_history)
        if score >= 150 or (moves_played >= 12 and score >= -50):
            sess.state = "GAME_OVER"
            sess.game_over_reason = "Draw by Agreement (AI Accepted)"
            return sess.serialize(
                banner={"text": "Draw Agreed — Black AI accepted your draw offer.", "tone": "gold"}
            )
        return sess.serialize(
            banner={"text": "Black AI declined your draw offer — fight on!", "tone": "blue"}
        )

    # 2-Player Local Mode
    if req.decision == "accept":
        sess.state = "GAME_OVER"
        sess.game_over_reason = "Draw by Agreement"
        return sess.serialize(banner={"text": "Draw by Agreement!", "tone": "gold"})
    if req.decision == "decline":
        return sess.serialize(banner={"text": "Draw offer declined — play continues.", "tone": "blue"})

    data = sess.serialize(banner={"text": f"{sess.board.turn.capitalize()} offered a draw!", "tone": "gold"})
    data["draw_pending"] = True
    data["draw_offered_by"] = sess.board.turn
    return data
