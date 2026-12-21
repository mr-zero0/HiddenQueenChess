"""
Integration tests for the Hidden Queen Chess FastAPI web backend.
"""
import base64
import zlib

from fastapi.testclient import TestClient
import web_app
from web_app import app, SESSIONS

client = TestClient(app)


def _readable_token_text(token: str) -> str:
    b64 = token.rsplit(".", 1)[0]
    raw = base64.urlsafe_b64decode(b64 + "=" * (-len(b64) % 4))
    try:
        return zlib.decompress(raw).decode("utf-8", errors="ignore")
    except zlib.error:
        return raw.decode("latin-1")


def test_session_token_does_not_expose_hidden_queens():
    res = client.post("/api/game/new", json={"mode": "pvp", "difficulty": "medium"}).json()
    sid = res["session_id"]
    client.post("/api/game/select-hq", json={"session_id": sid, "square": [6, 4]})
    data = client.post("/api/game/select-hq", json={"session_id": sid, "square": [1, 3]}).json()

    text = _readable_token_text(data["session_token"])
    assert "pawn-" not in text
    assert "whq" not in text and "bhq" not in text


def test_tampered_session_token_is_rejected():
    res = client.post("/api/game/new", json={"mode": "pvp", "difficulty": "medium"}).json()
    sid = res["session_id"]
    tok = res["session_token"]
    b64, sig = tok.rsplit(".", 1)
    flipped = ("A" if b64[5] != "A" else "B")
    forged = f"{b64[:5]}{flipped}{b64[6:]}.{sig}"

    SESSIONS.clear()
    r = client.post(
        "/api/game/select-hq",
        json={"session_id": sid, "square": [6, 4]},
        headers={"X-Session-Token": forged},
    )
    assert r.status_code == 404


def test_ai_mode_never_sends_the_ai_side_legal_moves():
    res = client.post("/api/game/new", json={"mode": "ai", "difficulty": "easy"}).json()
    sid = res["session_id"]
    client.post("/api/game/select-hq", json={"session_id": sid, "square": [6, 4]})
    after = client.post("/api/game/move", json={"session_id": sid, "from_sq": [6, 3], "to_sq": [4, 3]}).json()
    assert after["turn"] == "black"
    assert after["legal_moves"] == []


def test_session_secret_falls_back_to_random_not_a_known_default():
    a = web_app.load_session_secret({})
    b = web_app.load_session_secret({})
    assert a != b
    assert len(a) >= 32
    assert web_app.load_session_secret({"SESSION_SECRET": "configured"}) == b"configured"


def test_health_does_not_start_a_new_engine_every_call(monkeypatch):
    created = []

    class CountingAI:
        def __init__(self, *args, **kwargs):
            created.append(1)
            self.stockfish = None

    monkeypatch.setattr(web_app, "ChessAI", CountingAI)
    web_app.engine_name.cache_clear()
    try:
        assert client.get("/api/health").json()["engine"] == "Minimax Engine"
        assert client.get("/api/health").json()["engine"] == "Minimax Engine"
        assert len(created) == 1
    finally:
        web_app.engine_name.cache_clear()


def test_web_index_and_health():
    res_html = client.get("/")
    assert res_html.status_code == 200
    assert "HIDDEN QUEEN" in res_html.text

    res_health = client.get("/api/health")
    assert res_health.status_code == 200
    assert res_health.json()["ok"] is True


def test_web_warrior_assets_served():
    res = client.get("/assets/images/white-queen-warrior.png")
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("image/png")

    res_3d = client.get("/static/scene3d.js")
    assert res_3d.status_code == 200
    res_three = client.get("/static/vendor/three.module.min.js")
    assert res_three.status_code == 200

    assert client.get("/favicon.svg").status_code == 200
    assert client.get("/favicon.ico").status_code == 200
    assert client.get("/static/brand-logo.svg").status_code == 200
    assert client.get("/static/apple-touch-icon.png").status_code == 200


def test_web_full_game_flow_and_hq_reveal():
    # Start new 2-player game
    new_res = client.post("/api/game/new", json={"mode": "pvp", "difficulty": "medium"})
    assert new_res.status_code == 200
    data = new_res.json()
    sid = data["session_id"]
    assert data["state"] == "SELECT_WHITE_HQ"

    # White picks e2 pawn (row 6, col 4)
    w_hq = client.post("/api/game/select-hq", json={"session_id": sid, "square": [6, 4]})
    assert w_hq.status_code == 200
    assert w_hq.json()["state"] == "SELECT_BLACK_HQ"

    # Black picks d7 pawn (row 1, col 3)
    b_hq = client.post("/api/game/select-hq", json={"session_id": sid, "square": [1, 3]})
    assert b_hq.status_code == 200
    assert b_hq.json()["state"] == "PLAYING"

    # 1. e4 (stays hidden)
    m1 = client.post("/api/game/move", json={"session_id": sid, "from_sq": [6, 4], "to_sq": [4, 4]})
    assert m1.status_code == 200
    assert m1.json()["last_move_event"]["reveals_hidden_queen"] is False

    # 1... d5
    m2 = client.post("/api/game/move", json={"session_id": sid, "from_sq": [1, 3], "to_sq": [3, 3]})
    assert m2.status_code == 200

    # 2. exd5 (capture clash!)
    m3 = client.post("/api/game/move", json={"session_id": sid, "from_sq": [4, 4], "to_sq": [3, 3]})
    assert m3.status_code == 200
    ev3 = m3.json()["last_move_event"]
    assert ev3["is_capture"] is True
    assert ev3["captured_color"] == "black"
    assert ev3["reveals_hidden_queen"] is False

    # 2... Nc6
    m4 = client.post("/api/game/move", json={"session_id": sid, "from_sq": [0, 1], "to_sq": [2, 2]})
    assert m4.status_code == 200

    # 3. Qa5! (Hidden Queen reveals with queen slider move)
    m5 = client.post("/api/game/move", json={"session_id": sid, "from_sq": [3, 3], "to_sq": [3, 0]})
    assert m5.status_code == 200
    ev5 = m5.json()["last_move_event"]
    assert ev5["reveals_hidden_queen"] is True
    assert ev5["attacker_end_type"] == "queen"
    assert ev5["is_check"] is False
    assert ev5["check_king_sq"] is None
    assert ev5["is_checkmate"] is False


def test_web_check_event_metadata():
    res = client.post("/api/game/new", json={"mode": "pvp", "difficulty": "medium"})
    sid = res.json()["session_id"]
    client.post("/api/game/select-hq", json={"session_id": sid, "square": [6, 0]})
    client.post("/api/game/select-hq", json={"session_id": sid, "square": [1, 0]})

    assert client.post("/api/game/move", json={"session_id": sid, "from_sq": [6, 4], "to_sq": [4, 4]}).status_code == 200
    assert client.post("/api/game/move", json={"session_id": sid, "from_sq": [1, 5], "to_sq": [3, 5]}).status_code == 200
    chk = client.post("/api/game/move", json={"session_id": sid, "from_sq": [7, 3], "to_sq": [3, 7]})
    assert chk.status_code == 200
    ev = chk.json()["last_move_event"]
    assert ev["is_check"] is True
    assert ev["check_king_sq"] == [0, 4]
    assert ev["is_checkmate"] is False


def test_web_checkmate_event_metadata():
    res = client.post("/api/game/new", json={"mode": "pvp", "difficulty": "medium"})
    sid = res.json()["session_id"]
    client.post("/api/game/select-hq", json={"session_id": sid, "square": [6, 0]})
    client.post("/api/game/select-hq", json={"session_id": sid, "square": [1, 0]})

    for f, t in [
        ([6, 4], [4, 4]),
        ([1, 4], [3, 4]),
        ([7, 3], [3, 7]),
        ([0, 1], [2, 2]),
        ([7, 5], [4, 2]),
        ([0, 6], [2, 5]),
    ]:
        assert client.post("/api/game/move", json={"session_id": sid, "from_sq": f, "to_sq": t}).status_code == 200

    mate = client.post("/api/game/move", json={"session_id": sid, "from_sq": [3, 7], "to_sq": [1, 5]})
    assert mate.status_code == 200
    data = mate.json()
    assert data["state"] == "GAME_OVER"
    ev = data["last_move_event"]
    assert ev["is_capture"] is True
    assert ev["is_check"] is True
    assert ev["is_checkmate"] is True
    assert ev["check_king_sq"] == [0, 4]


def test_web_timeline_history_and_undo():
    res = client.post("/api/game/new", json={"mode": "pvp", "difficulty": "medium"})
    sid = res.json()["session_id"]
    client.post("/api/game/select-hq", json={"session_id": sid, "square": [6, 0]})
    start = client.post("/api/game/select-hq", json={"session_id": sid, "square": [1, 0]}).json()
    assert len(start["timeline"]) == 1
    assert start["timeline"][0]["ply"] == 0

    m1 = client.post("/api/game/move", json={"session_id": sid, "from_sq": [6, 4], "to_sq": [4, 4]}).json()
    m2 = client.post("/api/game/move", json={"session_id": sid, "from_sq": [1, 4], "to_sq": [3, 4]}).json()
    assert len(m2["timeline"]) == 3
    assert m2["timeline"][1]["last_move_squares"] == [[6, 4], [4, 4]]
    assert m2["timeline"][2]["last_move_squares"] == [[1, 4], [3, 4]]
    assert m2["timeline"][0]["grid"][6][4]["display_type"] == "pawn"
    assert m2["timeline"][1]["grid"][6][4] is None

    undone = client.post("/api/game/undo", json={"session_id": sid}).json()
    assert len(undone["timeline"]) == 2
    assert undone["timeline"][-1]["ply"] == 1


def test_web_cold_start_session_recovery():
    res = client.post("/api/game/new", json={"mode": "pvp", "difficulty": "medium"}).json()
    sid = res["session_id"]
    tok = res["session_token"]

    # Simulate serverless cold start between requests
    SESSIONS.clear()
    hq1 = client.post(
        "/api/game/select-hq",
        json={"session_id": sid, "square": [6, 4]},
        headers={"X-Session-Token": tok},
    )
    assert hq1.status_code == 200
    tok = hq1.json()["session_token"]

    SESSIONS.clear()
    hq2 = client.post(
        "/api/game/select-hq",
        json={"session_id": sid, "square": [1, 3]},
        headers={"X-Session-Token": tok},
    )
    assert hq2.status_code == 200
    tok = hq2.json()["session_token"]

    SESSIONS.clear()
    m1 = client.post(
        "/api/game/move",
        json={"session_id": sid, "from_sq": [6, 4], "to_sq": [4, 4]},
        headers={"X-Session-Token": tok},
    )
    assert m1.status_code == 200
    assert m1.json()["timeline"][-1]["last_move_squares"] == [[6, 4], [4, 4]]

    SESSIONS.clear()
    undo_res = client.post(
        "/api/game/undo",
        json={"session_id": sid},
        headers={"X-Session-Token": m1.json()["session_token"]},
    )
    assert undo_res.status_code == 200
    assert len(undo_res.json()["timeline"]) == 1


def test_web_resign_and_offer_draw():
    # PvP Offer Draw & Accept
    res = client.post("/api/game/new", json={"mode": "pvp", "difficulty": "medium"})
    sid = res.json()["session_id"]
    client.post("/api/game/select-hq", json={"session_id": sid, "auto": True})
    client.post("/api/game/select-hq", json={"session_id": sid, "auto": True})

    offer = client.post("/api/game/offer-draw", json={"session_id": sid})
    assert offer.status_code == 200
    assert offer.json()["draw_pending"] is True

    decline = client.post("/api/game/offer-draw", json={"session_id": sid, "decision": "decline"})
    assert decline.status_code == 200
    assert decline.json()["state"] == "PLAYING"

    accept = client.post("/api/game/offer-draw", json={"session_id": sid, "decision": "accept"})
    assert accept.status_code == 200
    assert accept.json()["state"] == "GAME_OVER"
    assert "Draw" in accept.json()["game_over_reason"]

    # AI Resign
    res2 = client.post("/api/game/new", json={"mode": "ai", "difficulty": "easy"})
    sid2 = res2.json()["session_id"]
    client.post("/api/game/select-hq", json={"session_id": sid2, "auto": True})
    resign = client.post("/api/game/resign", json={"session_id": sid2})
    assert resign.status_code == 200
    assert resign.json()["state"] == "GAME_OVER"
    assert "Resigned" in resign.json()["game_over_reason"]
