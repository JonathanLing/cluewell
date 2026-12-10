'use strict';
/**
 * Cluewell — 本地商机卡片管理器
 * 零依赖：Node 内置 http / fs / os
 * 启动后: 界面 + REST API + API 文档
 */
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const APP_NAME = 'Cluewell';
const APP_VERSION = (() => {
  try { return require('./package.json').version; } catch (e) { return '1.1.0'; }
})();
const ROOT = __dirname;
const PUBLIC_DIR = process.env.CLUEWELL_PUBLIC || path.join(ROOT, 'public');
const LEGACY_DIR = path.join(os.homedir(), '.boon');
const DATA_DIR = process.env.CLUEWELL_HOME || process.env.BOON_HOME || path.join(os.homedir(), '.cluewell');
const DATA_FILE = path.join(DATA_DIR, 'cluewell.json');
const DEFAULT_PORT = Number(process.env.CLUEWELL_PORT || process.env.BOON_PORT || 7788);
const HOST = '127.0.0.1';
let CURRENT_PORT = DEFAULT_PORT;

/* ---------------- 存储 ---------------- */
const STATUS = {
  inbox: '待看',
  reviewing: '评估中',
  doing: '跟进中',
  done: '已落地',
  dropped: '已放弃'
};

let db = null;

function loadDB() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(DATA_FILE)) {
    try {
      db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    } catch (e) {
      const bak = DATA_FILE + '.broken-' + Date.now();
      fs.copyFileSync(DATA_FILE, bak);
      console.error('[warn] 数据文件损坏，已备份到 ' + bak);
      db = null;
    }
  }
  // 从旧版本（Boon，~/.boon）平滑迁移
  if (!db && fs.existsSync(path.join(LEGACY_DIR, 'boon.json')) && !fs.existsSync(DATA_FILE)) {
    try {
      fs.copyFileSync(path.join(LEGACY_DIR, 'boon.json'), DATA_FILE);
      db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    } catch (e) { db = null; }
  }
  if (!db) db = { version: 1, nextId: 1, cards: [] };
  if (!Array.isArray(db.cards)) db.cards = [];
  if (!db.nextId) db.nextId = db.cards.length + 1;
  if (!db.settings || typeof db.settings !== 'object') db.settings = {};
  if (!Array.isArray(db.settings.keywords)) db.settings.keywords = [];
  if (typeof db.settings.inboxDir !== 'string') db.settings.inboxDir = '';
  if (!Number.isFinite(Number(db.settings.collectDays))) db.settings.collectDays = 7;
  if (!Number.isFinite(Number(db.settings.minScore)) || Number(db.settings.minScore) < 0) db.settings.minScore = 0;
  if (!Number.isFinite(Number(db.settings.maxCards)) || Number(db.settings.maxCards) < 1) db.settings.maxCards = 8;
  if (!db.cards.length) seed();
  save();
}

function save() {
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, DATA_FILE);
}

function now() { return new Date().toISOString(); }

function newCard(input) {
  const t = now();
  const card = {
    id: db.nextId++,
    title: String(input.title || '').trim(),
    summary: String(input.summary || '').trim(),
    takeaway: String(input.takeaway || '').trim(),
    source: String(input.source || '').trim(),
    sourceUrl: String(input.sourceUrl || input.url || '').trim(),
    tags: Array.isArray(input.tags)
      ? input.tags.map((x) => String(x).trim()).filter(Boolean)
      : String(input.tags || '').split(/[,，\s]+/).map((x) => x.trim()).filter(Boolean),
    score: Number(input.score) || 0,
    status: STATUS[input.status] ? input.status : 'inbox',
    note: String(input.note || '').trim(),
    createdAt: t,
    updatedAt: t
  };
  db.cards.push(card);
  return card;
}

/** 批量写入，按 sourceUrl / title 去重；返回 { created, skipped } */
function rememberSearched(parsed) {
  const list = parsed && !Array.isArray(parsed) && Array.isArray(parsed.searched) ? parsed.searched : null;
  if (!list || !list.length) return;
  db.settings.lastSearched = {
    at: now(),
    list: list.map((x) => String(x).slice(0, 160)).filter(Boolean).slice(0, 40)
  };
}

function importList(list, limit) {
  const seenUrl = new Set(db.cards.map((c) => c.sourceUrl).filter(Boolean));
  const seenTitle = new Set(db.cards.map((c) => c.title));
  const cap = Number.isFinite(limit) ? limit : Infinity;
  let created = 0;
  let skipped = 0;
  const skippedItems = [];
  const skip = (item, why) => {
    skipped++;
    if (skippedItems.length < 60) skippedItems.push({ title: String((item && item.title) || '').slice(0, 80), why });
  };
  for (const item of list) {
    if (created >= cap) { skip(item, '超过每次最多 ' + cap + ' 条'); continue; }
    if (!item || !String(item.title || '').trim()) { skip(item, '缺 title'); continue; }
    const url = String(item.sourceUrl || item.url || '').trim();
    const title = String(item.title).trim();
    if (url && seenUrl.has(url)) { skip(item, 'sourceUrl 已在库里'); continue; }
    if (seenTitle.has(title)) { skip(item, '标题已在库里'); continue; }
    newCard(item);
    if (url) seenUrl.add(url);
    seenTitle.add(title);
    created++;
  }
  return { created, skipped, skippedItems };
}

/** 接收目录：默认 ~/.cluewell/inbox，可在设置里改成任意路径（支持 ~ 开头） */
const DEFAULT_INBOX = path.join(DATA_DIR, 'inbox');

function expandHome(p) {
  let s = String(p || '').trim();
  if (!s) return '';
  if (s === '~') return os.homedir();
  if (s.startsWith('~/')) return path.join(os.homedir(), s.slice(2));
  return s;
}

function inboxDir() {
  const custom = expandHome(db && db.settings && db.settings.inboxDir);
  return custom ? path.resolve(custom) : DEFAULT_INBOX;
}

function inboxFiles() {
  const dir = inboxDir();
  try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { return []; }
  let names = [];
  try { names = fs.readdirSync(dir); } catch (e) { return []; }
  return names
    .filter((f) => !f.startsWith('.') && !f.startsWith('error-') && !f.startsWith('receipt-') && /\.(json|txt)$/i.test(f))
    .map((f) => path.join(dir, f))
    .filter((p) => { try { return fs.statSync(p).isFile(); } catch (e) { return false; } })
    .sort();
}

/** 写回执：让投递方（本地/云端 AI）能核对到底入了几条、跳了几条 */
function writeReceipt(full, name, payload) {
  const out = path.join(path.dirname(full), 'receipt-' + name.replace(/\.(json|txt)$/i, '') + '.json');
  try {
    fs.writeFileSync(out, JSON.stringify(Object.assign({ at: now(), file: name }, payload), null, 2));
    // 回执只留最近 30 张，免得接收目录里越积越多
    try {
      const old = fs.readdirSync(path.dirname(full))
        .filter((f) => f.startsWith('receipt-') && f.endsWith('.json'))
        .map((f) => ({ f, t: fs.statSync(path.join(path.dirname(full), f)).mtimeMs }))
        .sort((a, b) => b.t - a.t)
        .slice(30);
      old.forEach((o) => { try { fs.unlinkSync(path.join(path.dirname(full), o.f)); } catch (e) {} });
    } catch (e) {}
    return path.basename(out);
  } catch (e) {
    console.error('[inbox] 回执写入失败：' + e.message);
    return '';
  }
}

/** 解析单个文件：成功 → 入库 + 删除文件 + 写回执；失败 → 改名 error-* 保留，避免反复报错 */
const parseRetry = new Map();
function ingestFile(full) {
  const name = path.basename(full);
  const reject_ = (why) => {
    const bad = path.join(path.dirname(full), 'error-' + Date.now() + '-' + name);
    try { fs.renameSync(full, bad); } catch (e) {}
    const rc = writeReceipt(full, name, { ok: false, created: 0, skipped: 0, error: why });
    console.error('[inbox] ' + name + ' 未导入：' + why + '（已改名为 ' + path.basename(bad) + '，回执 ' + rc + '）');
    return { ok: false, file: name, error: why };
  };
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(full, 'utf8'));
  } catch (e) {
    // 文件可能还在写（一次性写入大文件、或 shell 重定向）：刚改过就先不动它，交给下一次扫描
    let st = null;
    try { st = fs.statSync(full); } catch (err) {}
    const tries = (parseRetry.get(full) || 0) + 1;
    if (st && Date.now() - st.mtimeMs < 2000 && tries <= 4) {
      parseRetry.set(full, tries);
      console.warn('[inbox] ' + name + ' 可能还在写入，' + tries + ' 次后重读');
      return { ok: false, file: name, pending: true };
    }
    parseRetry.delete(full);
    return reject_('JSON 解析失败：' + e.message);
  }
  parseRetry.delete(full);
  const list = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.cards) ? parsed.cards : null);
  if (!list) return reject_('需要是卡片数组，或 {"cards":[...]}');
  if (!list.length) return reject_('cards 是空的');
  const limit = Math.min(60, Math.max(1, Math.round(Number(db.settings.maxCards) || 8)));
  rememberSearched(parsed);
  const { created, skipped, skippedItems } = importList(list, limit);
  db.lastIntake = { at: now(), file: name, created, skipped };
  save();
  const rc = writeReceipt(full, name, {
    ok: true,
    total: list.length,
    created,
    skipped,
    skippedItems,
    searched: (parsed && !Array.isArray(parsed) && Array.isArray(parsed.searched))
      ? parsed.searched.map((x) => String(x).slice(0, 160)).filter(Boolean).slice(0, 40)
      : null
  });
  try { fs.unlinkSync(full); } catch (e) { console.error('[inbox] 删除失败 ' + name + '：' + e.message); }
  console.log('[inbox] ' + name + ' → 新增 ' + created + '，跳过 ' + skipped + '，文件已删除，回执 ' + rc);
  return { ok: true, file: name, created, skipped, receipt: rc };
}

/** 扫一遍接收目录；启动时先跑，之后定时跑 */
function scanInbox() {
  const files = inboxFiles();
  const out = [];
  for (const f of files) out.push(ingestFile(f));
  return out;
}

/** 监听接收目录：丢文件进来即时处理，另有 4 秒兜底轮询 */
const watchState = { dir: '', watcher: null, timer: null };

function stopWatch() {
  if (watchState.watcher) { try { watchState.watcher.close(); } catch (e) {} watchState.watcher = null; }
  if (watchState.timer) { clearInterval(watchState.timer); watchState.timer = null; }
}

function watchInbox() {
  stopWatch();
  const dir = inboxDir();
  try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { console.error('[inbox] 无法创建 ' + dir + '：' + e.message); }
  const pending = new Set();
  // 等文件大小和修改时间都稳定下来再读，避免读到写了一半的 JSON
  const settle = (full, cb, n) => {
    let a = null, b = null;
    try { a = fs.statSync(full); } catch (e) { return cb(); }
    setTimeout(() => {
      try { b = fs.statSync(full); } catch (e) { return cb(); }
      const same = a.size === b.size && a.mtimeMs === b.mtimeMs;
      if (same || (n || 0) >= 6) return cb();
      settle(full, cb, (n || 0) + 1);
    }, 250);
  };
  const tick = () => {
    for (const full of inboxFiles()) {
      if (pending.has(full)) continue;
      pending.add(full);
      settle(full, () => {
        try { if (fs.existsSync(full)) ingestFile(full); } catch (e) { console.error('[inbox] ' + e.message); }
        pending.delete(full);
      }, 0);
    }
  };
  scanInbox();
  watchState.dir = dir;
  watchState.timer = setInterval(tick, 4000);
  try { watchState.watcher = fs.watch(dir, () => setTimeout(tick, 200)); } catch (e) {}
}

function seed() {
  const rows = [
    ['把 Notion 模板做成一次性付费的静态站', '作者没用 Gumroad，自己用 Astro 搭了个纯静态商店，支付直接挂 Stripe Payment Link，服务器成本为 0，第一个月卖了 60 份。', '模板类产品不需要账号体系。静态站 + 支付链接就能收钱，是单人能跑通的最短路径。', 'r/SideProject', '内容,副业', 1240, 'inbox'],
    ['给独立开发者做「落地页文案」生成器', '把 200 个高转化落地页拆成「标题—社会证明—CTA」，用户填行业就出 3 版文案，按次收费 9 元。', '卖的其实不是 AI，是经过验证的文案结构。单价低、决策快，可以给更贵的服务引流。', 'r/SaaS', 'AI,SaaS', 880, 'reviewing'],
    ['把社区高赞回答整理成本地化 Newsletter', '有人专门翻译整理国外论坛的高赞经验帖，做成每周一封邮件，年费 199，靠 400 个订阅做到月入六千。', '信息差本身就是产品。搬运不丢人，门槛是持续筛选的眼光。', 'r/Entrepreneur', '内容,副业', 2100, 'inbox'],
    ['宠物殡葬的预约与纪念页 SaaS', '一位开发者给 300 多家宠物殡葬机构做预约系统，每家 79 美元/月，行业里几乎没有像样的软件。', '越冷门、越「不吉利」的行业，竞争越少、付费意愿越强。', 'r/smallbusiness', 'SaaS,实体', 1560, 'doing'],
    ['Excel 一键变 API，卖给不想改流程的小公司', '上传表格自动发布成 REST 接口，小公司用它替代自建后台。定价 29 美元/月。', '存量数据都在 Excel 里，「不用改变工作方式」是最好的卖点。', 'r/SaaS', '工具,SaaS', 970, 'inbox'],
    ['摄影师的客户选片与修图确认工具', '上传样片 → 客户打星 → 自动生成修图清单，取代微信群发压缩包再手动数星星。', '垂直工作流里「最后一步的确认」往往没人做。', 'r/SideProject', '工具,副业', 720, 'reviewing'],
    ['AI 面试陪练，按次付费 19.9', '模拟面试官逐句追问，结束后给表达、逻辑、岗位匹配三个维度打分，不做订阅。', '求职有明显的时间脉冲，按次付费的转化率更高。', 'r/SideProject', 'AI,副业', 1830, 'inbox'],
    ['二手乐器鉴定 + 寄卖的中间平台', '高单价品类买家不敢下手，平台出鉴定报告并承担寄卖，抽 12% 佣金。', '高单价 + 信息不对称的品类，鉴定能力本身就是护城河。', 'r/smallbusiness', '实体', 640, 'dropped'],
    ['给小店做扫码点单模板，一套 399', '不卖订阅，一次性交付小程序换皮模板含一年维护，一个县城跑了 40 家店。', '下沉市场对「订阅」没概念，一次性买断回款更快。', 'r/Entrepreneur', '本地生活,工具', 1120, 'doing'],
    ['课程表拍照变日历订阅', '拍课表 OCR 后生成 ics 日历订阅，学生端免费，考研机构按人头买断定制版。', 'C 端免费涨量、B 端买断收钱，是学生产品最常见的活法。', 'r/InternetIsBeautiful', '工具,内容', 3400, 'inbox'],
    ['独立开发者的「弃坑项目」收购站', '收购做了一半就放弃的项目，保留域名权重和代码重新上架，平均 3 个月回本。', '失败项目里有现成的域名权重和 SEO 沉淀，比从零做便宜太多。', 'r/SideProject', 'SaaS,副业', 1490, 'reviewing'],
    ['健身房私教排班与课时对账', '解决私教课时算错、月底扯皮，排班表 + 课时流水 + 提成自动算，单店 199/月。', '凡是涉及「钱算不清」的环节，老板都愿意付钱。', 'r/smallbusiness', '本地生活,工具', 830, 'inbox']
  ];
  for (const r of rows) {
    newCard({
      title: r[0], summary: r[1], takeaway: r[2], source: r[3],
      sourceUrl: 'https://www.reddit.com/' + r[3],
      tags: r[4], score: r[5], status: r[6]
    });
  }
}

/* ---------------- HTTP 工具 ---------------- */
function sendJSON(res, code, data) {
  const body = JSON.stringify(data, null, 2);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 8 * 1024 * 1024) { reject(new Error('请求体超过 8MB')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw.trim()) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (e) { reject(new Error('JSON 格式不正确')); }
    });
    req.on('error', reject);
  });
}

/* ---------------- API ---------------- */
const routes = [];
function route(method, pattern, handler) {
  const keys = [];
  const regex = new RegExp('^' + pattern.replace(/:[A-Za-z]+/g, (m) => {
    keys.push(m.slice(1));
    return '([^/]+)';
  }) + '$');
  routes.push({ method, regex, keys, handler });
}

route('GET', '/api/health', (req, res) => {
  sendJSON(res, 200, {
    ok: true, app: APP_NAME, version: APP_VERSION, cards: db.cards.length,
    dataFile: DATA_FILE, inboxDir: inboxDir(), inboxPending: inboxFiles().length,
    lastIntake: db.lastIntake || null
  });
});

route('GET', '/api/inbox', (req, res) => {
  sendJSON(res, 200, {
    ok: true,
    dir: inboxDir(),
    accepts: ['.json', '.txt'],
    pending: inboxFiles().map((p) => path.basename(p)),
    lastIntake: db.lastIntake || null,
    note: '把 JSON 放进这个目录，Cluewell 启动时和运行中都会读走入库，处理成功即删除文件；解析失败的会改名成 error-* 留在原目录。'
  });
});

route('GET', '/api/stats', (req, res) => {
  const byStatus = {};
  Object.keys(STATUS).forEach((k) => { byStatus[k] = 0; });
  const tags = {};
  db.cards.forEach((c) => {
    byStatus[c.status] = (byStatus[c.status] || 0) + 1;
    c.tags.forEach((t) => { tags[t] = (tags[t] || 0) + 1; });
  });
  sendJSON(res, 200, { ok: true, total: db.cards.length, byStatus, tags });
});

route('GET', '/api/cards', (req, res, ctx) => {
  const q = (ctx.query.get('q') || '').trim().toLowerCase();
  const tag = ctx.query.get('tag') || '';
  const status = ctx.query.get('status') || '';
  const sourceUrl = (ctx.query.get('sourceUrl') || '').trim();
  let list = db.cards.slice().sort((a, b) => b.id - a.id);
  if (status) list = list.filter((c) => c.status === status);
  if (tag) list = list.filter((c) => c.tags.includes(tag));
  if (sourceUrl) list = list.filter((c) => c.sourceUrl === sourceUrl);
  if (q) {
    list = list.filter((c) =>
      (c.title + c.summary + c.takeaway + c.source + c.note + c.tags.join(' ')).toLowerCase().includes(q));
  }
  sendJSON(res, 200, { ok: true, count: list.length, cards: list });
});

route('GET', '/api/cards/:id', (req, res, ctx) => {
  const c = db.cards.find((x) => String(x.id) === String(ctx.params.id));
  if (!c) return sendJSON(res, 404, { ok: false, error: '卡片不存在' });
  sendJSON(res, 200, { ok: true, card: c });
});

route('POST', '/api/cards', (req, res, ctx) => {
  const body = ctx.body;
  if (Array.isArray(body)) {
    const created = [];
    for (const item of body) {
      if (!item || !String(item.title || '').trim()) continue;
      created.push(newCard(item));
    }
    save();
    return sendJSON(res, 201, { ok: true, created: created.length, cards: created });
  }
  if (!String(body.title || '').trim()) return sendJSON(res, 400, { ok: false, error: 'title 不能为空' });
  const card = newCard(body);
  save();
  sendJSON(res, 201, { ok: true, card });
});

route('PATCH', '/api/cards/:id', (req, res, ctx) => {
  const c = db.cards.find((x) => String(x.id) === String(ctx.params.id));
  if (!c) return sendJSON(res, 404, { ok: false, error: '卡片不存在' });
  const b = ctx.body;
  ['title', 'summary', 'takeaway', 'source', 'sourceUrl', 'note'].forEach((k) => {
    if (b[k] !== undefined) c[k] = String(b[k]).trim();
  });
  if (b.tags !== undefined) {
    c.tags = Array.isArray(b.tags)
      ? b.tags.map((x) => String(x).trim()).filter(Boolean)
      : String(b.tags).split(/[,，\s]+/).map((x) => x.trim()).filter(Boolean);
  }
  if (b.score !== undefined) c.score = Number(b.score) || 0;
  if (b.status !== undefined) {
    if (!STATUS[b.status]) return sendJSON(res, 400, { ok: false, error: 'status 只能是 ' + Object.keys(STATUS).join('/') });
    c.status = b.status;
  }
  c.updatedAt = now();
  save();
  sendJSON(res, 200, { ok: true, card: c });
});

route('DELETE', '/api/cards/:id', (req, res, ctx) => {
  const i = db.cards.findIndex((x) => String(x.id) === String(ctx.params.id));
  if (i < 0) return sendJSON(res, 404, { ok: false, error: '卡片不存在' });
  const [removed] = db.cards.splice(i, 1);
  save();
  sendJSON(res, 200, { ok: true, deleted: removed.id });
});

/** 批量删除：body { ids: [1,2,3] } 或 { status: 'dropped' }（按状态整批清） */
route('POST', '/api/cards/batch-delete', (req, res, ctx) => {
  const b = ctx.body || {};
  const ids = Array.isArray(b.ids) ? b.ids.map(String) : [];
  const status = String(b.status || '');
  if (!ids.length && !status) return sendJSON(res, 400, { ok: false, error: '需要 ids 数组，或 status' });
  if (status && !STATUS[status]) return sendJSON(res, 400, { ok: false, error: 'status 只能是 ' + Object.keys(STATUS).join('/') });
  const want = new Set(ids);
  const before = db.cards.length;
  const removed = [];
  db.cards = db.cards.filter((c) => {
    const hit = status ? c.status === status : want.has(String(c.id));
    if (hit) removed.push(c.id);
    return !hit;
  });
  if (!removed.length) return sendJSON(res, 200, { ok: true, deleted: 0, ids: [], remaining: before });
  save();
  sendJSON(res, 200, { ok: true, deleted: removed.length, ids: removed, remaining: db.cards.length });
});

route('GET', '/api/tags', (req, res) => {
  const set = {};
  db.cards.forEach((c) => c.tags.forEach((t) => { set[t] = (set[t] || 0) + 1; }));
  sendJSON(res, 200, { ok: true, tags: Object.keys(set).map((t) => ({ tag: t, count: set[t] })) });
});

route('GET', '/api/statuses', (req, res) => {
  sendJSON(res, 200, { ok: true, statuses: STATUS });
});

function settingsPayload() {
  return {
    inboxDir: inboxDir(),
    inboxCustom: db.settings.inboxDir || '',
    defaultInbox: DEFAULT_INBOX,
    keywords: db.settings.keywords || [],
    collectDays: Number(db.settings.collectDays) || 7,
    minScore: Number(db.settings.minScore) || 0,
    maxCards: Number(db.settings.maxCards) || 8
  };
}

route('GET', '/api/settings', (req, res) => {
  sendJSON(res, 200, Object.assign({ ok: true }, settingsPayload()));
});

/** 设置：接收目录、关注关键词（AI 抓取提示词会用） */
route('PATCH', '/api/settings', (req, res, ctx) => {
  const b = ctx.body || {};
  let dirChanged = false;
  if (b.inboxDir !== undefined) {
    const raw = String(b.inboxDir || '').trim();
    const target = raw ? path.resolve(expandHome(raw)) : DEFAULT_INBOX;
    try {
      fs.mkdirSync(target, { recursive: true });
      fs.accessSync(target, fs.constants.W_OK);
    } catch (e) {
      return sendJSON(res, 400, { ok: false, error: '这个目录用不了：' + e.message });
    }
    if (target !== inboxDir()) dirChanged = true;
    db.settings.inboxDir = raw ? target : '';
  }
  if (b.keywords !== undefined) {
    const list = Array.isArray(b.keywords) ? b.keywords : String(b.keywords || '').split(/[,，\n]+/);
    db.settings.keywords = list.map((k) => String(k).trim()).filter(Boolean).slice(0, 30);
  }
  if (b.collectDays !== undefined) {
    const n = Math.round(Number(b.collectDays));
    db.settings.collectDays = Number.isFinite(n) ? Math.min(365, Math.max(1, n)) : 7;
  }
  if (b.minScore !== undefined) {
    const n = Math.round(Number(b.minScore));
    db.settings.minScore = Number.isFinite(n) ? Math.max(0, n) : 0;
  }
  if (b.maxCards !== undefined) {
    const n = Math.round(Number(b.maxCards));
    db.settings.maxCards = Number.isFinite(n) ? Math.min(60, Math.max(1, n)) : 8;
  }
  save();
  if (dirChanged) watchInbox();   // 换目录后立刻重新监听，并把新目录里已有的文件收掉
  sendJSON(res, 200, Object.assign({ ok: true, dirChanged }, settingsPayload()));
});

route('GET', '/api/export', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Disposition': 'attachment; filename="cluewell-cards.json"'
  });
  res.end(JSON.stringify({ exportedAt: now(), cards: db.cards }, null, 2));
});

route('POST', '/api/import', (req, res, ctx) => {
  const body = Array.isArray(ctx.body) ? { cards: ctx.body } : (ctx.body || {});
  const list = Array.isArray(body.cards) ? body.cards : [];
  if (!list.length) return sendJSON(res, 400, { ok: false, error: '没有可导入的卡片' });
  const dedupe = body.dedupe !== false; // 默认去重，定时任务可反复跑
  rememberSearched(ctx.body);
  const { created, skipped } = dedupe ? importList(list) : { created: list.filter((i) => i && String(i.title || '').trim()).map((i) => newCard(i)).length, skipped: 0 };
  save();
  sendJSON(res, 200, { ok: true, imported: created, skipped, total: db.cards.length });
});

route('GET', '/api/guide', (req, res) => {
  const tags = {};
  db.cards.forEach((c) => c.tags.forEach((t) => { tags[t] = (tags[t] || 0) + 1; }));
  sendJSON(res, 200, {
    ok: true,
    app: APP_NAME,
    version: APP_VERSION,
    base: 'http://127.0.0.1:' + CURRENT_PORT,
    cards: db.cards.length,
    inbox: inboxDir(),
    keywords: (db.settings && db.settings.keywords) || [],
    collectDays: Number(db.settings.collectDays) || 7,
    minScore: Number(db.settings.minScore) || 0,
    maxCards: Number(db.settings.maxCards) || 8,
    lastSearched: (db.settings && db.settings.lastSearched) || null,
    statuses: STATUS,
    tags: Object.keys(tags),
    fields: {
      title: '必填，一句话说清这个商机，25 字以内',
      summary: '原始讨论的内容与结果，80-140 字',
      source: '帖子所在的版块或站点，如 r/webdev',
      sourceUrl: '原帖完整链接，用于去重',
      tags: '2-3 个标签，优先复用 tags 列表里已有的',
      score: '热度，填 upvotes 数',
      status: '默认 inbox',
      note: '你的备注，可留空'
    },
    endpoints: [
      { method: 'GET', path: '/api/cards', desc: '查已有卡片，可用 q / status / tag / sourceUrl 过滤' },
      { method: 'POST', path: '/api/import', desc: '批量写入，默认按 sourceUrl 与 title 去重' },
      { method: 'POST', path: '/api/cards', desc: '写入单条' },
      { method: 'PATCH', path: '/api/cards/:id', desc: '改状态或备注' },
      { method: 'POST', path: '/api/cards/batch-delete', desc: '批量删除，body 传 ids 数组或 status' },
      { method: 'GET', path: '/api/inbox', desc: '看接收目录在哪、有没有待处理的文件' },
      { method: 'GET', path: '/api/settings', desc: '接收目录与关注关键词' },
      { method: 'GET', path: '/api/export', desc: '导出全部' }
    ]
  });
});

/* ---------------- 静态文件 ---------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function serveStatic(res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' ) rel = '/index.html';
  if (rel === '/docs' || rel === '/docs/') rel = '/docs.html';
  if (rel === '/collect' || rel === '/collect/') rel = '/collect.html';
  if (rel === '/about' || rel === '/about/') rel = '/about.html';
  const filePath = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end('forbidden'); }
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('404 not found'); }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    res.end(data);
  });
}

/* ---------------- 启动 ---------------- */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    });
    return res.end();
  }

  if (!url.pathname.startsWith('/api/')) return serveStatic(res, url.pathname);

  for (const r of routes) {
    if (r.method !== req.method) continue;
    const m = r.regex.exec(url.pathname);
    if (!m) continue;
    const params = {};
    r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
    let body = {};
    if (req.method === 'POST' || req.method === 'PATCH' || req.method === 'PUT') {
      try { body = await readBody(req); } catch (e) { return sendJSON(res, 400, { ok: false, error: e.message }); }
    }
    try {
      r.handler(req, res, { params, body, query: url.searchParams });
    } catch (e) {
      console.error(e);
      if (!res.headersSent) sendJSON(res, 500, { ok: false, error: '服务器错误' });
    }
    return;
  }
  sendJSON(res, 404, { ok: false, error: '接口不存在，见 /docs' });
});

function bind(server, port, attempt = 0) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.removeListener('error', onError);
      if (err.code === 'EADDRINUSE' && attempt < 20) {
        resolve(bind(server, port + 1, attempt + 1));
      } else {
        reject(err);
      }
    };
    server.once('error', onError);
    server.listen(port, HOST, () => {
      server.removeListener('error', onError);
      resolve(port);
    });
  });
}

function openBrowser(url) {
  const open = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start ""' : 'xdg-open';
  try { require('node:child_process').exec(open + ' ' + url); } catch (e) {}
}

function banner(port) {
  const base = 'http://' + HOST + ':' + port;
  console.log('');
  console.log('  ' + APP_NAME + ' v' + APP_VERSION + ' 已启动');
  console.log('  ────────────────────────────────────────');
  console.log('  界面    ' + base + '/');
  console.log('  API     ' + base + '/api');
  console.log('  文档    ' + base + '/docs');
  console.log('  数据    ' + DATA_FILE);
  console.log('  接收目录 ' + inboxDir() + '  （放 JSON 进去，读走即删）');
  if (db.lastIntake) {
    console.log('  上次接收 ' + db.lastIntake.file + ' → 新增 ' + db.lastIntake.created + '，跳过 ' + db.lastIntake.skipped);
  }
  console.log('  ────────────────────────────────────────');
  console.log('  按 Ctrl+C 停止');
  console.log('');
}

/** 启动 HTTP 服务，返回 { server, port, dataFile, url } */
async function start(port = DEFAULT_PORT, options = {}) {
  loadDB();
  watchInbox();               // 启动先扫一遍接收目录，之后持续监听
  const port2 = await bind(server, port);
  CURRENT_PORT = port2;
  const url = 'http://' + HOST + ':' + port2;
  if (options.quiet !== true) banner(port2);
  if (options.open) openBrowser(url);
  return { server, port: port2, dataFile: DATA_FILE, inboxDir: inboxDir(), url };
}

module.exports = { start, loadDB, save, STATUS, DATA_FILE, DEFAULT_INBOX, inboxDir, PUBLIC_DIR };

if (require.main === module) {
  const startPort = Number(process.env.CLUEWELL_PORT || 7788);
  start(startPort, { open: process.argv.includes('--open') });
  process.on('SIGINT', () => { save(); console.log('\n已保存，再见。'); process.exit(0); });
}
