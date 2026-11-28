"""HTTP + websocket layer (FastAPI TestClient, offline: mock BoC, no speech models; see conftest.py)."""
import pytest
from fastapi.testclient import TestClient

from app import main
from app.ledger import DEMO_INVEST_SCAM, DEMO_SAFE_ACCOUNT, consortium_hash, fmt_iban

KEY = "test-access-key"
COOKIE = {"cookie": f"fylax_k={KEY}"}


@pytest.fixture(scope="module")
def client():
    with TestClient(main.app) as c:   # runs the lifespan: Hub in mock mode
        yield c


@pytest.fixture
def authed(client):
    client.cookies.set("fylax_k", KEY)
    yield client
    client.cookies.clear()


def test_healthz_is_open(client):
    r = client.get("/healthz")
    assert r.status_code == 200 and r.json()["ok"] is True


def test_api_needs_the_access_key(client):
    assert client.get("/api/account").status_code == 401
    assert client.get("/mock/consortium/iban-risk", params={"iban": DEMO_INVEST_SCAM["iban"]}).status_code == 401
    client.cookies.set("fylax_k", "wrong")
    assert client.get("/api/account").status_code == 401
    client.cookies.clear()
    r = client.get("/dashboard")
    assert r.status_code == 401 and "locked" in r.text


def test_key_in_url_sets_cookie_and_redirects_without_it(client):
    r = client.get("/dashboard", params={"k": KEY, "x": "a b"}, follow_redirects=False)
    assert r.status_code == 303
    assert r.headers["location"] == "/dashboard?x=a+b"
    cookie = r.headers["set-cookie"]
    assert "fylax_k=" in cookie and "HttpOnly" in cookie
    client.cookies.clear()


def test_key_redirect_is_never_off_site(client):
    r = client.get("http://testserver//evil.example/x", params={"k": KEY}, follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"] == "/evil.example/x"
    client.cookies.clear()


def test_account_in_mock_mode(authed):
    d = authed.get("/api/account").json()
    assert d["boc_mode"] == "mock" and d["balance_source"] == "mock"
    assert d["balance"] > 0 and d["iban"].startswith("CY")
    assert isinstance(d["transactions"], list) and len(d["transactions"]) <= 14


def test_consortium_iban_risk_endpoint(authed):
    hit = authed.get("/mock/consortium/iban-risk", params={"iban": fmt_iban(DEMO_INVEST_SCAM["iban"])}).json()
    assert hit["listed"] is True and hit["iban_hash"] == consortium_hash(DEMO_INVEST_SCAM["iban"])
    miss = authed.get("/mock/consortium/iban-risk", params={"iban": DEMO_SAFE_ACCOUNT["iban"]}).json()
    assert miss["listed"] is False
    assert authed.get("/mock/consortium/iban-risk").status_code == 422   # iban is required


def test_vop_endpoint(authed):
    r = authed.post("/mock/vop", json={"iban": DEMO_SAFE_ACCOUNT["iban"], "name": DEMO_SAFE_ACCOUNT["name"]})
    assert r.json()["result"] == "MATCH"
    assert authed.post("/mock/vop", content=b"[1, 2]", headers={"content-type": "application/json"}).status_code == 400


def test_pay_check_validates_input(authed):
    bad = authed.post("/api/pay/check", json={"iban": "CY00 1234", "amount": "10", "name": "x"}).json()
    assert bad["error"] == "invalid_iban"
    for amount in ("0", "-5", "100000.01", "nan", "abc"):
        r = authed.post("/api/pay/check", json={"iban": DEMO_SAFE_ACCOUNT["iban"], "amount": amount, "name": "x"}).json()
        assert r["error"] == "invalid_amount", amount
    assert authed.post("/api/pay/check", content=b"not json").status_code == 400
    assert authed.post("/api/pay/check", json=["a"]).status_code == 400


def test_mock_sca_page_escapes_its_input(authed):
    r = authed.get("/mock/boc/authorize", params={"paymentid": "p1", "state": '"><script>alert(1)</script>'})
    assert r.status_code == 200
    assert "<script>alert(1)" not in r.text
    assert "MOCK" in r.text


def test_unknown_payment_confirm(authed):
    assert authed.post("/api/pay/pay-nope/confirm", json={}).json() == {"error": "unknown payment"}


def test_websocket_rejects_without_key(client):
    from starlette.websockets import WebSocketDisconnect
    with pytest.raises(WebSocketDisconnect) as e, client.websocket_connect("/ws/dashboard"):
        pass
    assert e.value.code == 4401


def test_dashboard_socket_validates_commands(client):
    with client.websocket_connect("/ws/dashboard", headers=COOKIE) as ws:
        assert ws.receive_json()["type"] == "snapshot"
        ws.send_text("not json")                                   # ignored, socket stays open
        ws.send_json(["not", "an", "object"])                      # ignored
        ws.send_json({"op": "pattern", "id": "Bad-ID!", "on": True})   # fails the id regex: ignored
        ws.send_json({"op": "pattern", "id": "x" * 41})                # too long: ignored
        ws.send_json({"op": "pattern", "id": "night_payment", "on": True, "note": "n" * 500})
        ev = ws.receive_json()
        assert ev["type"] == "pattern" and ev["id"] == "night_payment" and ev["on"] is True
        assert len(ev["note"]) == 200                              # clipped
        ws.send_json({"op": "clock", "hour": "not-a-number"})      # bad hour -> real time, no crash
        while (ev := ws.receive_json())["type"] != "clock":
            pass
        assert ev["hour"] is None
        ws.send_json({"op": "clock", "hour": 27})
        while (ev := ws.receive_json())["type"] != "clock":
            pass
        assert ev["hour"] == 3
        ws.send_json({"op": "clock", "hour": ""})
        while (ev := ws.receive_json())["type"] != "clock":
            pass
