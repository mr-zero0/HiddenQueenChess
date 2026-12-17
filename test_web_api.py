"""
Integration tests for the Hidden Queen Chess FastAPI web backend.
"""
from fastapi.testclient import TestClient
from web_app import app

client = TestClient(app)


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
