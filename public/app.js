// ============ 状态 ============
var STATUS = {
  inbox:     { label: '待看',   color: '#475569', bg: '#f1f5f9', stripe: '#cbd5e1' },
  reviewing: { label: '评估中', color: '#b45309', bg: '#fef3c7', stripe: '#f59e0b' },
  doing:     { label: '跟进中', color: '#1d4ed8', bg: '#dbeafe', stripe: '#2563eb' },
  done:      { label: '已落地', color: '#15803d', bg: '#dcfce7', stripe: '#16a34a' },
  dropped:   { label: '已放弃', color: '#6b7280', bg: '#f3f4f6', stripe: '#d1d5db' }
};

var TAG_COLORS = {
  '工具': ['#eef2ff', '#4f46e5'],
  '副业': ['#fff7ed', '#c2410c'],
  'SaaS': ['#ecfdf5', '#047857'],
  '内容': ['#fdf2f8', '#be185d'],
  '实体': ['#f5f3ff', '#6d28d9'],
  'AI':   ['#eff6ff', '#1d4ed8'],
  '本地生活': ['#f7fee7', '#4d7c0f']
};

var state = {
  cards: [],
  stats: { total: 0, byStatus: {}, tags: {} },
  q: '',
  status: '',
  tag: '',
  sort: 'new',
  detail: null,
  selected: {},
  settings: { inboxDir: '', keywords: [] },
  loading: true
};

// ============ 工具 ============
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function api(method, url, body) {
  var opt = { method: method, headers: {} };
  if (body !== undefined) {
    opt.headers['Content-Type'] = 'application/json';
    opt.body = JSON.stringify(body);
  }
  return fetch(url, opt).then(function (r) {
    return r.json().catch(function () { return {}; }).then(function (d) {
      if (!r.ok) throw new Error(d.error || ('请求失败 ' + r.status));
      return d;
    });
  });
}
function toast(msg, isErr) {
  var el = document.getElementById('toast');
  el.textContent = msg;
  el.className = isErr ? 'show err' : 'show';
  clearTimeout(toast._t);
  toast._t = setTimeout(function () { el.className = ''; }, 2400);
}
function tagStyle(t) {
  var c = TAG_COLORS[t] || ['#f4f4f5', '#52525b'];
  return 'background:' + c[0] + ';color:' + c[1];
}
function fmtScore(n) {
  return n >= 1000 ? (n / 1000).toFixed(1).replace('.0', '') + 'k' : String(n || 0);
}
function fmtDate(s) {
  if (!s) return '';
  return String(s).slice(0, 10);
}

// ============ 加载 ============
function load() {
  var qs = [];
  if (state.q) qs.push('q=' + encodeURIComponent(state.q));
  if (state.status) qs.push('status=' + state.status);
  if (state.tag) qs.push('tag=' + encodeURIComponent(state.tag));
  var url = '/api/cards' + (qs.length ? '?' + qs.join('&') : '');
  return Promise.all([
    api('GET', url),
    api('GET', '/api/stats'),
    api('GET', '/api/health'),
    api('GET', '/api/settings')
  ]).then(function (res) {
    state.cards = res[0].cards || [];
    state.stats = res[1];
    state.settings = res[3] || state.settings;
    state.loading = false;
    // 选择只保留当前列表里还在的卡片，避免误删被筛掉的
    var alive = {};
    state.cards.forEach(function (c) { alive[String(c.id)] = 1; });
    Object.keys(state.selected).forEach(function (id) { if (!alive[id]) delete state.selected[id]; });
    state.inbox = res[2].inboxDir || '';
    var base = 'http://' + location.host;
    document.getElementById('apiBase').textContent = base + '/api';
    document.getElementById('dataPath').textContent = res[2].inboxDir || res[2].dataFile || '';
    document.getElementById('dataPath').title = (res[2].inboxDir || '') + (res[2].lastIntake ? '  ·  上次接收 ' + res[2].lastIntake.file + ' +' + res[2].lastIntake.created : '');
    render();
    openFromHash();
  }).catch(function (e) {
    state.loading = false;
    toast(e.message, true);
    render();
  });
}

// ============ 左侧栏 ============
function renderSide() {
  var st = state.stats;
  var rows = [{ k: '', label: '全部', n: st.total }];
  Object.keys(STATUS).forEach(function (k) {
    rows.push({ k: k, label: STATUS[k].label, n: st.byStatus[k] || 0 });
  });
  var statusHTML = rows.map(function (c) {
    return '<button class="srow' + (state.status === c.k ? ' on' : '') + '" data-action="status" data-status="' + c.k + '">' +
      '<span>' + c.label + '</span><b>' + c.n + '</b></button>';
  }).join('');

  var tagKeys = Object.keys(st.tags || {}).sort(function (a, b) { return st.tags[b] - st.tags[a]; }).slice(0, 14);
  var tagsHTML = tagKeys.length
    ? tagKeys.map(function (t) {
        return '<button class="chip' + (state.tag === t ? ' on' : '') + '" data-action="tag" data-tag="' + esc(t) + '" style="font-size:12.5px;padding:3px 9px">' +
          '<span>' + esc(t) + '</span><span class="n">' + st.tags[t] + '</span></button>';
      }).join('')
    : '<span class="tags-empty">还没有标签</span>';

  var kws = state.settings.keywords || [];
  var kwHTML = kws.length
    ? kws.map(function (k) {
        return '<span class="kw">' + esc(k) + '<i data-action="kw-del" data-kw="' + esc(k) + '" title="移除">×</i></span>';
      }).join('')
    : '<span class="kw empty">还没设，点「编辑」加点方向</span>';

  document.getElementById('side').innerHTML =
    '<div class="side-block"><h4>状态</h4><div class="statuslist">' + statusHTML + '</div></div>' +
    '<div class="side-block"><h4>标签</h4><div class="kwrap">' + tagsHTML + '</div></div>' +
    '<div class="side-block"><h4>关注关键词<button class="mini" data-action="kw-edit">编辑</button></h4>' +
      '<div class="kwrap">' + kwHTML + '</div>' +
      '<p class="side-hint">AI 抓取时按这些方向挑内容</p></div>' +
    '<div class="side-block"><h4>接收目录<button class="mini" data-action="edit-inbox">修改</button></h4>' +
      '<div class="side-path">' + esc(state.settings.inboxDir || '') + '</div></div>';
}

function renderHead() {
  document.getElementById('mhead').innerHTML =
    '<span class="count">' + state.cards.length + ' 张' + (state.q || state.status || state.tag ? '（筛选后）' : '') + '</span>' +
    '<div class="sortwrap">' +
      '<button class="' + (state.sort === 'new' ? 'on' : '') + '" data-action="sort" data-sort="new"><span>最新</span></button>' +
      '<button class="' + (state.sort === 'hot' ? 'on' : '') + '" data-action="sort" data-sort="hot"><span>热度</span></button>' +
    '</div>';
}

// ============ 卡片 ============
function cardHTML(c) {
  var st = STATUS[c.status] || STATUS.inbox;
  var picked = !!state.selected[String(c.id)];
  var tags = (c.tags || []).map(function (t) {
    return '<span class="tag" style="' + tagStyle(t) + '">' + esc(t) + '</span>';
  }).join('');
  return '<article class="card' + (c.status === 'dropped' ? ' dropped' : '') + (picked ? ' sel' : '') + '" data-action="open" data-id="' + c.id + '" style="--stripe:' + st.stripe + '">' +
    '<div class="card-top">' +
      '<input class="pick" type="checkbox" data-action="pick" data-id="' + c.id + '"' + (picked ? ' checked' : '') + ' aria-label="选择">' +
      '<span class="src">' + esc(c.source || '未标注来源') + '</span>' +
      '<span class="badge" style="background:' + st.bg + ';color:' + st.color + '">' + st.label + '</span>' +
    '</div>' +
    '<h3>' + esc(c.title) + '</h3>' +
    '<p><span>' + esc(c.summary || '（还没有摘要）') + '</span></p>' +
    (tags ? '<div class="tags">' + tags + '</div>' : '') +
    '<div class="card-foot">' +
      '<span class="date">' + fmtDate(c.createdAt) + '</span>' +
      (c.score ? '<span class="heat"><span>▲</span><span>' + fmtScore(c.score) + '</span></span>' : '') +
      '<div class="foot-actions">' +
        '<button class="iconbtn danger" data-action="del" data-id="' + c.id + '" title="删除">' +
          '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 7h14M10 7V5h4v2M6 7l1 13h10l1-13"/></svg>' +
        '</button>' +
      '</div>' +
    '</div>' +
  '</article>';
}

function render() {
  renderSide();
  renderHead();
  var list = state.cards.slice();
  if (state.sort === 'hot') list.sort(function (a, b) { return (b.score || 0) - (a.score || 0); });

  document.getElementById('view').innerHTML = list.length
    ? '<div class="grid">' + list.map(cardHTML).join('') + '</div>'
    : '<div class="empty"><h3><span>' + (state.loading ? '正在加载…' : (state.q || state.status || state.tag ? '没有符合条件的卡片' : '还没有卡片')) + '</span></h3>' +
      '<p><span>' + (state.loading ? '稍等' : '可以手动新建，也可以通过接口批量导入') + '</span></p>' +
      '<button class="btn btn-accent" data-action="new"><span>+ 新建卡片</span></button></div>';
  renderSel();
}

// ============ 批量选择 ============
function selCount() { return Object.keys(state.selected).length; }

function renderSel() {
  var bar = document.getElementById('selbar');
  if (!bar) return;
  var n = selCount();
  if (!n) { bar.className = 'selbar'; bar.innerHTML = ''; return; }
  var all = state.cards.length > 0 && state.cards.every(function (c) { return state.selected[String(c.id)]; });
  bar.className = 'selbar on';
  bar.innerHTML =
    '<span>已选 <b>' + n + '</b> 张</span>' +
    '<button class="all" data-action="pickall">' + (all ? '取消全选' : '全选 ' + state.cards.length) + '</button>' +
    '<button class="clear" data-action="clearpick">取消</button>' +
    '<button class="del" data-action="batchdel">删除</button>';
}

/** 只同步勾选状态，不重建卡片，避免每次点击都整块重绘 */
function syncPickUI() {
  var nodes = document.querySelectorAll('#view .card');
  for (var i = 0; i < nodes.length; i++) {
    var el = nodes[i];
    var on = !!state.selected[el.getAttribute('data-id')];
    if (on !== el.classList.contains('sel')) el.classList.toggle('sel', on);
    var box = el.querySelector('.pick');
    if (box && box.checked !== on) box.checked = on;
  }
}

function pick(id) {
  var k = String(id);
  if (state.selected[k]) delete state.selected[k]; else state.selected[k] = 1;
  syncPickUI();
  renderSel();
}

function pickAll() {
  var all = state.cards.length > 0 && state.cards.every(function (c) { return state.selected[String(c.id)]; });
  state.selected = {};
  if (!all) state.cards.forEach(function (c) { state.selected[String(c.id)] = 1; });
  syncPickUI();
  renderSel();
}

function clearPick() {
  state.selected = {};
  syncPickUI();
  renderSel();
}

function batchDelete() {
  var ids = Object.keys(state.selected);
  if (!ids.length) return;
  if (!confirm('确定删除选中的 ' + ids.length + ' 张卡片？\n删除后只能靠之前导出的 JSON 恢复。')) return;
  api('POST', '/api/cards/batch-delete', { ids: ids.map(Number) }).then(function (d) {
    state.selected = {};
    toast('已删除 ' + d.deleted + ' 张');
    return load();
  }).catch(function (e) { toast(e.message, true); });
}

// ============ 抽屉（详情页：正文只读，只有状态和「我的备注」能改） ============
// 支持 #card-<id> 直接打开某张卡
function openFromHash() {
  var m = String(location.hash || '').match(/^#card-(\d+)/);
  if (!m) return;
  var c = state.cards.filter(function (x) { return String(x.id) === m[1]; })[0];
  if (c) openDrawer(c);
}

var BLANK_CARD = {
  id: null, title: '', summary: '', takeaway: '', source: '', sourceUrl: '',
  tags: [], score: 0, status: 'inbox', note: ''
};
var X_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';

function openDrawer(card) {
  state.detail = card ? Object.assign({}, card) : null;
  noteSaved = card ? String(card.note || '').replace(/\s+$/, '') : '';
  renderDrawer();
  document.getElementById('mask').classList.add('open');
  if (!card) focusTitle();
}

function focusTitle() {
  setTimeout(function () {
    var t = document.getElementById('f_title');
    if (t) { t.focus(); t.select(); }
  }, 140);
}

function renderDrawer() {
  var el = document.getElementById('drawer');
  var c = state.detail;
  el.className = 'drawer open' + (c ? ' read' : ' editing');
  el.innerHTML = c ? detailHTML(c) : editHTML(BLANK_CARD);
}

function blk(label, val, cls) {
  var has = val && String(val).trim();
  return '<section class="blk"><h4>' + label + '</h4>' +
    '<p' + (cls ? ' class="' + cls + '"' : '') + '>' +
    (has ? esc(val) : '<span class="none">还没有内容</span>') + '</p></section>';
}

function hostOf(u) {
  try {
    return String(u).replace(/^https?:\/\//, '').replace(/\/$/, '');
  } catch (e) {
    return String(u || '');
  }
}

function detailHTML(c) {
  var tags = (c.tags || []).map(function (t) {
    return '<span class="tag" style="' + tagStyle(t) + '">' + esc(t) + '</span>';
  }).join('');

  var meta = [];
  if (c.source) meta.push('<span>' + esc(c.source) + '</span>');
  if (c.score) meta.push('<span class="heat"><span>▲</span><span>' + fmtScore(c.score) + '</span></span>');
  if (c.createdAt) meta.push('<span>' + fmtDate(c.createdAt) + '</span>');
  if (c.updatedAt) meta.push('<span>改于 ' + fmtDate(c.updatedAt) + '</span>');

  var picks = Object.keys(STATUS).map(function (k) {
    return '<button class="spick' + (c.status === k ? ' on' : '') + '" data-action="set-status" data-status="' + k + '">' +
      STATUS[k].label + '</button>';
  }).join('');

  return '<div class="drawer-head">' +
      '<span class="dhead">商机详情</span>' +
      '<span class="grow"></span>' +
      '<button class="iconbtn" data-action="close-drawer" title="关闭">' + X_SVG + '</button>' +
    '</div>' +
    '<div class="drawer-body detail">' +
      '<div class="spicks">' + picks + '</div>' +
      '<h1 class="dtitle">' + esc(c.title || '未命名') + '</h1>' +
      (meta.length ? '<div class="dmeta">' + meta.join('<span class="dot"></span>') + '</div>' : '') +
      (tags ? '<div class="tags">' + tags + '</div>' : '') +
      blk('摘要', c.summary) +
      blk('为什么值得做', c.takeaway, 'quote') +
      (c.sourceUrl
        ? '<section class="blk"><h4>原帖</h4><p class="dlink"><a href="' + esc(c.sourceUrl) + '" target="_blank" rel="noopener"><span class="dlink-go">打开原帖 ↗</span><span class="dlink-url">' + esc(hostOf(c.sourceUrl)) + '</span></a></p></section>'
        : '') +
      '<section class="blk note-blk">' +
        '<h4>我的备注<span class="auto" id="noteHint">自动保存</span></h4>' +
        '<textarea id="f_note" rows="3" placeholder="下一步打算做什么，随时写、自动存">' + esc(c.note) + '</textarea>' +
      '</section>' +
    '</div>' +
    '<div class="drawer-foot detail">' +
      '<button class="btn btn-ghost danger" data-action="del" data-id="' + c.id + '"><span>删除卡片</span></button>' +
      '<span class="grow"></span>' +
      '<button class="btn btn-ghost" data-action="close-drawer"><span>关闭</span></button>' +
    '</div>';
}

var noteTimer = null;
var noteSaved = '';

function noteValue() {
  var ta = document.getElementById('f_note');
  return ta ? String(ta.value).replace(/\s+$/, '') : null;
}

function scheduleNoteSave() {
  var hint = document.getElementById('noteHint');
  if (hint) { hint.textContent = '未保存…'; hint.className = 'auto dirty'; }
  clearTimeout(noteTimer);
  noteTimer = setTimeout(flushNote, 700);
}

function flushNote() {
  clearTimeout(noteTimer);
  var val = noteValue();
  if (val === null || !state.detail || !state.detail.id) return;
  if (val === noteSaved) return;
  var id = state.detail.id;
  api('PATCH', '/api/cards/' + id, { note: val }).then(function () {
    noteSaved = val;
    state.detail.note = val;
    var c = state.cards.filter(function (x) { return String(x.id) === String(id); })[0];
    if (c) c.note = val;
    var hint = document.getElementById('noteHint');
    if (hint) {
      hint.textContent = '已保存 ' + new Date().toTimeString().slice(0, 5);
      hint.className = 'auto saved';
    }
  }).catch(function (e) { toast(e.message, true); });
}

function setStatus(st) {
  if (!state.detail || !state.detail.id) return;
  var id = state.detail.id;
  var val = noteValue();
  var body = { status: st };
  if (val !== null && val !== noteSaved) body.note = val;
  api('PATCH', '/api/cards/' + id, body).then(function () {
    clearTimeout(noteTimer);
    if (val !== null) noteSaved = val;
    state.detail.status = st;
    if (val !== null) state.detail.note = val;
    var c = state.cards.filter(function (x) { return String(x.id) === String(id); })[0];
    if (c) {
      c.status = st;
      if (val !== null) c.note = val;
    }
    renderDrawer();
    toast('状态：' + STATUS[st].label);
    load();
  }).catch(function (e) { toast(e.message, true); });
}

function editHTML(c) {
  return '<div class="drawer-head">' +
      '<h2>新建卡片</h2>' +
      '<button class="iconbtn" data-action="close-drawer" title="关闭">' + X_SVG + '</button>' +
    '</div>' +
    '<div class="drawer-body edit">' +
      '<div class="field"><label>标题</label><input id="f_title" value="' + esc(c.title) + '" placeholder="一句话说清这个商机是什么"></div>' +
      '<div class="row2">' +
        '<div class="field"><label>来源</label><input id="f_source" value="' + esc(c.source) + '" placeholder="r/SideProject"></div>' +
        '<div class="field"><label>状态</label><select id="f_status">' +
          Object.keys(STATUS).map(function (k) {
            return '<option value="' + k + '"' + (c.status === k ? ' selected' : '') + '>' + STATUS[k].label + '</option>';
          }).join('') +
        '</select></div>' +
      '</div>' +
      '<div class="field"><label>来源链接</label><input id="f_url" value="' + esc(c.sourceUrl) + '" placeholder="https://..."></div>' +
      '<div class="field"><label>摘要</label><textarea id="f_summary" rows="3" placeholder="原始讨论说了什么、结果如何">' + esc(c.summary) + '</textarea></div>' +
      '<div class="field"><label>为什么值得做</label><textarea id="f_takeaway" rows="3" placeholder="你的一句话判断">' + esc(c.takeaway) + '</textarea></div>' +
      '<div class="row2">' +
        '<div class="field"><label>标签（逗号分隔）</label><input id="f_tags" value="' + esc((c.tags || []).join(',')) + '" placeholder="工具,副业"></div>' +
        '<div class="field"><label>热度</label><input id="f_score" type="number" value="' + (c.score || 0) + '"></div>' +
      '</div>' +
      '<div class="field"><label>我的备注</label><textarea id="f_note" rows="2" placeholder="下一步打算做什么">' + esc(c.note) + '</textarea></div>' +
    '</div>' +
    '<div class="drawer-foot">' +
      '<button class="btn btn-primary" data-action="save" style="flex:1"><span>创建</span></button>' +
      '<button class="btn btn-ghost" data-action="close-drawer"><span>取消</span></button>' +
    '</div>';
}

function closeDrawer() {
  if (state.detail) flushNote();
  document.getElementById('mask').classList.remove('open');
  document.getElementById('drawer').classList.remove('open');
  state.detail = null;
}

function collectForm() {
  return {
    title: document.getElementById('f_title').value.trim(),
    source: document.getElementById('f_source').value.trim(),
    status: document.getElementById('f_status').value,
    sourceUrl: document.getElementById('f_url').value.trim(),
    summary: document.getElementById('f_summary').value.trim(),
    takeaway: document.getElementById('f_takeaway').value.trim(),
    tags: document.getElementById('f_tags').value.split(/[,，\s]+/).filter(Boolean),
    score: Number(document.getElementById('f_score').value) || 0,
    note: document.getElementById('f_note').value.trim()
  };
}

function saveCard() {
  var data = collectForm();
  if (!data.title) { toast('标题不能为空', true); document.getElementById('f_title').focus(); return; }
  api('POST', '/api/cards', data).then(function (d) {
    toast('已创建');
    var savedId = d && (d.id || (d.card && d.card.id));
    return load().then(function () {
      var fresh = state.cards.filter(function (x) { return String(x.id) === String(savedId); })[0];
      if (fresh) openDrawer(fresh); else closeDrawer();
    });
  }).catch(function (e) { toast(e.message, true); });
}

function delCard(id) {
  if (!confirm('确定删除这张卡片？删除后只能从导出文件恢复。')) return;
  api('DELETE', '/api/cards/' + id).then(function () {
    toast('已删除');
    closeDrawer();
    return load();
  }).catch(function (e) { toast(e.message, true); });
}

// ============ 导入 ============
function openImport() {
  document.getElementById('modalRoot').innerHTML =
    '<div class="overlay" data-action="close-modal">' +
      '<div class="modal" data-stop="1">' +
        '<h2>导入卡片</h2>' +
        '<p class="hint">粘贴 JSON 数组，或选择一个 .json 文件。字段：title 必填，其余可选。<br>也可以把 .json 直接丢进接收目录 <code style="background:#f4f1ec;padding:1px 5px;border-radius:4px">' + esc(state.inbox) + '</code>，启动时和运行中都会自动读走，处理完即删除。</p>' +
        '<div class="field"><label>选择文件</label><input type="file" id="impFile" accept=".json,application/json"></div>' +
        '<div class="field" style="margin-top:10px"><label>或粘贴 JSON</label><textarea id="impText" rows="8" placeholder=\'[{"title":"示例","summary":"...","tags":["工具"]}]\'></textarea></div>' +
        '<div class="modal-foot">' +
          '<button class="btn btn-ghost" data-action="fill-sample"><span>填入示例</span></button>' +
          '<button class="btn btn-accent" data-action="do-import"><span>导入</span></button>' +
        '</div>' +
      '</div>' +
    '</div>';
}

function doImport() {
  var txt = document.getElementById('impText').value.trim();
  if (!txt) { toast('还没有内容', true); return; }
  var data;
  try { data = JSON.parse(txt); } catch (e) { toast('JSON 解析失败：' + e.message, true); return; }
  api('POST', '/api/import', data).then(function (d) {
    toast('已导入 ' + d.imported + ' 条');
    closeModal();
    return load();
  }).catch(function (e) { toast(e.message, true); });
}

function closeModal() { document.getElementById('modalRoot').innerHTML = ''; }

// ============ 设置：关键词 / 接收目录 ============
function saveSettings(payload) {
  return api('PATCH', '/api/settings', payload).then(function (d) {
    state.settings = {
      inboxDir: d.inboxDir || '',
      inboxCustom: d.inboxCustom || '',
      defaultInbox: d.defaultInbox || '',
      keywords: d.keywords || []
    };
    closeModal();
    render();
    return d;
  });
}

function openKeywords() {
  var kws = (state.settings.keywords || []).join('\n');
  document.getElementById('modalRoot').innerHTML =
    '<div class="overlay" data-action="close-modal">' +
      '<div class="modal" data-stop="1">' +
        '<h2>关注关键词</h2>' +
        '<p class="hint">一行一个，5–10 个最合适。这些词是「AI 抓取」唯一的筛选口径——不绑版块，AI 拿它们去全站搜。可以混着写产品形态（「本地优先的笔记工具」）、人群（「给律师」「给小餐馆」）、痛点（「月底对账」「排班」）、技术（「浏览器插件」「本地大模型」）。英文词在 Reddit 命中率更高，中文也没问题。</p>' +
        '<div class="field"><label>关键词</label><textarea id="kwText" rows="9" placeholder="给宠物医院的软件\n小餐馆的排班与点单\n浏览器插件\nlocal-first note app\ninvoice reconciliation for freelancers">' + esc(kws) + '</textarea></div>' +
        '<div class="modal-foot">' +
          '<button class="btn btn-ghost" data-action="close-modal"><span>取消</span></button>' +
          '<button class="btn btn-accent" data-action="kw-save"><span>保存</span></button>' +
        '</div>' +
      '</div>' +
    '</div>';
  setTimeout(function () { var t = document.getElementById('kwText'); if (t) t.focus(); }, 120);
}

function saveKeywords() {
  var raw = document.getElementById('kwText').value || '';
  var list = raw.split(/[\n，,、;；]+/).map(function (x) { return x.trim(); }).filter(Boolean);
  saveSettings({ keywords: list }).then(function () {
    toast(list.length ? '已保存 ' + list.length + ' 个关键词' : '已清空关键词');
  }).catch(function (e) { toast(e.message, true); });
}

function openInbox() {
  var cur = state.settings.inboxCustom || state.settings.inboxDir || '';
  document.getElementById('modalRoot').innerHTML =
    '<div class="overlay" data-action="close-modal">' +
      '<div class="modal" data-stop="1">' +
        '<h2>接收目录</h2>' +
        '<p class="hint">AI 和脚本把 JSON 丢进这个目录就会被收走。软件启动时先扫一遍，之后随时发现随时入库，处理成功即删除文件。可以用 <code>~</code> 开头，目录不存在会自动创建。</p>' +
        '<div class="field"><label>目录路径</label><input id="inboxPathInput" value="' + esc(cur) + '" placeholder="~/Cluewell/inbox"></div>' +
        '<p class="hint" style="margin:8px 0 0">默认位置：' + esc(state.settings.defaultInbox || '') + '</p>' +
        '<div class="modal-foot">' +
          '<button class="btn btn-ghost" data-action="inbox-reset"><span>恢复默认</span></button>' +
          '<button class="btn btn-accent" data-action="inbox-save"><span>保存</span></button>' +
        '</div>' +
      '</div>' +
    '</div>';
  setTimeout(function () { var t = document.getElementById('inboxPathInput'); if (t) { t.focus(); t.select(); } }, 120);
}

function saveInbox() {
  var v = (document.getElementById('inboxPathInput').value || '').trim();
  saveSettings({ inboxDir: v }).then(function (d) {
    toast(d.dirChanged ? '已切换接收目录' : '已保存');
  }).catch(function (e) { toast(e.message, true); });
}

function resetInbox() {
  saveSettings({ inboxDir: '' }).then(function () { toast('已恢复默认目录'); })
    .catch(function (e) { toast(e.message, true); });
}

// ============ 事件 ============
document.addEventListener('click', function (e) {
  var el = e.target.closest('[data-action]');
  if (!el) return;
  var action = el.getAttribute('data-action');
  var id = el.getAttribute('data-id');

  if (action === 'new') { openDrawer(null); return; }
  if (action === 'open') {
    var c = state.cards.filter(function (x) { return String(x.id) === String(id); })[0];
    if (c) openDrawer(c);
    return;
  }
  if (action === 'edit') {
    e.stopPropagation();
    var c2 = state.cards.filter(function (x) { return String(x.id) === String(id); })[0];
    if (c2) openDrawer(c2);
    return;
  }
  if (action === 'set-status') { setStatus(el.getAttribute('data-status')); return; }
  if (action === 'del') { e.stopPropagation(); delCard(id); return; }
  if (action === 'pick') { e.stopPropagation(); pick(id); return; }
  if (action === 'pickall') { e.stopPropagation(); pickAll(); return; }
  if (action === 'clearpick') { clearPick(); return; }
  if (action === 'batchdel') { batchDelete(); return; }
  if (action === 'kw-edit') { openKeywords(); return; }
  if (action === 'kw-save') { saveKeywords(); return; }
  if (action === 'kw-del') {
    e.stopPropagation();
    var kw = el.getAttribute('data-kw');
    var rest = (state.settings.keywords || []).filter(function (x) { return x !== kw; });
    saveSettings({ keywords: rest }).then(function () { toast('已移除「' + kw + '」'); })
      .catch(function (err) { toast(err.message, true); });
    return;
  }
  if (action === 'edit-inbox') { openInbox(); return; }
  if (action === 'inbox-save') { saveInbox(); return; }
  if (action === 'inbox-reset') { resetInbox(); return; }
  if (action === 'save') { saveCard(); return; }
  if (action === 'close-drawer') { closeDrawer(); return; }
  if (action === 'import') { openImport(); return; }
  if (action === 'close-modal') {
    if (e.target.closest('[data-stop]')) return;
    closeModal(); return;
  }
  if (action === 'do-import') { doImport(); return; }
  if (action === 'fill-sample') {
    document.getElementById('impText').value = JSON.stringify([
      {
        title: '示例：给宠物医院做排队叫号',
        summary: '原帖说 3 家诊所愿意付 199/月，因为护士每天要花 1 小时叫号。',
        takeaway: '流程里最耗人工的那一步，就是最容易被买单的点。',
        source: 'r/smallbusiness',
        sourceUrl: 'https://www.reddit.com/r/smallbusiness',
        tags: ['工具', '实体'],
        score: 500,
        status: 'reviewing',
        note: '可以问问本地宠物医院'
      }
    ], null, 2);
    return;
  }
  if (action === 'status') { state.status = el.getAttribute('data-status'); load(); return; }
  if (action === 'tag') { state.tag = el.getAttribute('data-tag'); load(); return; }
  if (action === 'sort') { state.sort = el.getAttribute('data-sort'); render(); return; }
});

document.addEventListener('focusout', function (e) {
  if (e.target.id === 'f_note' && state.detail && state.detail.id) flushNote();
});

document.addEventListener('change', function (e) {
  if (e.target.id !== 'impFile') return;
  var f = e.target.files && e.target.files[0];
  if (!f) return;
  var reader = new FileReader();
  reader.onload = function () {
    document.getElementById('impText').value = String(reader.result);
    toast('已读取 ' + f.name);
  };
  reader.readAsText(f);
});

document.addEventListener('keydown', function (e) {
  if (e.key === 'Escape') {
    closeModal(); closeDrawer();
    if (selCount()) clearPick();
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
    var tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea') return;
    if (!state.cards.length) return;
    e.preventDefault();
    pickAll();
  }
});

var t = null;
document.addEventListener('input', function (e) {
  if (e.target.id === 'f_note' && state.detail && state.detail.id) { scheduleNoteSave(); return; }
  if (e.target.id !== 'searchInput') return;
  clearTimeout(t);
  var v = e.target.value;
  t = setTimeout(function () {
    state.q = v;
    load();
    var again = document.getElementById('searchInput');
    if (again) { again.value = v; again.focus(); }
  }, 200);
});

// ============ 启动 ============
load();