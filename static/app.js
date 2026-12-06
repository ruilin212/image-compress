// 图片压缩 + 水印工具 — 前端
// 图片处理全在浏览器本地完成（Canvas），不上传图片本身。
// 压缩完成后，把任务记录（文件名、原大小、压缩后大小、节省比例、
// 格式、水印、画质）发给后端 /api/compress-history，存进 SQLite。
const drop = document.getElementById('drop');
const fileInput = document.getElementById('fileInput');
const quality = document.getElementById('quality');
const qualityVal = document.getElementById('qualityVal');
const wmOpacity = document.getElementById('wmOpacity');
const wmOpacityVal = document.getElementById('wmOpacityVal');
const processBtn = document.getElementById('processBtn');
const downloadAllBtn = document.getElementById('downloadAllBtn');
const resultsEl = document.getElementById('results');
const resultCard = document.getElementById('resultCard');
const presetSel = document.getElementById('preset');
const progressWrap = document.getElementById('progressWrap');
const progressBar = document.getElementById('progressBar');
const queueEl = document.getElementById('queue');
const compareEl = document.getElementById('compare');
const historyEl = document.getElementById('history');
const historyStats = document.getElementById('historyStats');
const historyNote = document.getElementById('historyNote');
let files = [];
let outputs = [];
let presets = [];

quality.oninput = () => qualityVal.textContent = quality.value;
wmOpacity.oninput = () => wmOpacityVal.textContent = wmOpacity.value + '%';
drop.onclick = () => fileInput.click();
drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
drop.ondragleave = () => drop.classList.remove('over');
drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); addFiles(e.dataTransfer.files); };
fileInput.onchange = () => addFiles(fileInput.files);

function addFiles(list) {
  files = [...files, ...[...list].filter(f => f.type.startsWith('image/'))];
  drop.textContent = `已选 ${files.length} 张图片，点击可继续添加`;
  processBtn.disabled = files.length === 0;
  renderQueue();
}

function renderQueue(doneCount = 0, activeIdx = -1) {
  queueEl.innerHTML = files.map((f, i) => {
    const cls = i < doneCount ? 'done' : (i === activeIdx ? 'active' : '');
    const mark = i < doneCount ? '✓ ' : (i === activeIdx ? '▶ ' : '· ');
    return `<div class="${cls}">${mark}${escapeHtml(f.name)}</div>`;
  }).join('');
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fmt(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1024 / 1024).toFixed(2) + ' MB';
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

async function processOne(file) {
  const img = await loadImage(file);
  const maxSize = parseInt(document.getElementById('maxSize').value) || 1920;
  let w = img.naturalWidth, h = img.naturalHeight;
  const scale = Math.min(1, maxSize / Math.max(w, h));
  w = Math.round(w * scale); h = Math.round(h * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, w, h);

  const wmText = document.getElementById('wmText').value.trim();
  if (wmText) {
    const size = parseInt(document.getElementById('wmSize').value) || 32;
    const pos = document.getElementById('wmPos').value;
    const opacity = (parseInt(wmOpacity.value) || 60) / 100;
    ctx.font = `bold ${size}px sans-serif`;
    ctx.fillStyle = `rgba(255,255,255,${opacity})`;
    ctx.strokeStyle = `rgba(0,0,0,${opacity * 0.6})`;
    ctx.lineWidth = Math.max(2, size / 12);
    const tw = ctx.measureText(wmText).width;
    const pad = 16;
    let x = w - tw - pad, y = h - pad;
    if (pos === 'bl') { x = pad; y = h - pad; }
    if (pos === 'tr') { x = w - tw - pad; y = pad + size; }
    if (pos === 'tl') { x = pad; y = pad + size; }
    if (pos === 'center') { x = (w - tw) / 2; y = (h + size) / 2; }
    ctx.strokeText(wmText, x, y);
    ctx.fillText(wmText, x, y);
  }

  const formatSel = document.getElementById('format').value;
  let mime = formatSel === 'auto' ? file.type : formatSel;
  if (!['image/jpeg', 'image/webp', 'image/png'].includes(mime)) mime = 'image/jpeg';
  const q = (parseInt(quality.value) || 80) / 100;
  const blob = await new Promise(res => canvas.toBlob(res, mime, q));
  const ext = mime.split('/')[1].replace('jpeg', 'jpg');
  const base = file.name.replace(/\.[^.]+$/, '');
  return {
    name: `${base}-compressed.${ext}`,
    blob,
    url: URL.createObjectURL(blob),
    origSize: file.size,
    newSize: blob.size,
    preview: URL.createObjectURL(blob),
    origUrl: URL.createObjectURL(file),
    mime,
    watermark: wmText || null,
  };
}

// ---- 后端 API（不可用时静默降级，压缩功能不受影响） ----
async function saveHistory(out) {
  try {
    await fetch('/api/compress-history', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filename: out.name,
        original_size: out.origSize,
        compressed_size: out.newSize,
        format: out.mime,
        watermark: out.watermark,
        quality: parseInt(quality.value) || 80,
        max_size: parseInt(document.getElementById('maxSize').value) || 1920,
      }),
    });
  } catch (e) { /* 后端不可用时忽略 */ }
}

async function loadPresets() {
  try {
    const res = await fetch('/api/presets');
    if (!res.ok) return;
    presets = await res.json();
    presets.forEach(p => {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = `${p.name}（${p.max_size}px · 画质 ${p.quality}）`;
      presetSel.appendChild(opt);
    });
  } catch (e) { /* 静态托管时无后端，预设不可用 */ }
}

presetSel.onchange = () => {
  const p = presets.find(x => x.id === presetSel.value);
  if (!p) return;
  quality.value = p.quality;
  qualityVal.textContent = p.quality;
  document.getElementById('maxSize').value = p.max_size;
  document.getElementById('format').value = p.format;
};

async function loadHistory() {
  try {
    const [hRes, sRes] = await Promise.all([fetch('/api/history?limit=50'), fetch('/api/stats')]);
    if (!hRes.ok) throw new Error('history unavailable');
    const rows = await hRes.json();
    const stats = await sRes.json();
    historyNote.textContent = '';
    historyStats.textContent = `共 ${stats.jobs} 次 · 累计节省 ${fmt(stats.bytes_saved)} · 平均省 ${Number(stats.avg_savings_percent).toFixed(1)}%`;
    if (!rows.length) { historyEl.innerHTML = '<p class="note">暂无记录，压缩一张图片后这里会出现记录。</p>'; return; }
    historyEl.innerHTML = '<table class="history"><thead><tr><th>文件名</th><th>原大小</th><th>压缩后</th><th>节省</th><th>格式</th><th>水印</th><th>时间</th><th></th></tr></thead><tbody>' +
      rows.map(r => `<tr><td>${escapeHtml(r.filename)}</td><td>${fmt(r.original_size)}</td><td>${fmt(r.compressed_size)}</td><td class="save">${Number(r.savings_percent).toFixed(1)}%</td><td>${escapeHtml(r.format.replace('image/', ''))}</td><td>${r.watermark ? escapeHtml(r.watermark) : '—'}</td><td>${new Date(r.created_at).toLocaleString()}</td><td><button data-del="${r.id}" class="secondary" style="padding:4px 10px">删除</button></td></tr>`).join('') +
      '</tbody></table>';
    historyEl.querySelectorAll('[data-del]').forEach(btn => {
      btn.onclick = async () => {
        await fetch(`/api/history/${btn.dataset.del}`, { method: 'DELETE' });
        loadHistory();
      };
    });
  } catch (e) {
    historyEl.innerHTML = '<p class="note">后端不可用，历史记录无法加载（直接打开静态文件时是正常的）。</p>';
  }
}

document.getElementById('refreshHistoryBtn').onclick = loadHistory;
document.getElementById('clearHistoryBtn').onclick = async () => {
  if (!confirm('确定清空全部压缩历史吗？')) return;
  try { await fetch('/api/history', { method: 'DELETE' }); } catch (e) {}
  loadHistory();
};

function showCompare(out) {
  document.getElementById('compareBefore').src = out.origUrl;
  document.getElementById('compareAfter').src = out.preview;
  document.getElementById('compareBeforeCap').textContent = `压缩前 ${fmt(out.origSize)}`;
  document.getElementById('compareAfterCap').textContent = `压缩后 ${fmt(out.newSize)}`;
  compareEl.hidden = false;
  compareEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

processBtn.onclick = async () => {
  processBtn.disabled = true;
  processBtn.textContent = '处理中…';
  progressWrap.hidden = false;
  outputs = [];
  resultsEl.innerHTML = '';
  compareEl.hidden = true;
  resultCard.hidden = false;
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    renderQueue(i, i);
    progressBar.style.width = `${Math.round((i / files.length) * 100)}%`;
    try {
      const out = await processOne(file);
      outputs.push(out);
      await saveHistory(out);
      const saved = Math.max(0, Math.round((1 - out.newSize / out.origSize) * 100));
      const div = document.createElement('div');
      div.className = 'item';
      div.innerHTML = `<img src="${out.preview}" alt="" style="cursor:pointer" title="点击前后对比">
        <div class="meta"><strong>${escapeHtml(out.name)}</strong><br>
        <small>${fmt(out.origSize)} → ${fmt(out.newSize)} <span class="save">省 ${saved}%</span></small></div>`;
      div.querySelector('img').onclick = () => showCompare(out);
      const btn = document.createElement('button');
      btn.textContent = '下载';
      btn.onclick = () => { const a = document.createElement('a'); a.href = out.url; a.download = out.name; a.click(); };
      div.appendChild(btn);
      resultsEl.appendChild(div);
    } catch (e) {
      const div = document.createElement('div');
      div.className = 'item';
      div.textContent = `${file.name} 处理失败`;
      resultsEl.appendChild(div);
    }
    renderQueue(i + 1, -1);
    progressBar.style.width = `${Math.round(((i + 1) / files.length) * 100)}%`;
  }
  downloadAllBtn.disabled = outputs.length === 0;
  processBtn.disabled = false;
  processBtn.textContent = '开始压缩';
  loadHistory();
};

downloadAllBtn.onclick = () => {
  outputs.forEach((out, i) => setTimeout(() => {
    const a = document.createElement('a'); a.href = out.url; a.download = out.name; a.click();
  }, i * 300));
};

loadPresets();
loadHistory();
