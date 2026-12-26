(() => {
'use strict';
const API = 'https://api.fxtwitter.com';   // FxTwitter：讀取 X 公開圖片的第三方公開服務
const API2 = 'https://api.vxtwitter.com';  // vxTwitter：FxTwitter 查不到帳號時的備用服務
const wait = ms => new Promise(f => setTimeout(f, ms));
const $ = id => document.getElementById(id);
const h = (tag, props = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && !k.includes('-') && k !== 'style') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter(x => x != null && x !== false));
  return el;
};
const img = (src, props = {}) => h('img', { referrerPolicy: 'no-referrer', loading: 'lazy', alt: '', ...props, src });
const safe = u => /^https:\/\//i.test(u || '') ? u : null;
const avatar = a => safe(a.avatar) ? img(a.avatar, { className: 'av' }) : h('span', { className: 'av' });

/* ---------- 連結解析 ---------- */
const X_RESERVED = new Set(['i', 'home', 'search', 'explore', 'hashtag', 'intent', 'settings', 'messages', 'notifications', 'share', 'login', 'compose']);
const FB_RESERVED = new Set(['groups', 'watch', 'events', 'marketplace', 'share', 'sharer', 'photo', 'photo.php', 'photos', 'permalink.php', 'story.php', 'reel', 'reels', 'stories', 'login', 'hashtag', 'media', 'gaming', 'help', 'search', 'plugins', 'dialog', 'l.php', 'videos']);
function parse(raw) {
  raw = (raw || '').trim();
  if (!raw) return { error: '請先貼上連結。' };
  if (/^@\w{1,15}$/.test(raw)) return { type: 'x', handle: raw.slice(1) };
  let u;
  try { u = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw); } catch { return { error: '這不是有效的連結。' }; }
  const host = u.hostname.toLowerCase().replace(/^(www|m|mobile|web|business|zh-tw|touch)\./, '');
  const p = u.pathname.split('/').filter(Boolean);
  if (['x.com', 'twitter.com', 'fxtwitter.com', 'vxtwitter.com', 'fixupx.com'].includes(host)) {
    const i = p.indexOf('status');
    const post = i > -1 && /^\d+/.test(p[i + 1] || '') ? p[i + 1].match(/^\d+/)[0] : null;
    const handle = p[0] && /^\w{1,15}$/.test(p[0]) && !X_RESERVED.has(p[0].toLowerCase()) ? p[0] : null;
    if (!handle && !post) return { error: '這個 X 連結裡沒有帳號，請貼繪師的個人頁連結。' };
    return { type: 'x', handle, post };
  }
  if (host === 'facebook.com' || host === 'fb.com' || host === 'fb.me' || host === 'fb.watch') {
    if (host === 'fb.me' || p[0] === 'share' && !['p', 'r', 'v'].includes(p[1]))
      return { error: '這是 Facebook 的分享短網址。請先打開它，再複製網址列的完整連結。' };
    const isPost = host === 'fb.watch' || ['photo', 'photo.php', 'permalink.php', 'story.php', 'reel', 'share', 'watch'].includes(p[0]) ||
      ['posts', 'videos'].includes(p[1]) || p[1] === 'photos' && p.length > 2 || p[0] === 'groups' && p.length > 2;
    let page = null;
    if (p[0] === 'profile.php' && /^\d+$/.test(u.searchParams.get('id') || '')) page = 'https://www.facebook.com/profile.php?id=' + u.searchParams.get('id');
    else if (['people', 'p'].includes(p[0]) && p[1]) {
      const id = (p[0] === 'people' ? p[2] : (p[1].match(/(\d{6,})$/) || [])[1]) || '';
      if (/^\d+$/.test(id)) page = 'https://www.facebook.com/profile.php?id=' + id;
    } else if (p[0] && !FB_RESERVED.has(p[0].toLowerCase())) page = 'https://www.facebook.com/' + p[0];
    if (!page && !isPost) return { error: '這個 Facebook 連結裡沒有專頁，請貼繪師的專頁連結。' };
    return { type: 'fb', page, post: isPost ? u.href.replace(/^http:/, 'https:') : null };
  }
  if (host === 'skeb.jp') return { error: 'Skeb 連結請貼在繪師頁的 Skeb 區。先用 X 或 Facebook 連結把繪師加進名單。' };
  return { error: '目前只支援 X（推特）和 Facebook 的連結。' };
}
const fbName = u => { try { const x = new URL(u); return x.searchParams.get('id') || decodeURIComponent(x.pathname.slice(1)); } catch { return 'Facebook'; } };

/* ---------- Skeb ---------- */
const skebUrl = n => 'https://skeb.jp/@' + n;
const parseSkeb = raw => (raw.trim().match(/^(?:(?:https?:\/\/)?(?:www\.)?skeb\.jp\/)?@?(\w{1,50})(?:[\/?#].*)?$/i) || [])[1] || null;
// 從 X 的網站欄位和簡介找 skeb.jp/@帳號（結尾是 … 的縮短網址不算）
const skebIn = u => u ? (JSON.stringify([u.website, u.description, u.raw_description]).match(/skeb\.jp\/@(\w+)(?![\w…])/i) || [])[1] || '' : '';

/* ---------- X 圖片 ---------- */
async function api(path) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 30000);
  try {
    const r = await fetch(API + path, { signal: ctl.signal });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.code && j.code !== 200) throw Object.assign(new Error(j.message || 'HTTP ' + r.status), { code: j.code || r.status });
    return j;
  } finally { clearTimeout(t); }
}
const sized = (u, name) => { try { const x = new URL(u); if (x.hostname === 'pbs.twimg.com' && x.pathname.startsWith('/media/')) x.searchParams.set('name', name); return x.href; } catch { return u; } };
function mediaOf(s) {
  const m = s.media || {}, base = { post: s.url, text: s.text || '', time: s.created_timestamp, veil: !!s.possibly_sensitive, nsfw: !!s.possibly_sensitive };
  return [
    ...(m.photos || []).map(p => ({ ...base, src: p.url, w: p.width, h: p.height })),
    ...(m.videos || []).filter(v => v.thumbnail_url).map(v => ({ ...base, src: v.thumbnail_url, w: v.width, h: v.height, video: true }))
  ].filter(x => safe(x.src));
}
const xCache = new Map();
const xOf = handle => {
  const k = handle.toLowerCase();
  if (!xCache.has(k)) xCache.set(k, { handle, items: [], seen: new Set(), cursor: null, done: false, started: false, user: null, full: null, id: '', partial: false });
  return xCache.get(k);
};
// 備用服務：回傳帳號資料。編號超過 JS 整數精度，所以直接從原文取字串
async function vxUser(handle, tweets) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 25000);
  try {
    const res = await fetch(`${API2}/${encodeURIComponent(handle)}${tweets ? '?with_tweets=true' : ''}`, { signal: ctl.signal });
    const text = await res.text(); let j = {}; try { j = JSON.parse(text); } catch {}
    if (!res.ok || !j.screen_name) throw Object.assign(new Error(j.error || 'HTTP ' + res.status), { code: res.status, vx: true });
    return { id: (text.match(/(?<!\\)"id":\s*"?(\d+)/) || [])[1] || '', name: j.name, screen_name: j.screen_name, description: j.description || '', avatar_url: j.profile_image_url || '', protected: !!j.protected, tweets: j.latest_tweets || [] };
  } finally { clearTimeout(t); }
}
const setUser = (c, u) => { c.user = c.full = u; if (u.id) c.id = String(u.id); return u; };
// FxTwitter 常把存在的帳號回報成 404，所以兩邊都說沒有才算真的找不到
async function xUser(handle) {
  const c = xOf(handle);
  if (c.full) return c.full;
  if (!c.asking) c.asking = (async () => {
    try { const u = (await api('/2/profile/' + encodeURIComponent(c.handle))).user; if (u) return setUser(c, u); } catch {}
    return setUser(c, await vxUser(c.handle));
  })().finally(() => { c.asking = null; });
  return c.asking;
}
async function xMore(c) {
  const page = key => api(`/2/profile/${encodeURIComponent(key)}/media?count=40` + (c.cursor ? '&cursor=' + encodeURIComponent(c.cursor) : ''));
  const byId = async () => { try { return await page('id:' + c.id); } catch { await wait(1500); return page('id:' + c.id); } };
  let j;
  try { j = c.id ? await byId() : await page(c.handle); }
  catch (e) {
    if (c.started) throw e;
    if (!c.id) {
      const u = await xUser(c.handle).catch(x => { throw Object.assign(x, { gone: x.vx && x.code === 404 && e.code === 404 }); });
      if (u.protected) throw Object.assign(new Error('protected'), { locked: true });
      if (c.id) j = await byId().catch(() => null);
    }
    if (!j) return vxLatest(c);
  }
  let added = 0;
  for (const s of j.results || []) {
    if (!s || s.type !== 'status' || c.seen.has(s.id)) continue;
    c.seen.add(s.id); added++;
    c.items.push(...mediaOf(s));
    const a = s.author;
    if (a && (a.screen_name || '').toLowerCase() === c.handle.toLowerCase()) { c.user ||= a; c.id ||= String(a.id || ''); }
  }
  const next = j.cursor && j.cursor.bottom;
  c.done = !next || next === c.cursor || !added;
  c.cursor = next || null; c.started = true;
}
// 最後手段：備用服務只給得出最近幾則貼文的圖片
async function vxLatest(c) {
  const u = await vxUser(c.handle, true);
  if (!c.full) setUser(c, u);
  if (u.protected) throw Object.assign(new Error('protected'), { locked: true });
  const items = u.tweets.filter(t => !t.retweetURL && (t.user_screen_name || '').toLowerCase() === u.screen_name.toLowerCase()).flatMap(t => (t.media_extended || []).map(m => ({
    post: (t.tweetURL || '').replace('twitter.com', 'x.com'), text: t.text || '', time: t.date_epoch, veil: !!t.possibly_sensitive, nsfw: !!t.possibly_sensitive,
    src: m.type === 'image' ? m.url : m.thumbnail_url, w: (m.size || {}).width || 0, h: (m.size || {}).height || 0, video: m.type !== 'image' }))).filter(x => safe(x.src));
  if (!items.length) throw new Error('empty');
  c.items = items; c.partial = c.done = c.started = true;
}
const coverOf = c => c.items.filter(i => !i.nsfw && !i.video).slice(0, 4).map(i => i.src);

/* ---------- 資料儲存 ---------- */
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
function localStore() {
  const read = () => { try { return JSON.parse(localStorage.getItem('artists') || '{}'); } catch { return {}; } };
  let db = read(), cb = () => {}, tcb = () => {}, tl = [];
  try { tl = JSON.parse(localStorage.getItem('tags') || '[]'); } catch {}
  const save = () => { localStorage.setItem('artists', JSON.stringify(db)); cb(list()); };
  const list = () => Object.entries(db).map(([id, d]) => ({ ...d, pics: undefined, id }));
  return {
    local: true, start(onList, onUser, onErr, onTags) { cb = onList; tcb = onTags; onUser({ owner: true }); tcb(tl); cb(list()); },
    async saveTags(names, changes = []) { for (const [id, tags] of changes) db[id].tags = tags; tl = names; localStorage.setItem('tags', JSON.stringify(tl)); tcb(tl); save(); },
    async add(d) { const id = uid(); db[id] = d; save(); return id; },
    async update(id, p) { Object.assign(db[id], p); save(); },
    async remove(id) { delete db[id]; save(); },
    async pics(id) { return Object.entries(db[id].pics || {}).map(([k, v]) => ({ ...v, id: k })); },
    async addPic(id, p) { const k = uid(); (db[id].pics ||= {})[k] = p; try { save(); } catch { delete db[id].pics[k]; throw new Error('這台瀏覽器的空間滿了，連上 Firebase 後再上傳。'); } },
    async delPic(id, k) { delete db[id].pics[k]; save(); }
  };
}
async function fireStore(cfg) {
  const v = 'https://www.gstatic.com/firebasejs/13.5.1/';
  const [A, U, F] = await Promise.all(['app', 'auth', 'firestore'].map(n => import(`${v}firebase-${n}.js`)));
  const app = A.initializeApp(cfg), auth = U.getAuth(app), db = F.initializeFirestore(app, { ignoreUndefinedProperties: true });
  // 每個人的資料都放在自己的 users/{uid} 底下，firestore.rules 只准本人讀寫
  let me = '', stops = [];
  const mine = (...p) => { if (!me) throw new Error('請先登入。'); return ['users', me, ...p]; };
  const col = () => F.collection(db, ...mine('artists')), ref = id => F.doc(db, ...mine('artists', id)),
    pcol = id => F.collection(db, ...mine('artists', id, 'pics')), tdoc = () => F.doc(db, ...mine('site', 'tags'));
  return {
    start(onList, onUser, onErr, onTags) {
      U.onAuthStateChanged(auth, u => {
        stops.forEach(f => f()); stops = []; me = u ? u.uid : '';
        onUser(u ? { email: u.email, owner: true } : null);
        if (!u) return;
        stops = [F.onSnapshot(tdoc(), s => onTags((s.data() || {}).names || []), () => onTags([], true)),
          F.onSnapshot(col(), s => onList(s.docs.map(d => ({ ...d.data(), id: d.id }))), onErr)];
      });
    },
    // 標籤清單和繪師身上的標籤一起寫入，不會只改到一半
    async saveTags(names, changes = []) {
      for (let i = 0; i === 0 || i < changes.length; i += 400) {
        const b = F.writeBatch(db);
        if (i === 0) b.set(tdoc(), { names });
        for (const [id, tags] of changes.slice(i, i + 400)) b.update(ref(id), { tags });
        await b.commit();
      }
    },
    login: () => U.signInWithPopup(auth, new U.GoogleAuthProvider()),
    logout: () => U.signOut(auth),
    async add(d) { return (await F.addDoc(col(), d)).id; },
    update: (id, p) => F.updateDoc(ref(id), p),
    async remove(id) { const s = await F.getDocs(pcol(id)); await Promise.all(s.docs.map(d => F.deleteDoc(d.ref))); await F.deleteDoc(ref(id)); },
    async pics(id) { return (await F.getDocs(F.query(pcol(id), F.orderBy('at', 'desc')))).docs.map(d => ({ ...d.data(), id: d.id })); },
    addPic: (id, p) => F.addDoc(pcol(id), p),
    delPic: (id, k) => F.deleteDoc(F.doc(db, ...mine('artists', id, 'pics', k)))
  };
}

/* ---------- 狀態 ---------- */
const NONE = '\u0000';   // 「未分類」分區
let tagList = [], tagErr = false;
let store, artists = [], user = null, authReady = false, loaded = false, loadErr = '', q = '', tag = '', temp = null, tab = '', token = 0, wallKey = '';
const owner = () => !!(user && user.owner);
const cur = () => { const m = location.hash.match(/^#\/a\/(.+)$/); return m ? (m[1] === 'preview' ? temp : artists.find(a => a.id === m[1])) : null; };
const blank = () => ({ name: '', x: '', fb: '', skeb: '', tags: [], note: '', fav: false, posts: [], cover: [], avatar: '', at: Date.now() });
const allTags = () => [...new Set([...tagList, ...artists.flatMap(a => a.tags || [])])];
const inTag = (a, t) => !t || (t === NONE ? !(a.tags || []).length : (a.tags || []).includes(t));
const tagHref = t => !t ? '#/' : t === NONE ? '#/untagged' : '#/t/' + encodeURIComponent(t);
const tagName = t => t === NONE ? '未分類' : t;
function readRoute() {
  const m = location.hash.match(/^#\/t\/(.+)$/);
  if (m) { try { tag = decodeURIComponent(m[1]); } catch { tag = ''; } }
  else if (location.hash === '#/untagged') tag = NONE;
  else if (!/^#\/(a\/|account)/.test(location.hash)) tag = '';   // 繪師頁沿用剛才的分區
  else if (tag && tag !== NONE && loaded && !allTags().includes(tag)) tag = '';   // 分區改名或刪除後
}
const strip = a => { const { id, ...d } = a; return d; };
const sorted = () => [...artists].sort((a, b) => (b.fav - a.fav) || (b.at - a.at));
const shown = () => sorted().filter(a => inTag(a, tag) &&
  (!q || [a.name, a.x, a.fb, a.skeb, a.note, ...(a.tags || [])].join(' ').toLowerCase().includes(q)));
const fail = e => /permission|insufficient/i.test(e.code + e.message) ? '沒有寫入權限，請確認 firestore.rules 已發布，再重新登入一次。' : e.message;

/* ---------- 側欄 ---------- */
function renderSide() {
  const list = shown(), id = (cur() || {}).id;
  $('count').textContent = artists.filter(a => inTag(a, tag)).length || '';
  $('names').replaceChildren(...list.map(a => h('div', { className: 'item' + (a.id === id ? ' on' : '') },
    h('a', { className: 'nm', href: '#/a/' + a.id, 'aria-current': a.id === id ? 'page' : null }, avatar(a), h('span', {}, a.name), a.fav && h('span', { className: 'star', title: '最愛' }, '★')),
    a.skeb ? h('a', { className: 'sk', href: skebUrl(a.skeb), target: '_blank', rel: 'noopener noreferrer', title: `@${a.skeb} 的 Skeb`, 'aria-label': `${a.name} 的 Skeb` }, '↗') : h('span', { className: 'sk none' }, '–'))));
  $('allName').textContent = tag ? tagName(tag) : '全部繪師'; $('all').href = tagHref(tag);
  $('account').replaceChildren(...(!store ? [] : store.local
    ? [h('span', {}, '試用模式：資料只存在這台瀏覽器。填好 config.js 後才會連上 Firebase。'), acctLink()]
    : user ? [h('span', { className: 'mail', title: user.email }, user.email), acctLink()] : []));
}
const acctLink = () => h('a', { className: 'btn', href: '#/account', 'aria-current': location.hash === '#/account' ? 'page' : null }, '帳號區');
async function login() {
  const m = $('loginMsg'); m.textContent = '';
  try { await store.login(); } catch (e) {
    if (/popup-closed|cancelled/.test(e.code)) return;
    m.textContent = /unauthorized-domain/.test(e.code) ? '這個網址還沒加進 Firebase 的授權網域。' : /blocked/.test(e.code) ? '瀏覽器擋住了登入視窗，請允許彈出視窗。' : '登入失敗：' + e.message;
  }
}
function renderLogin() {
  document.body.dataset.view = 'login'; wallKey = ''; token++;
  const wait = !authReady && !loadErr;
  $('main').replaceChildren(h('div', { className: 'login' }, h('h1', {}, '繪師名單'),
    wait ? h('p', {}, '載入中…') : loadErr ? h('p', { className: 'err' }, loadErr) : [
      h('p', {}, '登入後開始收藏你的繪師。名單只有你自己看得到。'),
      h('button', { className: 'solid', onclick: login }, '用 Google 登入'), h('p', { id: 'loginMsg', className: 'err', role: 'alert' })]));
}
const say = (t, err) => { $('pasteMsg').textContent = t; $('pasteMsg').className = err ? 'err' : ''; };

/* ---------- 主畫面 ---------- */
const thumbs = a => ((a.cover || []).length ? a.cover : (a.posts || []).flatMap(p => p.m || []).filter(m => !m.veil && !m.video).map(m => m.src)).filter(safe).slice(0, 4);
function render() {
  const a = cur(), acct = location.hash === '#/account';
  if (!owner()) return renderLogin();
  readRoute();
  document.body.dataset.view = a || acct ? 'artist' : 'home';
  renderSide();
  if (a) return renderArtist(a);
  wallKey = ''; token++;
  if (acct) return renderAccount();
  const list = shown(), tags = allTags(), loose = artists.some(a => !(a.tags || []).length);
  const bar = tags.length > 0 && h('nav', { className: 'src cats', 'aria-label': '標籤分類' }, ['', ...tags, ...(loose || tag === NONE ? [NONE] : [])].map(t =>
    h('a', { href: tagHref(t), 'aria-current': t === tag ? 'page' : null }, t ? tagName(t) : '全部', h('small', {}, artists.filter(a => inTag(a, t)).length))));
  $('main').replaceChildren(...(bar ? [bar] : []), ...(list.length ? list.map(a => h('a', { className: 'row', href: '#/a/' + a.id },
    h('div', { className: 'who' }, avatar(a), h('b', {}, a.name), a.fav && h('span', { style: 'color:var(--acc)' }, '★'), h('small', {}, (a.tags || []).join('、'))),
    thumbs(a).length > 0 && h('div', { className: 'strip' }, [0, 1, 2, 3].map(i => thumbs(a)[i] ? img(sized(thumbs(a)[i], 'small')) : h('span')))))
    : [h('div', { className: 'state' }, loadErr || (!loaded ? '載入中…' : artists.length ? (q ? '沒有符合的繪師。' : '這個分區還沒有繪師。打開一位繪師，點這個標籤就能放進來；現在貼上連結新增的繪師也會自動放進這裡。') : '名單還是空的。貼上一位繪師的 X 或 Facebook 連結，就能先看圖再決定要不要收藏。'))]));
}
function renderArtist(a) {
  const isTemp = a === temp, tabs = [a.x && ['x', 'X 圖片'], a.fb && ['fb', 'Facebook'], !isTemp && (owner() || (a.posts || []).length) && ['pick', '精選']].filter(Boolean);
  if (!tabs.some(t => t[0] === tab)) tab = (tabs[0] || [''])[0];
  const key = [a.id, tab, a.x, a.fb, tab === 'pick' ? JSON.stringify(a.posts) + owner() : ''].join('|');
  let head = $('head'), wall = $('wall');
  if (!head) { $('main').replaceChildren(head = h('div', { id: 'head' }), wall = h('div', { id: 'wall' })); wallKey = ''; }
  const bio = isTemp && a.bio;
  head.replaceChildren(...[
    h('a', { className: 'back', href: tagHref(tag) }, '← ' + (tag ? tagName(tag) : '全部繪師')),
    h('div', { className: 'head' }, avatar(a),
      h('div', { className: 'info' }, h('h1', {}, a.name),
        h('div', { className: 'links' }, a.x && h('a', { href: `https://x.com/${a.x}/media`, target: '_blank', rel: 'noopener noreferrer' }, '@' + a.x), a.fb && h('a', { href: a.fb, target: '_blank', rel: 'noopener noreferrer' }, 'Facebook'), (isTemp || !owner()) && (a.tags || []).map(t => h('a', { href: tagHref(t) }, t))),
        a.note && h('p', { className: 'note' }, a.note), bio && h('p', { className: 'note bio' }, bio)),
      h('div', { className: 'acts' }, isTemp
        ? (owner() ? h('button', { className: 'solid', onclick: saveTemp }, '加入名單') : h('span', { className: 'bio' }, '登入後可以加入名單'))
        : owner() && [h('button', { 'aria-pressed': String(!!a.fav), onclick: () => store.update(a.id, { fav: !a.fav }).catch(e => alertMsg(fail(e))) }, a.fav ? '★ 最愛' : '☆ 最愛'), h('button', { onclick: () => openEdit(a) }, '編輯')])),
    skebArea(a, isTemp),
    owner() && tagPicker(a, isTemp),
    h('p', { id: 'headMsg', className: 'err', role: 'alert' }),
    h('div', { className: 'src', role: 'tablist' }, tabs.map(([k, t]) => h('button', { role: 'tab', 'aria-selected': String(k === tab), onclick: () => { tab = k; renderArtist(cur()); } }, t)))].filter(Boolean));
  if (key === wallKey) return;
  wallKey = key; const my = ++token;
  if (tab === 'x') wallX(wall, a, my); else if (tab === 'fb') wallFB(wall, a); else if (tab === 'pick') wallPick(wall, a, my);
  else wall.replaceChildren(h('p', { className: 'state' }, '還沒有連結，按「編輯」加上。'));
}
function skebArea(a, isTemp) {
  const label = h('span', {}, 'Skeb');
  if (a.skeb) return h('div', { className: 'picker skeb' }, label, h('a', { className: 'btn', href: skebUrl(a.skeb), target: '_blank', rel: 'noopener noreferrer' }, `@${a.skeb} 的 Skeb ↗`));
  if (!owner()) return null;
  const save = async n => { if (isTemp) { a.skeb = n; renderArtist(a); } else { try { await store.update(a.id, { skeb: n }); } catch (e) { alertMsg(fail(e)); } } };
  const old = $('skebInput'), same = old && old.dataset.id === a.id, focus = same && document.activeElement === old;
  const found = a.x ? skebIn(xOf(a.x).full) : '';
  const input = h('input', { id: 'skebInput', 'data-id': a.id, 'aria-label': 'Skeb 連結', autocapitalize: 'off', spellcheck: false, placeholder: 'https://skeb.jp/@帳號', value: same ? old.value : '' });
  if (focus) queueMicrotask(() => input.focus());
  return h('form', { className: 'picker skeb', onsubmit: e => {
    e.preventDefault(); const n = parseSkeb(input.value);
    if (!n) return alertMsg('請貼 Skeb 個人頁連結，例如 https://skeb.jp/@帳號');
    input.value = ''; save(n);
  } }, label, input, h('button', { className: 'solid' }, '連接'),
    found ? h('button', { type: 'button', onclick: () => save(found) }, `X 簡介裡有 @${found}，直接連接`)
      : a.x && h('a', { href: skebUrl(a.x), target: '_blank', rel: 'noopener noreferrer' }, `看看 Skeb 有沒有 @${a.x} ↗`));
}
function tagPicker(a, isTemp) {
  const on = a.tags || [];
  return h('div', { className: 'picker' }, h('span', {}, '分區'),
    allTags().map(t => h('button', { 'aria-pressed': String(on.includes(t)), onclick: () => {
      const tags = on.includes(t) ? on.filter(x => x !== t) : [...on, t];
      if (isTemp) { a.tags = tags; renderArtist(a); } else store.update(a.id, { tags }).catch(e => alertMsg(fail(e)));
    } }, t)),
    h('a', { href: '#/account' }, allTags().length ? '管理標籤' : '到帳號區新增標籤'));
}

/* ---------- 帳號區 ---------- */
function renderAccount() {
  const back = h('a', { className: 'back', href: tagHref(tag) }, '← 回主頁');
  const tags = allTags(), msg = h('p', { className: 'err', role: 'alert' }, tagErr ? '讀不到標籤清單：請把新版 firestore.rules 貼到 Firebase 並發布。' : '');
  const run = async (names, changes) => { try { await store.saveTags(names, changes); return true; } catch (e) { msg.textContent = fail(e); return false; } };
  const swap = (from, to) => artists.filter(a => (a.tags || []).includes(from)).map(a => [a.id, [...new Set(a.tags.flatMap(t => t === from ? (to ? [to] : []) : [t]))]]);
  const check = (name, self) => !name ? '請輸入標籤名稱。' : tags.some(t => t !== self && t.toLowerCase() === name.toLowerCase()) ? `已經有「${name}」了。` : '';
  const form = h('form', { className: 'add', onsubmit: async e => {
    e.preventDefault(); const name = form.elements.u.value.trim(), bad = check(name);
    if (bad) { msg.textContent = bad; return; }
    if (await run([...tags, name])) { const i = $('newTag'); if (i) { i.value = ''; i.focus(); } }
  } }, h('input', { id: 'newTag', name: 'u', maxLength: 30, 'aria-label': '新標籤名稱', placeholder: '新標籤，例如：厚塗、委託過', value: ($('newTag') || {}).value || '' }), h('button', { className: 'solid' }, '新增標籤'));
  const move = (i, d) => { const n = [...tags]; [n[i], n[i + d]] = [n[i + d], n[i]]; run(n); };
  const rows = tags.map((t, i) => {
    const input = h('input', { value: t, maxLength: 30, 'aria-label': `「${t}」改名`, onkeydown: e => { if (e.key === 'Enter') input.blur(); if (e.key === 'Escape') { input.value = t; input.blur(); } }, onchange: async () => {
      const name = input.value.trim(), bad = check(name, t);
      if (bad) { msg.textContent = bad; input.value = t; return; }
      if (name !== t && !await run(tags.map(x => x === t ? name : x), swap(t, name))) input.value = t;
    } });
    const del = h('button', { className: 'danger', onclick: () => {
      if (!del.classList.contains('sure')) { del.classList.add('sure'); del.textContent = '確定刪除'; return; }
      run(tags.filter(x => x !== t), swap(t, ''));
    } }, '刪除');
    return h('li', {}, input, h('a', { href: tagHref(t) }, artists.filter(a => inTag(a, t)).length + ' 位'),
      h('button', { disabled: i === 0, 'aria-label': `「${t}」往前移`, onclick: () => move(i, -1) }, '↑'), h('button', { disabled: i === tags.length - 1, 'aria-label': `「${t}」往後移`, onclick: () => move(i, 1) }, '↓'), del);
  });
  $('main').replaceChildren(back, h('div', { className: 'head' }, h('div', { className: 'info' }, h('h1', {}, '帳號區'), h('p', { className: 'bio' }, store.local ? '試用模式' : user.email)),
    ...(store.local ? [] : [h('button', { onclick: () => { store.logout(); location.hash = '#/'; } }, '登出')])),
    h('h2', { className: 'sub' }, '標籤分類'), form, msg,
    tags.length ? h('ul', { className: 'taglist' }, rows) : h('p', { className: 'hint' }, '還沒有標籤。新增後會出現在主頁上方，點進去就是那個分區。'),
    ...(tags.length ? [h('p', { className: 'hint' }, '直接改文字就能改名，箭頭調整主頁上的順序。刪除標籤不會刪掉繪師。')] : []));
}
const alertMsg = t => { const m = $('headMsg'); if (m) m.textContent = t; else say(t, true); };

function tile(it, open, extra) {
  const r = it.w && it.h ? Math.min(2.6, Math.max(.45, it.w / it.h)) : 1;
  const el = h('div', { className: 'pic' + (it.veil ? ' veil' : ''), style: `flex:${r * 100} 1 calc(${r} * var(--rowh));aspect-ratio:${r}` });
  const tip = it.veil ? '敏感內容' : it.video ? '影片' : '';
  el.append(h('button', { 'aria-label': it.video ? '在 X 看影片' : '放大圖片', onclick: () => {
    if (it.veil) { it.veil = false; el.classList.remove('veil'); const t = el.querySelector('.tip'); if (t) it.video ? t.textContent = '影片' : t.remove(); return; }
    if (it.video) window.open(it.post, '_blank', 'noopener'); else open(it);
  } }, img(sized(it.src, 'small'))));
  if (tip) el.append(h('span', { className: 'tip' }, tip));
  if (extra) el.append(extra);
  return el;
}

function wallX(root, a, my) {
  const c = xOf(a.x); if (a.xid) c.id ||= a.xid;
  const grid = h('div', { className: 'wall' }), foot = h('div');
  root.replaceChildren(grid, foot);
  let n = 0;
  const live = () => my === token;
  const draw = () => {
    grid.append(...c.items.slice(n).map(it => tile(it, x => openBox(c.items.filter(i => !i.video && !i.veil), x)))); n = c.items.length;
    foot.replaceChildren(c.partial ? h('div', { className: 'state' }, h('p', {}, '目前只讀得到最近幾則貼文的圖片。'), h('div', { className: 'acts' }, h('button', { onclick: () => { Object.assign(c, { items: [], seen: new Set(), cursor: null, done: false, started: false, partial: false }); n = 0; grid.replaceChildren(); more(); } }, '重新讀取完整圖片'))) : c.done ? (n ? '' : h('p', { className: 'state' }, '這個帳號沒有公開的圖片。')) : h('div', { className: 'more' }, h('button', { onclick: more }, '載入更多')));
    keep();
  };
  // 擁有者瀏覽時，順便更新名單上的縮圖與頭像
  const keep = () => {
    const now = cur(); if (!now || !live()) return;
    const cover = coverOf(c), av = c.user && safe(c.user.avatar_url);
    if (now === temp) { temp.cover = cover; if (av) temp.avatar = av; if (temp.name === '@' + a.x && c.user) { temp.name = c.user.name; temp.bio = c.user.description || ''; } renderArtist(temp); return; }
    const p = {};
    if (cover.length && JSON.stringify(cover) !== JSON.stringify(now.cover)) p.cover = cover;
    if (av && av !== now.avatar) p.avatar = av;
    if (c.id && c.id !== now.xid) p.xid = c.id;
    if (now.name === '@' + a.x && c.user && c.user.name) p.name = c.user.name;
    if (owner() && Object.keys(p).length) store.update(now.id, p).catch(() => {});
    if (owner() && !now.skeb && !c.full) xUser(a.x).then(u => { if (live() && skebIn(u)) renderArtist(cur()); }).catch(() => {});   // 顯示「直接連接」
  };
  async function more() {
    foot.replaceChildren(h('p', { className: 'state', role: 'status' }, '載入圖片中…'));
    try { await xMore(c); if (live()) draw(); }
    catch (e) {
      if (!live()) return;
      foot.replaceChildren(h('div', { className: 'state' },
        h('p', {}, e.locked ? '這是不公開的帳號，讀不到圖片。' : e.gone ? `X 上找不到 @${a.x}，可能改名、停用或打錯字。` : '圖片讀取服務現在不穩定，不是帳號的問題。請過一下再試。'),
        h('div', { className: 'acts' }, h('button', { className: 'solid', onclick: more }, '重試'),
          h('button', { onclick: () => foot.replaceChildren(h('iframe', { className: 'fb', title: 'X 官方時間軸', width: 500, height: 900, src: 'https://syndication.twitter.com/srv/timeline-profile/screen-name/' + encodeURIComponent(a.x) }), h('p', { className: 'hint' }, 'X 的官方嵌入通常要先在這個瀏覽器登入 X 才看得到內容。')) }, '改用 X 官方嵌入'),
          h('a', { href: `https://x.com/${a.x}/media`, target: '_blank', rel: 'noopener noreferrer' }, '到 X 看圖片'))));
    }
  }
  if (c.started) draw(); else more();
}

function fbFrame(kind, href, w, ht) {
  const s = new URLSearchParams(kind === 'page' ? { href, tabs: 'timeline', width: w, height: ht, small_header: 'true', adapt_container_width: 'true', hide_cover: 'true', show_facepile: 'false' } : { href, width: w, show_text: 'false' });
  return h('iframe', { className: 'fb', title: 'Facebook 內容', width: w, height: ht, loading: 'lazy', allow: 'encrypted-media; picture-in-picture; web-share', src: `https://www.facebook.com/plugins/${kind}.php?${s}` });
}
function wallFB(root, a) {
  const w = Math.max(180, Math.min(500, root.clientWidth || 500));
  root.replaceChildren(fbFrame('page', a.fb, w, 1000),
    h('p', { className: 'hint' }, '這裡一片空白？Facebook 只開放嵌入公開的粉絲專頁。個人檔案、有年齡或地區限制的專頁不會顯示，請改到 ', h('a', { href: a.fb + (a.fb.includes('?') ? '&sk=photos' : '/photos'), target: '_blank', rel: 'noopener noreferrer' }, 'Facebook 的相片頁'), ' 看，喜歡的圖可以收進「精選」。'));
}

/* ---------- 精選 ---------- */
async function makePost(raw) {
  const p = parse(raw);
  if (p.error) throw new Error(p.error);
  if (!p.post) throw new Error('請貼單篇貼文的連結。');
  if (p.type === 'fb') return { t: 'fb', url: p.post };
  const url = `https://x.com/${p.handle || 'i'}/status/${p.post}`;
  try {
    const s = (await api('/2/status/' + p.post)).status;
    const m = mediaOf(s).map(({ src, w, h, veil, video }) => ({ src, w, h, veil: !!veil, video: !!video }));
    if (m.length) return { t: 'x', url, m };
  } catch {}
  return { t: 'x', url, id: p.post, m: [] };
}
async function addPost(a, post) {
  const now = artists.find(x => x.id === a.id) || a, posts = now.posts || [];
  if (posts.some(x => x.url === post.url)) throw new Error('這篇已經在精選裡了。');
  await store.update(a.id, { posts: [post, ...posts] });
}
async function shrink(file) {
  const bmp = await createImageBitmap(file).catch(() => { throw new Error('讀不到這張圖片，請換成 JPG 或 PNG。'); });
  for (let max = 1600, qy = .86; ; max *= .8, qy -= .05) {
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height)), c = h('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
    const g = c.getContext('2d'); g.fillStyle = '#fafafa'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    const src = c.toDataURL('image/jpeg', Math.max(.5, qy));
    if (src.length < 900000) return { src, w: c.width, h: c.height, at: Date.now() };
  }
}
function wallPick(root, a, my) {
  const live = () => my === token, posts = a.posts || [], grid = h('div', { className: 'wall' }), emb = h('div', { className: 'embeds' }), msg = h('p', { className: 'hint', role: 'status' });
  const rm = fn => owner() ? h('button', { className: 'rm', 'aria-label': '移除', title: '移除', onclick: () => fn().catch(e => { msg.textContent = fail(e); }) }, '✕') : null;
  const drop = p => () => store.update(a.id, { posts: posts.filter(x => x !== p) });
  const shots = posts.flatMap(p => (p.m || []).map(m => ({ ...m, post: p.url, text: '', saved: true, p })));
  const view = [...shots];
  const open = it => openBox(view.filter(i => !i.video && !i.veil), it);
  grid.append(...shots.filter(i => safe(i.src)).map(it => tile(it, open, rm(drop(it.p)))));
  for (const p of posts.filter(p => !(p.m || []).length)) {
    const w = Math.max(280, Math.min(400, root.clientWidth || 400));
    emb.append(h('div', {}, h('div', { className: 'bar' }, h('a', { href: p.url, target: '_blank', rel: 'noopener noreferrer' }, '看原文'), owner() && h('button', { onclick: () => drop(p)().catch(e => { msg.textContent = fail(e); }) }, '移除')),
      p.t === 'fb' ? fbFrame('post', p.url, w, 520) : h('iframe', { className: 'fb', title: 'X 貼文', width: w, height: 520, loading: 'lazy', src: 'https://platform.twitter.com/embed/Tweet.html?dnt=true&id=' + encodeURIComponent(p.id || '') })));
  }
  root.replaceChildren();
  if (owner()) {
    const file = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: async () => {
      const files = [...file.files]; file.value = '';
      try { for (const [i, f] of files.entries()) { msg.textContent = `上傳中 ${i + 1}/${files.length}`; await store.addPic(a.id, await shrink(f)); } wallKey = ''; if (live()) renderArtist(cur()); }
      catch (e) { msg.textContent = fail(e); }
    } });
    const form = h('form', { className: 'add', onsubmit: async e => {
      e.preventDefault(); const i = form.elements.u, b = form.querySelector('.solid'); b.disabled = true; msg.textContent = '讀取貼文中…';
      try { await addPost(a, await makePost(i.value)); } catch (err) { msg.textContent = fail(err); } finally { b.disabled = false; }
    } }, h('input', { name: 'u', 'aria-label': '貼文連結', placeholder: '貼上單篇 X 或 Facebook 貼文連結' }), h('button', { className: 'solid' }, '收藏貼文'), h('button', { type: 'button', onclick: () => file.click() }, '上傳圖片'), file);
    root.append(form);
  }
  root.append(msg, grid, emb);
  if (owner()) store.pics(a.id).then(list => {
    if (!live()) return;
    grid.append(...list.map(p => { const it = { ...p, text: '自己上傳，只有你看得到', saved: true }; view.push(it); return tile(it, open, rm(async () => { await store.delPic(a.id, p.id); wallKey = ''; if (live()) renderArtist(cur()); })); }));
    if (!list.length && !posts.length) msg.textContent = '還沒有精選。貼上喜歡的貼文，或上傳圖片。';
  }).catch(e => { if (live()) msg.textContent = fail(e); });
}

/* ---------- 放大檢視 ---------- */
let set = [], at = 0;
function openBox(list, it) { set = list; at = Math.max(0, list.indexOf(it)); show(); if (!$('box').open) $('box').showModal(); }
function show() {
  const it = set[at], a = cur();
  $('boxImg').src = sized(it.src, 'large');
  $('boxText').textContent = it.text || '';
  $('boxSrc').hidden = !safe(it.post); if (safe(it.post)) $('boxSrc').href = it.post;
  const can = owner() && a && a !== temp && !it.saved && it.post;
  $('boxPick').hidden = !can; $('boxPick').disabled = false; $('boxPick').textContent = '收進精選';
  document.querySelector('.prev').hidden = at === 0; document.querySelector('.next').hidden = at >= set.length - 1;
}
const step = d => { if (set[at + d]) { at += d; show(); } };
$('box').addEventListener('click', e => { const act = e.target.dataset.act; if (act === 'close') $('box').close(); else if (act === 'prev') step(-1); else if (act === 'next') step(1); });
$('box').addEventListener('keydown', e => { if (e.key === 'ArrowLeft') step(-1); if (e.key === 'ArrowRight') step(1); });
$('box').addEventListener('close', () => { $('boxImg').removeAttribute('src'); });
let tx = null;
$('boxImg').addEventListener('touchstart', e => { tx = e.touches.length === 1 ? e.touches[0].clientX : null; }, { passive: true });
$('boxImg').addEventListener('touchend', e => { if (tx == null) return; const d = e.changedTouches[0].clientX - tx; if (Math.abs(d) > 50) step(d < 0 ? 1 : -1); tx = null; });
$('boxPick').onclick = async () => {
  const it = set[at], b = $('boxPick'); b.disabled = true;
  try { await addPost(cur(), { t: 'x', url: it.post, m: set.filter(i => i.post === it.post).map(({ src, w, h }) => ({ src, w, h, veil: !!it.nsfw, video: false })) }); b.textContent = '已收進精選'; }
  catch (e) { b.textContent = '已在精選'; if (!/已經/.test(e.message)) b.textContent = '儲存失敗'; }
};

/* ---------- 貼上連結 ---------- */
const same = p => artists.find(a => p.type === 'x' ? p.handle && (a.x || '').toLowerCase() === p.handle.toLowerCase() : p.page && (a.fb || '').toLowerCase() === p.page.toLowerCase());
const fromLink = p => ({ ...blank(), tags: tag && tag !== NONE ? [tag] : [], ...(p.type === 'x' ? { x: p.handle, name: '@' + p.handle } : { fb: p.page, name: fbName(p.page) }) });
$('paste').onsubmit = async e => {
  e.preventDefault();
  const parts = $('url').value.split(/(?=https?:\/\/)|\s+/).map(s => s.trim()).filter(Boolean);
  if (!store) return;
  if (parts.length > 1) { $('url').value = ''; return openBulk(parts.join('\n')); }
  const p = parse(parts[0]);
  if (p.error) return say(p.error, true);
  if (!(p.handle || p.page)) return say('從這則貼文看不出是誰，請改貼繪師的個人頁或專頁連結。', true);
  say(''); $('url').value = '';
  const old = same(p);
  tab = p.type;
  if (old) { say('已經在名單裡了。'); location.hash = '#/a/' + old.id; return; }
  temp = { ...fromLink(p), id: 'preview' }; wallKey = '';
  if (location.hash === '#/a/preview') render(); else location.hash = '#/a/preview';
  if (temp.x) { const t = temp; xUser(t.x).then(u => { if (u && temp === t) { t.name = u.name || t.name; t.bio = u.description || ''; t.skeb ||= skebIn(u); t.avatar = safe(u.avatar_url) || t.avatar; if (cur() === t) renderArtist(t); } }).catch(() => {}); }
};
async function saveTemp(e) {
  e.target.disabled = true;
  const { bio, ...d } = strip(temp);
  try { const id = await store.add({ ...d, at: Date.now() }); location.hash = '#/a/' + id; if (d.fb) say('已加入。可以按「編輯」改成繪師的名字。'); }
  catch (err) { e.target.disabled = false; alertMsg(fail(err)); }
}

/* ---------- 一次匯入：一行一位繪師 ---------- */
let bulkRun = null;   // 匯入進行中才有值
function readLine(line) {
  const d = { x: '', fb: '', skeb: '' }, words = [];
  let skipped = 0, why = '';
  for (const t of line.split(/[\s,，、]+|(?=https?:\/\/)/).filter(Boolean)) {
    if (/skeb\.jp\//i.test(t)) { const n = parseSkeb(t); if (n) d.skeb ||= n; else skipped++; continue; }
    const p = parse(t);
    if (p.handle) d.x ||= p.handle;
    else if (p.page) d.fb ||= p.page;
    else if (/^@|[/.]\w/.test(t)) { skipped++; why = p.error || '從這個連結看不出是誰，請改貼個人頁或專頁連結。'; }
    else words.push(t);
  }
  if (!d.x && !d.fb) return { error: why || (d.skeb ? '只有 Skeb 連結，請在同一行加上 X 或 Facebook 連結。' : '沒有連結。') };
  return { ...d, name: words.join(' ').slice(0, 80), skipped };
}
function openBulk(text = '') {
  $('bulkText').value = text; $('bulkMsg').textContent = ''; $('bulkBad').replaceChildren();
  $('bulkTag').textContent = tag && tag !== NONE ? `這批繪師會放進「${tag}」分區。` : '';
  bulkCount(); if (!$('bulk').open) $('bulk').showModal(); $('bulkText').focus();
}
const bulkLines = () => $('bulkText').value.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
const bulkCount = () => { const n = bulkLines().length; $('bulkGo').textContent = n ? `匯入 ${n} 位` : '匯入'; $('bulkGo').disabled = !n; };
$('bulkText').oninput = bulkCount;
$('bulkOpen').onclick = () => openBulk();
$('bulkStop').onclick = () => { if (bulkRun) { bulkRun.stop = true; $('bulkStop').disabled = true; } else $('bulk').close(); };
$('bulk').addEventListener('cancel', e => { if (bulkRun) e.preventDefault(); });
// 在上面的單行欄位貼上多行時，自動改用一次匯入
$('url').addEventListener('paste', e => {
  const t = (e.clipboardData.getData('text') || '').trim();
  if (/\S\s*\n\s*\S/.test(t)) { e.preventDefault(); openBulk(t); }
});
$('bulkForm').onsubmit = async e => {
  e.preventDefault(); if (bulkRun) return;
  const run = bulkRun = { stop: false }, base = Date.now(), jobs = [], bad = [], seen = [];
  let had = 0, skipped = 0, ok = 0, thin = 0, done = 0, broke = '';
  bulkLines().forEach((line, i) => {
    const d = readLine(line);
    if (d.error) return bad.push([line, d.error]);
    const dup = list => list.some(a => d.x && (a.x || '').toLowerCase() === d.x.toLowerCase() || d.fb && (a.fb || '').toLowerCase() === d.fb.toLowerCase());
    if (dup(artists) || dup(seen)) { had++; return; }
    seen.push(d); skipped += d.skipped; jobs.push({ line, d, at: base - i });   // 照貼上的順序由上往下排
  });
  $('bulkText').disabled = $('bulkGo').disabled = true; $('bulkStop').textContent = '停止'; $('bulkBad').replaceChildren();
  const queue = [...jobs], left = [], step = () => { $('bulkMsg').textContent = `匯入中 ${done}/${jobs.length}`; };
  step();
  const work = async () => {
    for (let job; (job = queue.shift());) {
      if (run.stop) { left.push(job); continue; }
      const { d } = job, a = { ...blank(), at: job.at, tags: tag && tag !== NONE ? [tag] : [], x: d.x, fb: d.fb, skeb: d.skeb, name: d.name || (d.x ? '@' + d.x : fbName(d.fb)) };
      if (d.x) {
        const c = xOf(d.x), u = await xUser(d.x).catch(() => null);
        if (u && !u.protected && !c.started) await xMore(c).catch(() => {});
        a.cover = coverOf(c);
        if (u) { a.name = d.name || u.name || a.name; a.avatar = safe(u.avatar_url) || ''; a.xid = c.id; a.skeb ||= skebIn(u); } else thin++;
      }
      try { await store.add(a); ok++; } catch (err) { run.stop = true; broke = fail(err); left.push(job); continue; }
      done++; step();
    }
  };
  await Promise.all([work(), work()]);
  bulkRun = null; healed = new Set(); heal();
  left.sort((a, b) => b.at - a.at);
  $('bulkText').disabled = $('bulkStop').disabled = false; $('bulkStop').textContent = '關閉';
  $('bulkText').value = [...bad.map(b => b[0]), ...left.map(l => l.line)].join('\n'); bulkCount();
  $('bulkMsg').textContent = [`已匯入 ${ok} 位。`, had && `${had} 位已經在名單裡，沒有重複加入。`, thin && `${thin} 位暫時讀不到 X 資料，關閉後會自動再補讀。`,
    skipped && `略過 ${skipped} 個不支援的連結。`, left.length && `${left.length} 位還沒匯入，留在上面。`, bad.length && `${bad.length} 行讀不懂，留在上面：`].filter(Boolean).join('');
  $('bulkBad').replaceChildren(...(broke ? [h('li', {}, broke)] : []), ...bad.map(([l, w]) => h('li', {}, h('b', {}, l), ' ' + w)));
};

/* ---------- 自動補讀名單裡缺的名字、頭像、縮圖 ---------- */
let healed = new Set(), healing = false;
const lacks = a => a.x && (a.name === '@' + a.x || !a.avatar || !(a.cover || []).length && !a.nopic);
async function heal() {
  if (healing || bulkRun || !owner()) return;
  healing = true; const who = user, live = () => user === who && !bulkRun;
  const todo = () => artists.filter(a => lacks(a) && !healed.has(a.id));
  const total = todo().length; let n = 0, a;
  while (live() && (a = todo()[0])) {
    healed.add(a.id); healSay(`補讀繪師資料 ${++n}/${Math.max(total, n)}`);
    const c = xOf(a.x), p = {}; if (a.xid) c.id ||= a.xid;
    const u = await xUser(a.x).catch(() => null);
    if (u && !u.protected && !c.started) await xMore(c).catch(() => {});
    const now = artists.find(x => x.id === a.id);
    if (!live()) break;
    if (!now || now.x !== a.x) continue;
    if (u) { if (now.name === '@' + now.x && u.name) p.name = u.name; if (safe(u.avatar_url) && u.avatar_url !== now.avatar) p.avatar = u.avatar_url; if (!now.skeb && !now.avatar && skebIn(u)) p.skeb = skebIn(u); }
    if (c.id && c.id !== now.xid) p.xid = c.id;
    const cover = coverOf(c); if (cover.length && !(now.cover || []).length) p.cover = cover;
    if (!cover.length && (c.started && !c.partial || u && u.protected)) p.nopic = true;   // 真的沒有可用的圖，不用每次重讀
    if (Object.keys(p).length) await store.update(now.id, p).catch(() => {});
    if (todo().length) await wait(400);
  }
  healing = false;
  if (!live()) return user !== who && loaded ? heal() : undefined;
  const left = artists.filter(lacks).length;
  healSay(left ? `${left} 位還讀不到資料` : '', left);
}
function healSay(t, retry) {
  $('heal').replaceChildren(...(t ? [h('span', {}, t)] : []), ...(retry ? [h('button', { type: 'button', onclick: () => { healed = new Set(); heal(); } }, '再試一次')] : []));
}

/* ---------- 編輯 ---------- */
let editing = null;
function openEdit(a) {
  editing = a; const f = $('editForm').elements;
  f.name.value = a.name; f.x.value = a.x ? 'https://x.com/' + a.x : ''; f.fb.value = a.fb || ''; f.skeb.value = a.skeb ? skebUrl(a.skeb) : ''; f.note.value = a.note || '';
  $('editMsg').textContent = ''; $('del').textContent = '刪除繪師'; $('del').classList.remove('sure'); $('edit').showModal();
}
$('cancel').onclick = () => $('edit').close();
$('editForm').onsubmit = async e => {
  e.preventDefault(); const f = e.target.elements, p = { name: f.name.value.trim() || editing.name, note: f.note.value.trim(), x: '', fb: '', skeb: '' };
  if (f.x.value.trim()) { const r = parse(f.x.value); if (r.type !== 'x' || !r.handle) return $('editMsg').textContent = 'X 連結：' + (r.error || '請貼繪師的 X 個人頁連結。'); p.x = r.handle; }
  if (f.fb.value.trim()) { const r = parse(f.fb.value); if (r.type !== 'fb' || !r.page) return $('editMsg').textContent = 'Facebook 連結：' + (r.error || '請貼繪師的專頁連結。'); p.fb = r.page; }
  if (f.skeb.value.trim()) { p.skeb = parseSkeb(f.skeb.value); if (!p.skeb) return $('editMsg').textContent = 'Skeb 連結：請貼個人頁連結，例如 https://skeb.jp/@帳號'; }
  if (p.x.toLowerCase() !== (editing.x || '').toLowerCase()) p.cover = [], p.avatar = '', p.xid = '';
  try { await store.update(editing.id, p); $('edit').close(); } catch (err) { $('editMsg').textContent = fail(err); }
};
$('del').onclick = async () => {
  if (!$('del').classList.contains('sure')) { $('del').classList.add('sure'); $('del').textContent = '再按一次確定刪除'; return; }
  try { await store.remove(editing.id); $('edit').close(); location.hash = '#/'; } catch (err) { $('editMsg').textContent = fail(err); }
};

/* ---------- 啟動 ---------- */
$('q').oninput = e => { q = e.target.value.trim().toLowerCase(); if (cur() && innerWidth > 800) renderSide(); else render(); };
window.addEventListener('hashchange', () => { $('main').replaceChildren(); wallKey = ''; scrollTo(0, 0); render(); });
(async () => {
  render();
  const cfg = window.FIREBASE_CONFIG || {};
  try { store = cfg.apiKey ? await fireStore(cfg) : localStore(); }
  catch (e) { loadErr = '連不上 Firebase，請檢查網路後重新整理。'; return render(); }
  store.start(l => { const first = !loaded; artists = l; loaded = true; loadErr = ''; render(); if (first) heal(); }, u => {
    // 換帳號或登出時，先清掉上一個人的畫面和資料
    user = u; authReady = true; artists = []; tagList = []; tagErr = false; temp = null; tag = q = ''; $('q').value = $('url').value = ''; say('');
    loaded = false; loadErr = ''; editing = null; healed = new Set(); healSay(''); for (const d of document.querySelectorAll('dialog[open]')) d.close();
    $('main').replaceChildren(); wallKey = ''; token++; render();
  },
    e => { loadErr = '讀不到名單：請確認 Firestore 已建立，且 firestore.rules 已發布。'; render(); },
    (t, err) => { tagList = t; tagErr = !!err; render(); });
})();
})();
