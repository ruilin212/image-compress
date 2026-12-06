# 图片压缩 + 水印工具

全栈版图片小工具：前端在浏览器本地压缩图片、加文字水印，后端用 Flask + SQLite 记录每次压缩任务、提供预设和历史统计。

## 功能

### 图片处理（前端，`static/`）
- 批量选择 / 拖入图片
- 压缩：画质滑块、最长边限制、输出格式（保持原格式 / JPEG / WebP / PNG）
- 水印：自定义文字、位置（四角 / 中间）、不透明度、字号
- 显示压缩前后大小和节省比例，单张下载或全部下载
- **批量队列**：处理进度条 + 每张图片的待处理 / 进行中 / 已完成状态
- **前后对比**：点击任意一张结果图，下方并排显示压缩前后的图和大小
- **预设**：头像（512px）、横幅（1920px）、网页配图（1280px + WebP）、高清原图（3000px），一键套用画质和尺寸

### 后端（`app.py` + SQLite）
- `GET /api/presets` — 预设列表；`GET /api/presets/<id>` — 单个预设
- `POST /api/compress-history` — 保存一次压缩记录（文件名、原大小、压缩后大小、节省比例由后端自动计算、格式、水印、画质、最长边）
- `GET /api/history` — 历史记录（最新在前，`?limit=` 最多 200）
- `GET /api/history/<id>`、`DELETE /api/history/<id>`、`DELETE /api/history` — 查询 / 删除 / 清空
- `GET /api/stats` — 总次数、累计节省字节数、平均节省比例
- 数据库在 `data/compress.db`（已被 `.gitignore` 忽略，不会提交）

## 项目结构

```
image-compress/
├── app.py              # Flask 后端：API + 托管前端
├── requirements.txt    # 依赖：Flask
├── static/
│   ├── index.html      # 前端页面
│   ├── app.js          # 前端逻辑（压缩、水印、队列、对比、历史）
│   └── style.css       # 样式
├── data/               # SQLite 数据库（本地，不提交）
├── tests/
│   └── test_app.py     # 后端测试（pytest）
└── README.md
```

## 运行

```bash
pip install -r requirements.txt
python app.py
# 打开 http://127.0.0.1:5000
```

数据库路径可用环境变量覆盖：`IMAGE_COMPRESS_DB=/path/to/db.sqlite python app.py`

## 测试

```bash
python -m pytest tests/ -v
# 7 个测试：首页、预设、历史增删查、参数校验、统计、清空
```

## 隐私

图片本身只在浏览器本地处理，不会上传到服务器；后端只保存压缩任务的记录（文件名和大小等），不保存图片内容。

## 作者

Terry — X: [@skyxxzam](https://x.com/skyxxzam) — skyxxzam@gmail.com
