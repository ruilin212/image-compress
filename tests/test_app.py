"""Flask 后端测试：用 pytest 运行。

    python -m pytest tests/ -v
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest

from app import PRESETS, create_app


@pytest.fixture()
def client(tmp_path):
    app = create_app(db_path=str(tmp_path / "test.db"))
    app.config["TESTING"] = True
    with app.test_client() as client:
        yield client


def test_index_serves_frontend(client):
    res = client.get("/")
    assert res.status_code == 200
    assert "图片压缩" in res.get_data(as_text=True)


def test_presets_list(client):
    res = client.get("/api/presets")
    assert res.status_code == 200
    data = res.get_json()
    assert len(data) == len(PRESETS) == 4
    ids = {p["id"] for p in data}
    assert {"avatar", "banner", "web", "print"} == ids
    avatar = next(p for p in data if p["id"] == "avatar")
    assert avatar["max_size"] == 512


def test_preset_detail_and_404(client):
    assert client.get("/api/presets/banner").get_json()["max_size"] == 1920
    assert client.get("/api/presets/nope").status_code == 404


def test_add_history_and_list(client):
    payload = {
        "filename": "photo-compressed.jpg",
        "original_size": 100000,
        "compressed_size": 25000,
        "format": "image/jpeg",
        "watermark": "Terry",
        "quality": 80,
        "max_size": 1920,
    }
    res = client.post("/api/compress-history", json=payload)
    assert res.status_code == 201
    job = res.get_json()
    assert job["filename"] == "photo-compressed.jpg"
    assert job["savings_percent"] == 75.0  # 后端自动算出
    assert job["watermark"] == "Terry"

    rows = client.get("/api/history").get_json()
    assert len(rows) == 1
    assert rows[0]["id"] == job["id"]


def test_add_history_validation(client):
    base = {"filename": "a.jpg", "original_size": 100, "compressed_size": 50}
    assert client.post("/api/compress-history", json={}).status_code == 400
    assert client.post("/api/compress-history", json={**base, "original_size": -1}).status_code == 400
    assert client.post("/api/compress-history", json={**base, "format": "image/gif"}).status_code == 400
    assert client.post("/api/compress-history", json={**base, "quality": "high"}).status_code == 400


def test_history_item_and_delete(client):
    job = client.post(
        "/api/compress-history",
        json={"filename": "b.png", "original_size": 200, "compressed_size": 100, "format": "image/png"},
    ).get_json()
    assert client.get(f"/api/history/{job['id']}").status_code == 200
    assert client.get("/api/history/99999").status_code == 404
    assert client.delete(f"/api/history/{job['id']}").status_code == 200
    assert client.get("/api/history").get_json() == []
    assert client.delete("/api/history/99999").status_code == 404


def test_stats_and_clear(client):
    client.post("/api/compress-history", json={"filename": "a.jpg", "original_size": 1000, "compressed_size": 400, "format": "image/jpeg"})
    client.post("/api/compress-history", json={"filename": "b.jpg", "original_size": 1000, "compressed_size": 800, "format": "image/jpeg"})
    stats = client.get("/api/stats").get_json()
    assert stats["jobs"] == 2
    assert stats["bytes_saved"] == 800  # (1000-400) + (1000-800)
    assert stats["avg_savings_percent"] == 40.0
    assert client.delete("/api/history").get_json()["deleted"] == 2
    assert client.get("/api/stats").get_json()["jobs"] == 0
