'use strict';
/* خيشة هوم: تطبيق إدارة المنتجات والأوردرات والأرباح. البيانات على الموبايل في IndexedDB. */
const STATUSES = ['جديد', 'بيتجهز', 'اتشحن', 'اتسلم', 'مرتجع', 'ملغي'];
const SOURCES = ['فيسبوك', 'انستجرام', 'تيك توك', 'واتساب', 'معارف'];
const AR = '٠١٢٣٤٥٦٧٨٩';
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (s) => { const t = String(s || '').replace(/[٠-٩]/g, (d) => AR.indexOf(d)).replace(/[٫,]/g, '.').replace(/[^0-9.\-]/g, ''); const v = parseFloat(t); return isFinite(v) ? v : 0; };
const norm = (s) => String(s || '').replace(/[٠-٩]/g, (d) => AR.indexOf(d)).trim().toUpperCase();
const money = (v) => (Math.round(v * 100) / 100).toLocaleString('en-US') + ' ج';
const today = () => new Date().toLocaleDateString('en-CA');

/* ---------- IndexedDB ---------- */
let db;
function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('khaisha', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('products', { keyPath: 'c' });
      d.createObjectStore('orders', { keyPath: 'id', autoIncrement: true });
      d.createObjectStore('expenses', { keyPath: 'id', autoIncrement: true });
    };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
const tx = (store, mode, fn) => new Promise((res, rej) => { const t = db.transaction(store, mode); const s = t.objectStore(store); const out = fn(s); t.oncomplete = () => res(out && out.result !== undefined ? out.result : undefined); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
const getAll = (store) => new Promise((res, rej) => { const q = db.transaction(store).objectStore(store).getAll(); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
const put = (store, obj) => new Promise((res, rej) => { const t = db.transaction(store, 'readwrite'); const q = t.objectStore(store).put(obj); t.oncomplete = () => res(q.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
const del = (store, key) => tx(store, 'readwrite', (s) => s.delete(key));
const clear = (store) => tx(store, 'readwrite', (s) => s.clear());

let products = [], orders = [], expenses = [];
const imgUrls = {};
function imgUrl(p) { if (!p.img) return ''; const k = p.c + ':' + (p.imgAt || 0); if (!imgUrls[k]) imgUrls[k] = URL.createObjectURL(p.img); return imgUrls[k]; }
async function reload() { [products, orders, expenses] = await Promise.all([getAll('products'), getAll('orders'), getAll('expenses')]); products.sort((a, b) => a.c.localeCompare(b.c, 'en', { numeric: true })); }
const findP = (code) => products.find((p) => norm(p.c) === norm(code));

/* ---------- calculations ---------- */
function calc(o) {
  let sale = 0, cost = 0;
  for (const l of o.l) { sale += l.s * l.q; cost += l.w * l.q; }
  return { sale, cost, collect: sale - o.disc + o.sf, margin: sale - cost - o.disc + o.sf - o.sc };
}
function prepText(o) {
  const lines = o.l.map((l) => `- ${l.c} ${l.n || ''} × ${l.q}${l.col ? ' | لون: ' + l.col : ''}${l.sz ? ' | مقاس: ' + l.sz : ''}`).join('\n');
  return `أوردر #${o.id} (${o.d})\nالاسم: ${o.n}\nالموبايل: ${o.p}\nالمحافظة: ${o.g}\nالعنوان: ${o.a}\n${lines}\nالمطلوب تحصيله: ${money(calc(o).collect)}`;
}

/* ---------- UI helpers ---------- */
let tab = 'orders', filter = 'الكل', month = today().slice(0, 7), openOrders = {};
let editing = null, draftLines = [], pendingImg = null, confirmKey = '';
function toast(m) { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2600); }
const chips = (arr, cur, act) => `<div class="chips">${arr.map((x) => `<button class="chip ${x === cur ? 'on' : ''}" data-act="${act}" data-v="${esc(x)}">${esc(x)}</button>`).join('')}</div>`;
const kv = (k, v) => `<div class="kv"><span>${esc(k)}</span><b>${esc(v)}</b></div>`;

function render() {
  document.querySelectorAll('#bar button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  $('#sub').textContent = { orders: 'الأوردرات', new: 'أوردر جديد', products: 'المنتجات', accounts: 'الحسابات والمصروفات', more: 'المزيد' }[tab];
  const v = $('#view');
  v.innerHTML = { orders: viewOrders, new: viewNew, products: viewProducts, accounts: viewAccounts, more: viewMore }[tab]();
  if (tab === 'products') updateNet();
  if (tab === 'new') drawLines();
}

/* ---------- Orders ---------- */
function viewOrders() {
  const list = orders.filter((o) => filter === 'الكل' || o.st === filter).slice().sort((a, b) => b.id - a.id);
  let h = chips(['الكل', ...STATUSES], filter, 'filter');
  if (!list.length) h += `<div class="empty">${orders.length ? 'مفيش أوردرات بالحالة دي.' : 'لسه مفيش أوردرات. اضغط «أوردر جديد» عشان تسجل أول واحد.'}</div>`;
  for (const o of list) {
    const c = calc(o), open = openOrders[o.id];
    h += `<div class="card"><div class="head" data-act="toggle" data-id="${o.id}"><div><b>#${o.id} · ${esc(o.n)}</b><div class="muted">${esc(o.d)} · ${esc(o.g || '')}</div></div><div><span class="pill s-${o.st}">${o.st}</span><div class="muted" style="text-align:end">${money(c.collect)}</div></div></div>`;
    if (open) {
      h += kv('الموبايل', o.p || '-') + kv('المحافظة', o.g || '-') + kv('العنوان', o.a || '-') + kv('المصدر', o.src) + kv('التحصيل', money(c.collect)) + kv('صافي الربح', money(c.margin));
      h += '<h2 style="font-size:15px">المنتجات</h2>';
      for (const l of o.l) { const p = findP(l.c); h += `<div class="prod" style="margin-bottom:8px">${p && p.img ? `<img class="thumb" src="${imgUrl(p)}" alt="">` : ''}<div class="info"><b>${esc(l.c)} · ${esc(l.n || '')} × ${l.q}</b><small>${esc([l.col && 'لون: ' + l.col, l.sz && 'مقاس: ' + l.sz].filter(Boolean).join(' · '))}</small></div></div>`; }
      h += `<label>الحالة</label><select data-act="status" data-id="${o.id}">${STATUSES.map((s) => `<option ${s === o.st ? 'selected' : ''}>${s}</option>`).join('')}</select>`;
      h += `<button class="btn sec" data-act="copyprep" data-id="${o.id}">انسخ بيانات التجهيز (للمصنع)</button>`;
      h += confirmKey === 'o' + o.id ? `<button class="btn ghost" data-act="delorder" data-id="${o.id}">تأكيد الحذف</button>` : `<button class="btn ghost" data-act="askdel" data-key="o${o.id}">حذف الأوردر</button>`;
    }
    h += '</div>';
  }
  return h;
}

/* ---------- New order ---------- */
function viewNew() {
  if (!products.length) return '<div class="card empty">الأوردر بيتسجل بكود المنتج. ضيف منتجاتك الأول من تبويب «المنتجات».</div>';
  let h = '<h2>المنتجات في الأوردر</h2><div class="card">';
  h += `<label>كود المنتج</label><input id="lc" list="codes" autocomplete="off" inputmode="text" placeholder="مثال: A1"><datalist id="codes">${products.map((p) => `<option value="${esc(p.c)}">${esc(p.n)}</option>`).join('')}</datalist><div id="lcinfo" class="muted"></div>`;
  h += `<div class="row2"><div><label>الكمية</label><input id="lq" value="1" inputmode="numeric"></div><div><label>اللون</label><input id="lcol"></div></div><label>المقاس</label><input id="lsz">`;
  h += `<button class="btn sec" data-act="addline">إضافة للأوردر</button><div id="lines"></div></div>`;
  h += `<h2>بيانات العميل</h2><div class="card"><label>الاسم</label><input id="n"><label>الموبايل</label><input id="p" inputmode="tel"><div class="row2"><div><label>المحافظة</label><input id="g"></div><div><label>جه منين؟</label><select id="src">${SOURCES.map((s) => `<option>${s}</option>`).join('')}</select></div></div><label>العنوان</label><input id="a"></div>`;
  h += `<h2>الفلوس</h2><div class="card"><div class="row2"><div><label>شحن على العميل</label><input id="sf" inputmode="numeric"></div><div><label>خصم</label><input id="disc" inputmode="numeric"></div></div><label>تكلفة الشحن علينا (فاضي = الشحن على العميل بالكامل)</label><input id="sc" inputmode="numeric"><div id="tot" style="margin-top:10px"></div><button class="btn" data-act="saveorder">حفظ الأوردر</button></div>`;
  return h;
}
function drawLines() {
  const el = $('#lines'); if (!el) return;
  el.innerHTML = draftLines.map((l, i) => `<div class="kv"><span>${esc(l.c)} · ${esc(l.n)} × ${l.q}${l.col ? ' · ' + esc(l.col) : ''}${l.sz ? ' · ' + esc(l.sz) : ''}</span><b>${money(l.s * l.q)} <button class="chip" data-act="rmline" data-i="${i}">شيل</button></b></div>`).join('');
  updateTotals();
}
function orderFromForm() {
  const sf = num($('#sf').value);
  return { d: today(), n: $('#n').value.trim(), p: $('#p').value.trim(), g: $('#g').value.trim(), a: $('#a').value.trim(), src: $('#src').value, l: draftLines.slice(), disc: num($('#disc').value), sf, sc: $('#sc').value.trim() === '' ? sf : num($('#sc').value), st: 'جديد' };
}
function updateTotals() { const t = $('#tot'); if (!t) return; const c = calc(orderFromForm()); t.innerHTML = kv('المطلوب من العميل', money(c.collect)) + kv('صافي الربح', money(c.margin)); }

/* ---------- Products ---------- */
function viewProducts() {
  const e = editing ? products.find((p) => p.c === editing) || {} : {};
  let h = `<h2>${editing ? 'تعديل ' + esc(editing) : 'منتج جديد'}</h2><div class="card">`;
  h += `<label>صورة المنتج</label><div class="photo-pick"><img id="pimg" class="thumb" ${e.img ? `src="${imgUrl(e)}"` : 'style="visibility:hidden"'} alt=""><input id="pfile" type="file" accept="image/*"></div>`;
  h += `<label>الكود</label><input id="pc" value="${esc(e.c || '')}" ${editing ? 'readonly' : ''} placeholder="مثال: A1"><label>اسم المنتج</label><input id="pn" value="${esc(e.n || '')}">`;
  h += `<div class="row2"><div><label>سعر الجملة (من المصنع)</label><input id="pw" inputmode="decimal" value="${e.w != null ? e.w : ''}"></div><div><label>سعر البيع</label><input id="ps" inputmode="decimal" value="${e.s != null ? e.s : ''}"></div></div><div id="net" style="margin-top:10px"></div>`;
  h += `<label>المقاسات</label><input id="psz" value="${esc(e.sz || '')}"><label>الألوان</label><input id="pcol" value="${esc(e.col || '')}"><label>تفاصيل (خامة، أبعاد…)</label><input id="pdt" value="${esc(e.dt || '')}">`;
  h += `<button class="btn" data-act="saveprod">${editing ? 'حفظ التعديل' : 'إضافة المنتج'}</button>${editing ? '<button class="btn sec" data-act="cancelprod">إلغاء</button>' : ''}</div>`;
  h += `<h2>المنتجات (${products.length})</h2>`;
  if (!products.length) h += '<div class="empty">لسه مفيش منتجات. ضيف أول منتج من فوق.</div>';
  for (const p of products) {
    h += `<div class="card"><div class="prod">${p.img ? `<img class="thumb" src="${imgUrl(p)}" alt="">` : '<div class="thumb"></div>'}<div class="info"><b>${esc(p.c)} · ${esc(p.n)}</b><small>جملة ${money(p.w)} · بيع ${money(p.s)}</small><small>صافي ${money(p.s - p.w)}${p.s > 0 ? ` (${Math.round(((p.s - p.w) / p.s) * 100)}٪)` : ''}</small><small>${esc([p.col, p.sz, p.dt].filter(Boolean).join(' · '))}</small></div></div>`;
    h += `<button class="btn sec sm" data-act="editprod" data-c="${esc(p.c)}">تعديل</button>` + (confirmKey === 'p' + p.c ? `<button class="btn ghost sm" data-act="delprod" data-c="${esc(p.c)}">تأكيد الحذف</button>` : `<button class="btn ghost sm" data-act="askdel" data-key="p${esc(p.c)}">حذف</button>`) + '</div>';
  }
  return h;
}
function updateNet() { const n = $('#net'); if (!n) return; const w = num($('#pw').value), s = num($('#ps').value); n.innerHTML = kv('الصافي للقطعة', money(s - w)) + kv('نسبة الربح', s > 0 ? Math.round(((s - w) / s) * 100) + '٪' : '-'); }
async function shrink(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 900 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.82));
}

/* ---------- Accounts ---------- */
function viewAccounts() {
  const months = [...new Set([today().slice(0, 7), ...orders.map((o) => o.d.slice(0, 7)), ...expenses.map((e) => e.d.slice(0, 7))])].sort().reverse();
  if (!months.includes(month)) month = months[0];
  const all = orders.filter((o) => o.d.startsWith(month));
  const live = all.filter((o) => o.st !== 'ملغي' && o.st !== 'مرتجع'), done = live.filter((o) => o.st === 'اتسلم');
  const sum = (l, k) => l.reduce((a, o) => a + calc(o)[k], 0);
  const ex = expenses.filter((e) => e.d.startsWith(month)), exT = ex.reduce((a, e) => a + e.v, 0);
  const sales = sum(live, 'collect'), prof = sum(live, 'margin'), profDone = sum(done, 'margin');
  const best = {}; live.forEach((o) => o.l.forEach((l) => { best[l.c] = (best[l.c] || 0) + l.q; }));
  const top = Object.entries(best).sort((a, b) => b[1] - a[1]).slice(0, 5), max = top.length ? top[0][1] : 1;
  let h = `<label>الشهر</label><select data-act="month">${months.map((m) => `<option ${m === month ? 'selected' : ''}>${m}</option>`).join('')}</select><h2>ملخص الشهر</h2>`;
  h += `<div class="big"><div class="stat"><small>عدد الأوردرات</small><b>${live.length}</b></div><div class="stat"><small>المبيعات</small><b>${money(sales)}</b></div><div class="stat"><small>الربح المتوقع</small><b>${money(prof)}</b></div><div class="stat"><small>نسبة الربح</small><b>${sales > 0 ? Math.round((prof / sales) * 100) + '٪' : '-'}</b></div><div class="stat"><small>الربح (اتسلم)</small><b>${money(profDone)}</b></div><div class="stat"><small>المصروفات</small><b>${money(exT)}</b></div></div>`;
  h += `<div class="card" style="margin-top:12px">${kv('الصافي بعد المصروفات (اتسلم)', money(profDone - exT))}${kv('مرتجع', all.filter((o) => o.st === 'مرتجع').length)}${kv('ملغي', all.filter((o) => o.st === 'ملغي').length)}</div><div class="muted">المبيعات تشمل الشحن. الملغي والمرتجع مش محسوبين في الأرقام.</div>`;
  h += '<h2>الأكتر مبيعًا</h2><div class="card">' + (top.length ? top.map(([c, q]) => { const p = findP(c); return `<div class="bar-row"><span style="min-width:90px">${esc(c)} ${p ? esc(p.n) : ''}</span><i style="width:${Math.max(8, (q / max) * 100)}px"></i><b>${q}</b></div>`; }).join('') : '<div class="empty">لسه مفيش مبيعات الشهر ده.</div>') + '</div>';
  h += `<h2>المصروفات</h2><div class="card"><label>البيان (إعلان، تغليف، مواصلات…)</label><input id="et"><label>المبلغ</label><input id="ev" inputmode="decimal"><button class="btn" data-act="addexp">إضافة مصروف</button></div>`;
  for (const e of ex.slice().sort((a, b) => b.id - a.id)) h += `<div class="card"><div class="kv" style="border:0"><span>${esc(e.t)} · ${esc(e.d)}</span><b>${money(e.v)}</b></div>${confirmKey === 'e' + e.id ? `<button class="btn ghost sm" data-act="delexp" data-id="${e.id}">تأكيد الحذف</button>` : `<button class="btn ghost sm" data-act="askdel" data-key="e${e.id}">حذف</button>`}</div>`;
  return h;
}

/* ---------- More / backup ---------- */
function viewMore() {
  return `<h2>نسخة احتياطية</h2><div class="card"><p class="muted">البيانات متخزنة على موبايلك بس. خد نسخة كل فترة وابعتها لنفسك على واتساب. فيها الصور كمان.</p><button class="btn" data-act="export">حفظ نسخة احتياطية (ملف)</button><label>استرجاع من نسخة</label><input id="imp" type="file" accept=".json,application/json"><button class="btn sec" data-act="import">استرجاع (هيبدّل البيانات الحالية)</button><div id="stor" class="muted" style="margin-top:10px"></div></div><h2>عن التطبيق</h2><div class="card muted">يشتغل من غير نت. لو ظهرت لك رسالة تثبيت اضغط «تثبيت» أو من قايمة المتصفح اختار «تثبيت التطبيق».<div id="inst"></div></div>`;
}
const b2d = (b) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); });
async function exportData() {
  const ps = await Promise.all(products.map(async (p) => ({ ...p, img: p.img ? await b2d(p.img) : null })));
  const blob = new Blob([JSON.stringify({ app: 'khaisha', v: 1, at: new Date().toISOString(), products: ps, orders, expenses })], { type: 'application/json' });
  const f = new File([blob], `khaisha-backup-${today()}.json`, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], title: 'نسخة خيشة هوم' }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); toast('اتحفظت النسخة في التنزيلات');
}
async function importData(file) {
  const d = JSON.parse(await file.text());
  if (d.app !== 'khaisha' || !Array.isArray(d.products)) throw new Error('bad');
  await clear('products'); await clear('orders'); await clear('expenses');
  for (const p of d.products) { if (p.img) p.img = await (await fetch(p.img)).blob(); await put('products', p); }
  for (const o of d.orders) await put('orders', o);
  for (const e of d.expenses) await put('expenses', e);
  await reload();
}

/* ---------- events ---------- */
document.addEventListener('click', async (ev) => {
  const bt = ev.target.closest('#bar button'); if (bt) { tab = bt.dataset.tab; confirmKey = ''; editing = tab === 'products' ? editing : null; render(); window.scrollTo(0, 0); return; }
  const el = ev.target.closest('[data-act]'); if (!el) return;
  const act = el.dataset.act, id = Number(el.dataset.id);
  try {
    if (act === 'filter') { filter = el.dataset.v; render(); }
    else if (act === 'toggle') { openOrders[id] = !openOrders[id]; render(); }
    else if (act === 'askdel') { confirmKey = el.dataset.key; render(); }
    else if (act === 'copyprep') { const o = orders.find((x) => x.id === id); try { await navigator.clipboard.writeText(prepText(o)); toast('اتنسخ'); } catch { toast('النسخ مش متاح، افتح الأوردر وانسخ يدوي'); } }
    else if (act === 'delorder') { await del('orders', id); confirmKey = ''; await reload(); render(); toast('اتحذف'); }
    else if (act === 'addline') {
      const p = findP($('#lc').value); if (!p) return toast('الكود ده مش موجود في المنتجات');
      draftLines.push({ c: p.c, n: p.n, q: Math.max(1, Math.round(num($('#lq').value)) || 1), col: $('#lcol').value.trim(), sz: $('#lsz').value.trim(), s: p.s, w: p.w });
      $('#lc').value = ''; $('#lq').value = '1'; $('#lcol').value = ''; $('#lsz').value = ''; $('#lcinfo').textContent = ''; drawLines();
    }
    else if (act === 'rmline') { draftLines.splice(Number(el.dataset.i), 1); drawLines(); }
    else if (act === 'saveorder') {
      if (!draftLines.length) return toast('ضيف منتج واحد على الأقل');
      const o = orderFromForm(); if (!o.n) return toast('اكتب اسم العميل');
      await put('orders', o); draftLines = []; await reload(); tab = 'orders'; filter = 'الكل'; render(); toast('اتسجل الأوردر ✓');
    }
    else if (act === 'saveprod') {
      const code = norm($('#pc').value), name = $('#pn').value.trim();
      if (!code || !name) return toast('اكتب الكود والاسم');
      if (!editing && findP(code)) return toast('الكود ده موجود قبل كده');
      const old = editing ? products.find((p) => p.c === editing) : null;
      const p = { c: code, n: name, w: num($('#pw').value), s: num($('#ps').value), sz: $('#psz').value.trim(), col: $('#pcol').value.trim(), dt: $('#pdt').value.trim(), img: pendingImg || (old && old.img) || null, imgAt: pendingImg ? Date.now() : (old && old.imgAt) || 0 };
      await put('products', p); pendingImg = null; editing = null; await reload(); render(); toast('اتحفظ ✓');
    }
    else if (act === 'editprod') { editing = el.dataset.c; pendingImg = null; render(); window.scrollTo(0, 0); }
    else if (act === 'cancelprod') { editing = null; pendingImg = null; render(); }
    else if (act === 'delprod') { await del('products', el.dataset.c); confirmKey = ''; await reload(); render(); toast('اتحذف'); }
    else if (act === 'addexp') { const t = $('#et').value.trim(), v = num($('#ev').value); if (!t || v <= 0) return toast('اكتب البيان والمبلغ'); await put('expenses', { d: month === today().slice(0, 7) ? today() : month + '-01', t, v }); await reload(); render(); toast('اتضاف ✓'); }
    else if (act === 'delexp') { await del('expenses', id); confirmKey = ''; await reload(); render(); }
    else if (act === 'export') await exportData();
    else if (act === 'import') {
      const f = $('#imp').files[0]; if (!f) return toast('اختار ملف النسخة الأول');
      try { await importData(f); toast('اترجعت البيانات ✓'); } catch { toast('الملف ده مش نسخة صحيحة'); }
    }
  } catch (e) { console.error(e); toast('حصلت مشكلة. جرب تاني.'); }
});
document.addEventListener('input', (ev) => {
  const t = ev.target;
  if (t.id === 'pw' || t.id === 'ps') updateNet();
  if (['sf', 'disc', 'sc'].includes(t.id)) updateTotals();
  if (t.id === 'lc') { const p = findP(t.value); $('#lcinfo').textContent = p ? `${p.n} · بيع ${money(p.s)}${p.col ? ' · ألوان: ' + p.col : ''}${p.sz ? ' · مقاسات: ' + p.sz : ''}` : (t.value ? 'كود غير موجود' : ''); }
});
document.addEventListener('change', async (ev) => {
  const t = ev.target;
  if (t.dataset.act === 'status') { const o = orders.find((x) => x.id === Number(t.dataset.id)); o.st = t.value; await put('orders', o); render(); }
  else if (t.dataset.act === 'month') { month = t.value; render(); }
  else if (t.id === 'pfile' && t.files[0]) { try { pendingImg = await shrink(t.files[0]); const i = $('#pimg'); i.src = URL.createObjectURL(pendingImg); i.style.visibility = 'visible'; } catch { toast('الصورة دي مش مقبولة'); } }
});

let deferred;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; const i = $('#inst'); if (i) i.innerHTML = '<button class="btn" id="doinst">تثبيت التطبيق</button>'; });
document.addEventListener('click', (e) => { if (e.target.id === 'doinst' && deferred) { deferred.prompt(); deferred = null; } });

(async () => {
  db = await openDB(); await reload(); render();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  setTimeout(async () => { const s = $('#stor'); if (s && navigator.storage && navigator.storage.estimate) { const e = await navigator.storage.estimate(); s.textContent = `المساحة المستخدمة: ${(e.usage / 1048576).toFixed(1)} ميجا`; } }, 300);
})();
