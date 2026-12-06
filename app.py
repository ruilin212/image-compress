"""图片压缩 + 水印工具 — Flask 后端。

前端仍在浏览器本地做图片压缩/水印（图片不上传），后端只负责：
- 保存每次压缩任务的记录到 SQLite（data/compress.db）
- 提供预设、历史记录、统计接口
- 托管 static/ 下的前端页面

运行：
    pip install -r requirements.txt
    python app.py
    # 打开 http://127.0.0.1:5000
"""
import os
import sqlite3
from datetime import datetime, timezone

from flask import Flask, g, jsonify, request, send_from_directory

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATABASE = os.environ.get(
    "IMAGE_COMPRESS_DB", os.path.join(BASE_DIR, "data", "compress.db")
)

ALLOWED_FORMATS = {"image/jpeg", "image/webp", "image/png"}

# 预设：名字 -> 画质 / 最长边 / 输出格式
PRESETS = {
    "avatar": {
        "id": "avatar",
        "name": "头像",
        "description": "512px，适合头像、个人资料图",
        "quality": 85,
        "max_size": 512,
        "format": "image/jpeg",
    },
    "banner": {
        "id": "banner",
        "name": "横幅 / 封面",
        "description": "1920px，适合网站横幅、封面图",
        "quality": 80,
        "max_size": 1920,
        "format": "image/jpeg",
    },
    "web": {
        "id": "web",
        "name": "网页配图",
        "description": "1280px + WebP，体积小、加载快",
        "quality": 75,
        "max_size": 1280,
        "format": "image/webp",
    },
    "print": {
        "id": "print",
        "name": "高清原图",
        "description": "3000px、高画质，适合打印或存档",
        "quality": 92,
        "max_size": 3000,
        "format": "image/png",
    },
}

SCHEMA = """
CREATE TABLE IF NOT EXISTS compress_jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    filename TEXT NOT NULL,
    original_size INTEGER NOT NULL CHECK (original_size >= 0),
    compressed_size INTEGER NOT NULL CHECK (compressed_size >= 0),
    savings_percent REAL NOT NULL,
    format TEXT NOT NULL,
    watermark TEXT,
    quality INTEGER,
    max_size INTEGER,
    created_at TEXT NOT NULL
);
"""


def create_app(db_path=None):
    """应用工厂：测试时可传入临时数据库路径。"""
    app = Flask(__name__, static_folder="static")
    app.config["DATABASE"] = db_path or DATABASE

    def get_db():
        if "db" not in g:
            os.makedirs(os.path.dirname(app.config["DATABASE"]), exist_ok=True)
            g.db = sqlite3.connect(app.config["DATABASE"])
            g.db.row_factory = sqlite3.Row
        return g.db

    def init_db():
        db = get_db()
        db.executescript(SCHEMA)
        db.commit()

    @app.teardown_appcontext
    def close_db(exc=None):
        db = g.pop("db", None)
        if db is not None:
            db.close()

    @app.before_request
    def _ensure_db():
        # 每个请求前保证表存在；开销很小，省去手动初始化步骤。
        init_db()

    @app.get("/")
    def index():
        return send_from_directory(app.static_folder, "index.html")

    @app.get("/api/presets")
    def list_presets():
        return jsonify(list(PRESETS.values()))

    @app.get("/api/presets/<preset_id>")
    def get_preset(preset_id):
        preset = PRESETS.get(preset_id)
        if preset is None:
            return jsonify({"error": "preset not found"}), 404
        return jsonify(preset)

    @app.post("/api/compress-history")
    def add_history():
        data = request.get_json(silent=True) or {}
        filename = data.get("filename")
        original_size = data.get("original_size")
        compressed_size = data.get("compressed_size")
        fmt = data.get("format", "image/jpeg")

        if not filename or not isinstance(filename, str):
            return jsonify({"error": "filename is required"}), 400
        if not isinstance(original_size, int) or original_size < 0:
            return jsonify({"error": "original_size must be a non-negative integer"}), 400
        if not isinstance(compressed_size, int) or compressed_size < 0:
            return jsonify({"error": "compressed_size must be a non-negative integer"}), 400
        if fmt not in ALLOWED_FORMATS:
            return jsonify({"error": "format must be image/jpeg, image/webp or image/png"}), 400

        savings = data.get("savings_percent")
        if savings is None:
            savings = (
                round((1 - compressed_size / original_size) * 100, 2)
                if original_size
                else 0.0
            )
        watermark = data.get("watermark") or None
        quality = data.get("quality")
        max_size = data.get("max_size")
        if quality is not None and not isinstance(quality, int):
            return jsonify({"error": "quality must be an integer"}), 400
        if max_size is not None and not isinstance(max_size, int):
            return jsonify({"error": "max_size must be an integer"}), 400

        db = get_db()
        cur = db.execute(
            """INSERT INTO compress_jobs
               (filename, original_size, compressed_size, savings_percent,
                format, watermark, quality, max_size, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                filename,
                original_size,
                compressed_size,
                savings,
                fmt,
                watermark,
                quality,
                max_size,
                datetime.now(timezone.utc).isoformat(),
            ),
        )
        db.commit()
        job = dict(
            db.execute(
                "SELECT * FROM compress_jobs WHERE id = ?", (cur.lastrowid,)
            ).fetchone()
        )
        return jsonify(job), 201

    @app.get("/api/history")
    def list_history():
        try:
            limit = int(request.args.get("limit", 50))
        except ValueError:
            return jsonify({"error": "limit must be an integer"}), 400
        limit = max(1, min(limit, 200))
        rows = get_db().execute(
            "SELECT * FROM compress_jobs ORDER BY id DESC LIMIT ?", (limit,)
        ).fetchall()
        return jsonify([dict(r) for r in rows])

    @app.get("/api/history/<int:job_id>")
    def get_history_item(job_id):
        row = get_db().execute(
            "SELECT * FROM compress_jobs WHERE id = ?", (job_id,)
        ).fetchone()
        if row is None:
            return jsonify({"error": "job not found"}), 404
        return jsonify(dict(row))

    @app.delete("/api/history/<int:job_id>")
    def delete_history_item(job_id):
        db = get_db()
        cur = db.execute("DELETE FROM compress_jobs WHERE id = ?", (job_id,))
        db.commit()
        if cur.rowcount == 0:
            return jsonify({"error": "job not found"}), 404
        return jsonify({"deleted": job_id})

    @app.delete("/api/history")
    def clear_history():
        db = get_db()
        cur = db.execute("DELETE FROM compress_jobs")
        db.commit()
        return jsonify({"deleted": cur.rowcount})

    @app.get("/api/stats")
    def stats():
        row = get_db().execute(
            """SELECT COUNT(*) AS jobs,
                      COALESCE(SUM(original_size - compressed_size), 0) AS bytes_saved,
                      COALESCE(AVG(savings_percent), 0) AS avg_savings_percent
               FROM compress_jobs"""
        ).fetchone()
        return jsonify(dict(row))

    return app


app = create_app()

if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=True)
