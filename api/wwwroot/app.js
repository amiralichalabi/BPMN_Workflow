'use strict';
const S = { user: null, ed: null, pop: null, systems: [], styleLoaded: false };
const root = $('#app');
try { if (localStorage.getItem('studio.e2e')) window.__S = S; } catch { /* ignore */ }
const isDesigner = () => S.user && (S.user.role === 'designer' || S.user.role === 'admin');
const ROLE_FA = { viewer: 'بیننده', designer: 'طراح', admin: 'مدیر' };
const host = () => document.fullscreenElement || document.body;   // popovers must live inside the fullscreen element

/* ================= ui helpers ================= */
function toast(msg, bad) {
  const t = h('div', { class: 'toast' + (bad ? ' bad' : ''), role: 'status' }, msg);
  host().append(t); setTimeout(() => t.remove(), 3800);
}
function modal(title, body, actions = [], big = false) {
  const dlg = h('dialog', { class: big ? 'big' : '' });
  const close = () => { dlg.close(); dlg.remove(); };
  dlg.append(
    h('div', { class: 'mh' }, h('span', {}, title), h('button', { class: 'btn small', onclick: close, 'aria-label': 'بستن' }, '✕')),
    h('div', { class: 'mb' }, body),
    h('div', { class: 'mf' }, actions.map((a) => h('button', {
      class: 'btn ' + (a.kind || ''), onclick: async (ev) => {
        ev.target.disabled = true;
        try { if ((await a.onClick(close)) === false) ev.target.disabled = false; }
        catch (e) { toast(e.message, true); ev.target.disabled = false; }
      },
    }, a.label)), h('button', { class: 'btn', onclick: close }, 'بستن')));
  dlg.addEventListener('cancel', () => dlg.remove());
  host().append(dlg); dlg.showModal();
  return { close, el: dlg };
}
// search field with the magnifier INSIDE the field, at its start edge (right side in Persian), vertically centred
function searchBox(input) {
  const icon = h('span', { class: 'sicon', 'aria-hidden': 'true' }, sv('svg', { viewBox: '0 0 24 24', width: 16, height: 16, fill: 'none', stroke: '#94a3b8', 'stroke-width': 2.2, 'stroke-linecap': 'round' }, sv('circle', { cx: 11, cy: 11, r: 7 }), sv('path', { d: 'M20 20l-3.5-3.5' })));
  return h('div', { class: 'search' }, icon, input);
}
function closePopover() { if (S.pop) { S.pop._off && S.pop._off(); S.pop.remove(); S.pop = null; } }
function popover(anchor, content, opts = {}) {
  closePopover();
  const pop = h('div', { class: 'pop', role: 'dialog' }, content);
  host().append(pop);
  const r = anchor.getBoundingClientRect(), w = opts.width || Math.min(380, innerWidth * 0.94);
  pop.style.width = w + 'px';
  pop.style.top = Math.max(8, Math.min(r.bottom + 6, innerHeight - 140)) + 'px';
  pop.style.left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8)) + 'px';
  const outside = (e) => { if (!pop.contains(e.target) && !anchor.contains(e.target)) closePopover(); };
  const esc = (e) => { if (e.key === 'Escape') closePopover(); };
  setTimeout(() => { document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', esc); }, 0);
  pop._off = () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', esc); };
  S.pop = pop; return pop;
}

function userMenu(e) {
  const item = (label, fn, cls = '') => h('button', { class: 'btn ' + cls, onclick: () => { closePopover(); fn(); } }, label);
  popover(e.currentTarget, h('div', { class: 'menu' },
    h('div', { class: 'umeta' }, h('b', {}, S.user.username), h('small', {}, ROLE_FA[S.user.role])),
    item('⚙ تنظیمات ظاهر', openSettings),
    S.user.external ? null : item('تغییر رمز عبور', changePassword),      // with single sign-on the host site owns passwords and sessions
    S.user.external ? null : item('خروج', async () => { await http('/api/auth/logout', { method: 'POST' }).catch(() => {}); S.user = null; S.styleLoaded = false; location.hash = '#/'; route(); }, 'danger')), { width: 230 });
}
function shell(content, wide) {
  const onLib = !location.hash.startsWith('#/admin');
  root.replaceChildren(h('div', { class: 'page' },
    h('header', { class: 'top' },
      h('a', { class: 'brand', href: '#/' }, brandMark(24), h('span', {}, 'استودیوی BPMN')),
      h('nav', {}, h('a', { href: '#/', class: onLib ? 'on' : '' }, 'گردش‌کارها'),
        S.user.role === 'admin' ? h('a', { href: '#/admin', class: onLib ? '' : 'on' }, 'مدیریت') : null),
      h('button', { class: 'userchip', onclick: userMenu, 'aria-label': 'منوی کاربر', 'aria-haspopup': 'menu' },
        h('span', { class: 'avatar' }, S.user.username.slice(0, 1).toUpperCase()), h('span', { class: 'uname' }, S.user.username), h('small', {}, '▾'))),
    h('main', { class: wide ? 'wide' : '' }, content)));
}

function changePassword() {
  const cur = h('input', { type: 'password', autocomplete: 'current-password' });
  const nxt = h('input', { type: 'password', autocomplete: 'new-password' });
  modal('تغییر رمز عبور', [h('label', {}, 'رمز فعلی'), cur, h('label', {}, 'رمز جدید (حداقل ۱۰ نویسه)'), nxt],
    [{ label: 'ذخیره', kind: 'primary', onClick: async (close) => { await http('/api/auth/password', { method: 'POST', body: { current: cur.value, next: nxt.value } }); toast('رمز عبور تغییر کرد'); close(); } }]);
}

/* ================= settings: personal theme + workspace diagram style ================= */
const KEY_FA = { task: 'فعالیت‌ها (Task)', subProcess: 'زیرفرایند', startEvent: 'رویداد شروع', intermediateEvent: 'رویداد میانی', endEvent: 'رویداد پایان', gateway: 'دروازه‌ها (Gateway)', data: 'داده', header: 'سرتیتر' };
const FONT_FA = { auto: 'خودکار (وزیرمتن + Times)', vazirmatn: 'وزیرمتن', times: 'Times New Roman', tahoma: 'Tahoma', arial: 'Arial', georgia: 'Georgia', courier: 'Courier New' };
const THEME_PREVIEW = { light: '#ffffff', dark: '#16212c', blue: '#dbe6fb', sand: '#f3eee4', forest: '#dcebe2' };

function openSettings() {
  const ui = loadUi();
  const tabs = h('div', { class: 'tabs' }), body = h('div', {});
  const draw = (which) => {
    tabs.replaceChildren(h('button', { class: 'btn small' + (which === 'ui' ? ' on' : ''), onclick: () => draw('ui') }, 'ظاهر برنامه (فقط برای من)'),
      isDesigner() ? h('button', { class: 'btn small' + (which === 'diagram' ? ' on' : ''), onclick: () => draw('diagram') }, 'سبک نمودارها (برای همه)') : null);
    body.replaceChildren(...[which === 'ui' ? uiTab() : diagramTab()].flat(Infinity));
  };
  function uiTab() {
    const cur = loadUi();
    const accent = h('input', { type: 'color', value: cur.accent || '#0f6b8a', oninput: (e) => { const u = loadUi(); u.accent = e.target.value; saveUi(u); } });
    const scale = h('input', { type: 'range', min: 0.9, max: 1.2, step: 0.05, value: cur.scale, oninput: (e) => { const u = loadUi(); u.scale = +e.target.value; saveUi(u); } });
    return [h('label', {}, 'تم رنگی'),
      h('div', { class: 'seg' }, Object.entries(THEMES).map(([k, t]) => h('button', { class: 'themebtn' + (cur.theme === k ? ' on' : ''), onclick: () => { const u = loadUi(); u.theme = k; saveUi(u); draw('ui'); } },
        h('i', { style: `background:${THEME_PREVIEW[k]}` }), t))),
      h('label', {}, 'رنگ تأکیدی (دکمه‌ها و پیوندها)'), h('div', { class: 'seg' }, accent, h('button', { class: 'btn small', onclick: () => { const u = loadUi(); u.accent = ''; saveUi(u); draw('ui'); } }, 'پیش‌فرض تم')),
      h('label', {}, 'اندازه متن برنامه'), scale,
      h('p', { class: 'muted', style: 'margin-top:1rem;font-size:.8rem' }, 'این تنظیمات فقط در همین مرورگر ذخیره می‌شود. بوم نمودار همیشه سفید می‌ماند تا چاپ و خروجی‌ها یکسان باشند.')];
  }
  function diagramTab() {
    const st = JSON.parse(JSON.stringify(StudioBpmn.getStyle()));
    const font = h('select', {}, Object.entries(FONT_FA).map(([k, t]) => h('option', { value: k }, t)));
    font.value = st.font;
    const size = h('input', { type: 'number', min: 10, max: 20, value: st.fontSize });
    const inputs = {};
    const rows = Object.keys(KEY_FA).map((k) => {
      const f = h('input', { type: 'color', value: st.colors[k].fill }), s = h('input', { type: 'color', value: st.colors[k].stroke });
      inputs[k] = { f, s };
      return h('div', { class: 'crow' }, h('span', {}, KEY_FA[k]), h('span', { class: 'muted' }, 'پر ', f), h('span', { class: 'muted' }, 'خط ', s));
    });
    return [h('p', { class: 'muted', style: 'font-size:.82rem' }, 'رنگ‌ها و فونت برای همه‌ی کاربران و پوستر اعمال می‌شود. رنگ دستی هر عنصر (از نوار ابزار بوم) بر این پیش‌فرض‌ها غلبه می‌کند.'),
      h('div', { class: 'formgrid' }, h('div', {}, h('label', {}, 'فونت متن نمودار'), font), h('div', {}, h('label', {}, 'اندازه فونت'), size)),
      h('label', {}, 'رنگ عناصر'), rows,
      h('div', { class: 'mf', style: 'border:0;padding-bottom:0' },
        h('button', { class: 'btn', onclick: () => { const d = StudioBpmn.DEFAULT_STYLE; font.value = d.font; size.value = d.fontSize; for (const k in inputs) { inputs[k].f.value = d.colors[k].fill; inputs[k].s.value = d.colors[k].stroke; } } }, 'بازنشانی به پیش‌فرض'),
        h('button', { class: 'btn primary', onclick: async () => {
          const colors = {}; for (const k in inputs) colors[k] = { fill: inputs[k].f.value, stroke: inputs[k].s.value };
          try {
            const res = await http('/api/settings/style', { method: 'PUT', body: { font: font.value, fontSize: +size.value, colors } });
            StudioBpmn.setStyle(res); toast('سبک نمودارها ذخیره شد');
            if (S.ed && S.ed.dirty) toast('برای اعمال کامل، پس از ثبت نسخه صفحه را تازه کنید');
            else if (location.hash.startsWith('#/d/')) route();
          } catch (e) { toast(e.message, true); }
        } }, 'ذخیره سبک نمودارها'))];
  }
  draw('ui');
  modal('تنظیمات', [tabs, body], []);
}

/* ================= router ================= */
function goto(hash) { if (location.hash === hash) route(); else location.hash = hash; }
async function boot() {
  try { S.user = await http('/api/auth/me'); } catch { S.user = null; }
  route();
}
addEventListener('hashchange', route);
addEventListener('beforeunload', (e) => { if (S.ed && S.ed.dirty) { e.preventDefault(); e.returnValue = ''; } });

async function route() {
  closePopover(); teardownEditor();
  if (!S.user) return viewLogin();
  if (!S.styleLoaded) { try { StudioBpmn.setStyle(await http('/api/settings/style')); } catch { /* defaults */ } S.styleLoaded = true; }
  const m = location.hash.match(/^#\/d\/([0-9a-f-]{36})(?:\/v\/(\d+))?$/i);
  if (m) return viewEditor(m[1], m[2] ? +m[2] : null);
  if (location.hash === '#/admin' && S.user.role === 'admin') return viewAdmin();
  viewLibrary();
}
function teardownEditor() {
  if (!S.ed) return;
  window.removeEventListener('keydown', S.ed.onKey, true);
  StudioBpmn.headerHandler = null; StudioBpmn.innerEditHandler = null;
  document.removeEventListener('fullscreenchange', S.ed.onFs);
  try { S.ed.ro && S.ed.ro.disconnect(); S.ed.page && S.ed.page.destroy(); S.ed.dock && S.ed.dock._close && S.ed.dock._close(); } catch {}
  try { S.ed.modeler && S.ed.modeler.destroy(); } catch {}
  try { S.ed.viewer && S.ed.viewer.destroy(); } catch {}
  S.ed = null;
}

/* ================= login ================= */
function viewLogin() {
  const u = h('input', { type: 'text', autocomplete: 'username', autofocus: true });
  const p = h('input', { type: 'password', autocomplete: 'current-password' });
  const msg = h('p', { class: 'err', role: 'alert' });
  const feat = (t) => h('li', {}, h('span', { class: 'tick' }, '✓'), t);
  root.replaceChildren(h('div', { class: 'loginwrap' },
    h('section', { class: 'loginhero' }, h('div', { class: 'logomark' }, brandMark(40)), h('h1', {}, 'استودیوی BPMN'),
      h('p', {}, 'طراحی، نسخه‌بندی و نمایش فرایندها با علامت‌های استاندارد BPMN 2.0'), loginArt(),
      h('ul', { class: 'feats' }, feat('نسخه‌بندی شبیه Git با مقایسه‌ی تصویری تغییرات'), feat('پوستر قابل چاپ و اشتراک‌گذاری'), feat('ورود و خروج فایل‌های BPMN و XML'))),
    h('form', {
      class: 'login', onsubmit: async (ev) => {
        ev.preventDefault(); msg.textContent = '';
        try { S.user = await http('/api/auth/login', { method: 'POST', body: { username: u.value, password: p.value } }); route(); }
        catch (e) { msg.textContent = e.message; }
      },
    }, h('h2', {}, 'ورود به سامانه'), h('label', {}, 'نام کاربری'), u, h('label', {}, 'رمز عبور'), p, msg,
    h('p', { style: 'margin-top:1.2rem' }, h('button', { class: 'btn primary wide', type: 'submit' }, 'ورود')))));
}

/* ================= workflow form (new / edit) ================= */
function diagramForm(init = {}, withFile = false) {
  const f = {
    system: h('input', { type: 'text', maxlength: 80, list: 'sys-list', value: init.system || '', autocomplete: 'off' }),
    title: h('input', { type: 'text', maxlength: 120, value: init.title || '' }),
    actor: h('input', { type: 'text', maxlength: 80, value: init.actor || '' }),
    role: h('input', { type: 'text', maxlength: 80, value: init.role || '' }),
    description: h('textarea', { rows: 3, maxlength: 500 }, init.description || ''),
    file: h('input', { type: 'file', accept: '.bpmn,.xml,.bpm' }),
  };
  const el = h('div', {}, h('datalist', { id: 'sys-list' }, S.systems.map((s) => h('option', { value: s }))),
    h('div', { class: 'formgrid' },
      h('div', {}, h('label', {}, 'سامانه / پروژه *'), f.system), h('div', {}, h('label', {}, 'نام گردش کار *'), f.title),
      h('div', {}, h('label', {}, 'عامل'), f.actor), h('div', {}, h('label', {}, 'نقش'), f.role),
      h('div', { class: 'full' }, h('label', {}, 'توضیحات'), f.description),
      withFile ? h('div', { class: 'full' }, h('label', {}, 'ورود از فایل (اختیاری): .bpmn ، .xml یا .bpm'), f.file) : null),
    h('p', { class: 'muted', style: 'font-size:.8rem;margin-top:.8rem' }, 'تاریخ ثبت و نام ثبت‌کننده به‌صورت خودکار توسط سیستم ثبت می‌شود.'));
  return { el, f, values: () => ({ system: f.system.value, title: f.title.value, actor: f.actor.value, role: f.role.value, description: f.description.value }) };
}
function newDiagram() {
  const form = diagramForm({}, true);
  modal('گردش کار جدید', form.el, [{ label: 'ایجاد', kind: 'primary', onClick: async (close) => {
    const v = form.values();
    if (!v.system.trim() || !v.title.trim()) { toast('سامانه و نام گردش کار الزامی است', true); return false; }
    const xml = form.f.file.files[0] ? await readBpmnFile(form.f.file.files[0]) : undefined;
    const r = await http('/api/diagrams', { method: 'POST', body: { ...v, xml } });
    close(); goto('#/d/' + r.id);
  } }]);
}

/* ================= library: full searchable table ================= */
async function viewLibrary() {
  const st = { q: '', system: '', sort: 'updatedAt', dir: -1, rows: [], open: new Set(), archived: false };
  const isAdmin = S.user.role === 'admin';
  const tbody = h('tbody'), count = h('span', { class: 'muted' });
  const statCount = h('b', {}, '—'), statSys = h('b', {}, '—'), statLast = h('b', {}, '—');
  const stat = (label, el) => h('div', { class: 'stat' }, el, h('small', {}, label));
  const sysSel = h('select', { onchange: (e) => { st.system = e.target.value; draw(); } }, h('option', { value: '' }, 'همه سامانه‌ها'));
  const q = h('input', { type: 'search', placeholder: 'جست‌وجو در همه‌ی ستون‌ها…', oninput: (e) => { st.q = e.target.value; draw(); } });
  const COLS = [['system', 'سامانه'], ['title', 'نام گردش کار'], ['actor', 'عامل'], ['role', 'نقش'], ['createdBy', 'ثبت‌کننده'], ['createdAt', 'تاریخ ثبت'], ['updatedAt', 'آخرین تغییر'], ['headVersion', 'نسخه']];
  const headRow = h('tr'), thead = h('thead', {}, headRow);
  function draw() {
    headRow.replaceChildren(h('th', {}, ''), ...COLS.map(([k, t]) => h('th', {}, h('button', { onclick: () => { st.dir = st.sort === k ? -st.dir : 1; st.sort = k; draw(); } }, t + (st.sort === k ? (st.dir > 0 ? ' ▲' : ' ▼') : '')))), h('th', {}, 'عملیات'));
    const needle = norm(st.q).trim();
    let rows = st.rows.filter((d) => (!st.system || d.system === st.system) &&
      (!needle || norm([d.system, d.title, d.actor, d.role, d.createdBy, d.updatedBy, d.description].join(' ')).includes(needle)));
    rows.sort((a, b) => { const x = a[st.sort] ?? '', y = b[st.sort] ?? ''; return (typeof x === 'number' ? x - y : String(x).localeCompare(String(y), 'fa')) * st.dir; });
    count.textContent = `${num(rows.length)} گردش کار`;
    tbody.replaceChildren(...(rows.length ? rows.flatMap((d) => {
      const open = st.open.has(d.id);
      const hbtn = h('button', { class: 'btn small icon', 'aria-label': 'تاریخچه نسخه‌ها', title: 'تاریخچه نسخه‌ها', onclick: async (e) => {
        const btn = e.currentTarget; const pop = popover(btn, h('div', { class: 'empty' }, 'در حال بارگذاری…'));
        try { const versions = await http(`/api/diagrams/${d.id}/versions`); pop.replaceChildren(versionList(d.id, versions, { head: d.headVersion, shown: -1, editor: false })); }
        catch (err) { pop.replaceChildren(h('div', { class: 'empty err' }, err.message)); }
      } }, '☰');
      const tr = h('tr', { class: 'r' },
        h('td', {}, h('button', { class: 'btn small icon', 'aria-expanded': String(open), 'aria-label': 'جزئیات', onclick: () => { open ? st.open.delete(d.id) : st.open.add(d.id); draw(); } }, open ? '▾' : '◂')),
        h('td', {}, h('span', { class: 'sysbadge', style: sysColor(d.system) }, d.system || '—')),
        h('td', {}, h('div', { class: 'ttl2' }, h('b', {}, d.title, d.archived ? h('span', { class: 'chip changed', style: 'margin-inline-start:.4rem' }, 'بایگانی') : null), d.description ? h('small', { class: 'sub', title: d.description }, d.description) : null)), h('td', {}, d.actor || '—'), h('td', {}, d.role || '—'),
        h('td', {}, d.createdBy), h('td', {}, faDate(d.createdAt)), h('td', {}, fa(d.updatedAt)), h('td', {}, h('span', { class: 'vbadge ltr' }, 'v' + d.headVersion)),
        h('td', {}, h('span', { class: 'seg' }, hbtn, h('a', { class: 'btn small primary', href: '#/d/' + d.id }, 'باز کردن'), isAdmin ? adminBtn(d) : null)));
      const out = [tr];
      if (open) out.push(h('tr', { class: 'detail' }, h('td', { colspan: 10 },
        h('div', { class: 'dgrid' }, [['سامانه', d.system], ['عامل', d.actor], ['نقش', d.role], ['ثبت‌کننده', d.createdBy], ['تاریخ ثبت', fa(d.createdAt)], ['آخرین ویرایشگر', `${d.updatedBy} · ${fa(d.updatedAt)}`]]
          .map(([k, v]) => h('div', { class: 'kv' }, h('small', {}, k), v || '—'))),
        h('p', { class: 'muted', style: 'margin:.4rem 0' }, d.description || 'بدون توضیحات'),
        h('div', { class: 'seg' }, h('a', { class: 'btn small primary', href: '#/d/' + d.id }, 'باز کردن در بوم'),
          h('a', { class: 'btn small', href: `${BASE}poster.html?d=${d.id}`, target: '_blank', rel: 'noopener' }, 'پوستر')))));
      return out;
    }) : [h('tr', {}, h('td', { colspan: 10, class: 'empty' }, h('div', { class: 'emptyart' }, brandMark(40)), h('p', {}, 'گردش کاری یافت نشد.'), isDesigner() && !st.archived ? h('p', { class: 'muted' }, 'با «گردش کار جدید» شروع کنید.') : null))]));
    statCount.textContent = num(st.rows.length);
    statSys.textContent = num(new Set(st.rows.map((r) => r.system).filter(Boolean)).size);
    statLast.textContent = st.rows.length ? faDate(st.rows.map((r) => r.updatedAt).sort().pop()) : '—';
  }
  const archBtn = isAdmin ? h('button', { class: 'btn', onclick: async () => { st.archived = !st.archived; archBtn.classList.toggle('on', st.archived); archBtn.textContent = st.archived ? 'نمایش گردش‌کارهای فعال' : 'بایگانی‌شده‌ها'; await load(); } }, 'بایگانی‌شده‌ها') : null;
  function adminBtn(d) {
    return h('button', { class: 'btn small icon', title: 'عملیات مدیر', 'aria-label': 'عملیات مدیر', onclick: (e) => {
      popover(e.currentTarget, h('div', { class: 'menu' }, st.archived
        ? [h('button', { class: 'btn', onclick: async () => { closePopover(); try { await http(`/api/diagrams/${d.id}/restore`, { method: 'POST' }); toast('از بایگانی بازیابی شد'); load(); } catch (err) { toast(err.message, true); } } }, 'بازیابی از بایگانی'),
          h('button', { class: 'btn danger', onclick: () => { closePopover(); purgeDlg(d, load); } }, 'حذف دائم…')]
        : [h('button', { class: 'btn', onclick: () => { closePopover(); archiveDlg(d, load); } }, 'بایگانی')]));
    } }, '⋯');
  }
  async function load() {
    tbody.replaceChildren(h('tr', {}, h('td', { colspan: 10, class: 'empty' }, 'در حال بارگذاری…')));
    try {
      st.rows = await http(st.archived ? '/api/diagrams?archived=true' : '/api/diagrams');
      const systems = [...new Set(st.rows.map((r) => r.system).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fa'));
      if (!st.archived) S.systems = systems;
      if (st.system && !systems.includes(st.system)) st.system = '';
      sysSel.replaceChildren(h('option', { value: '' }, 'همه سامانه‌ها'), ...systems.map((x) => h('option', { value: x }, x)));
      sysSel.value = st.system;
      draw();
    } catch (e) { tbody.replaceChildren(h('tr', {}, h('td', { colspan: 10, class: 'empty err' }, e.message))); }
  }
  shell([h('div', { class: 'phead' }, h('div', {}, h('h1', {}, 'گردش‌کارها'), h('p', { class: 'muted' }, 'همه‌ی فرایندهای ثبت‌شده با نسخه‌ها و تاریخچه‌شان')),
    h('div', { class: 'stats' }, stat('گردش کار', statCount), stat('سامانه', statSys), stat('آخرین تغییر', statLast))),
  h('div', { class: 'toolbar' }, searchBox(q), sysSel, count, archBtn, isDesigner() ? h('button', { class: 'btn primary', onclick: async () => { await refreshSystems(); newDiagram(); } }, '＋ گردش کار جدید') : null),
    h('div', { class: 'tablewrap' }, h('table', {}, thead, tbody))]);
  load();
}
async function refreshSystems() {
  try { const rows = await http('/api/diagrams'); S.systems = [...new Set(rows.map((r) => r.system).filter(Boolean))]; } catch { /* keep old */ }
}

function archiveDlg(d, after) {
  modal('بایگانی گردش کار', [h('p', {}, `«${d.title}» از فهرست اصلی مخفی می‌شود و پیوندهای اشتراک آن کار نخواهد کرد.`),
    h('p', { class: 'muted' }, 'همه‌ی نسخه‌ها نگه‌داری می‌شوند و مدیر هر زمان می‌تواند آن را بازیابی کند.')],
  [{ label: 'بایگانی', kind: 'primary', onClick: async (close) => { await http(`/api/diagrams/${d.id}/archive`, { method: 'POST' }); close(); toast('بایگانی شد'); after && after(); } }]);
}
function purgeDlg(d, after) {
  const t = h('input', { type: 'text', autocomplete: 'off', placeholder: d.title });
  modal('حذف دائم گردش کار', [h('p', { class: 'err' }, 'این کار برگشت‌پذیر نیست: نمودار، همه‌ی نسخه‌ها، برچسب‌ها و پیوندهای آن برای همیشه پاک می‌شود.'),
    h('p', { class: 'muted' }, 'در گزارش ممیزی فقط ثبت می‌شود که چه کسی و چه زمانی آن را حذف کرده است.'),
    h('label', {}, `برای تأیید، نام دقیق گردش کار را بنویسید: ${d.title}`), t],
  [{ label: 'حذف دائم', kind: 'danger', onClick: async (close) => {
    if (t.value.trim() !== d.title) { toast('نام تایپ‌شده با نام گردش کار یکی نیست', true); return false; }
    await http(`/api/diagrams/${d.id}`, { method: 'DELETE', body: { confirmTitle: t.value } }); close(); toast('برای همیشه حذف شد'); after && after();
  } }]);
}

/* ================= version list (shared by table popover and editor popover) ================= */
function chipsFor(v, tagCtx) {
  return h('div', { class: 'chips' },
    v.added ? h('span', { class: 'chip added' }, '+' + num(v.added)) : null, v.removed ? h('span', { class: 'chip removed' }, '−' + num(v.removed)) : null,
    v.changed ? h('span', { class: 'chip changed' }, '~' + num(v.changed)) : null, v.moved ? h('span', { class: 'chip moved' }, '↔' + num(v.moved)) : null,
    v.tags.map((t) => h('span', { class: 'chip tag' }, '🏷 ' + t, tagCtx ? h('button', { class: 'x', title: 'حذف برچسب', 'aria-label': 'حذف برچسب ' + t, onclick: async (e) => {
      e.stopPropagation();
      try { await http(`/api/diagrams/${tagCtx.id}/tags/${encodeURIComponent(t)}`, { method: 'DELETE' }); toast('برچسب حذف شد'); closePopover(); } catch (err) { toast(err.message, true); }
    } }, '×') : null)));
}
function versionList(id, versions, ctx) {
  const nums = versions.map((v) => v.number);
  const from = h('select', {}, nums.map((n) => h('option', { value: n }, 'v' + n)));
  const to = h('select', {}, nums.map((n) => h('option', { value: n }, 'v' + n)));
  if (nums.length > 1) { from.value = nums[1]; to.value = nums[0]; }
  return h('div', {},
    h('h3', {}, `نسخه‌ها (${num(versions.length)})`),
    versions.length > 1 ? h('div', { class: 'cmp' }, 'مقایسه', from, 'با', to, h('button', { class: 'btn small', onclick: () => { closePopover(); openDiff(id, +from.value, +to.value); } }, 'نمایش تغییرات')) : null,
    h('ul', { class: 'tl' }, versions.map((v) => h('li', { class: (v.number === ctx.head ? 'head ' : '') + (v.number === ctx.shown ? 'cur' : '') },
      h('div', {}, h('span', { class: 'vn ltr' }, 'v' + v.number), v.number === ctx.head ? ' (آخرین)' : '', v.number === ctx.shown ? ' · در حال نمایش' : ''),
      h('div', {}, v.message), chipsFor(v, ctx.editor && isDesigner() ? { id } : null),
      h('div', { class: 'meta' }, `${v.author} · ${fa(v.createdAt)} · `, h('span', { class: 'ltr' }, v.hash)),
      h('div', { class: 'acts' },
        v.number !== ctx.shown ? h('a', { class: 'btn small primary', href: `#/d/${id}/v/${v.number}`, onclick: () => closePopover() }, 'باز کردن') : null,
        v.number > 1 ? h('button', { class: 'btn small', onclick: () => { closePopover(); openDiff(id, v.number - 1, v.number); } }, 'تغییرات') : null,
        h('a', { class: 'btn small', href: `${BASE}poster.html?d=${id}&v=${v.number}`, target: '_blank', rel: 'noopener' }, 'پوستر'),
        ctx.editor && isDesigner() ? h('button', { class: 'btn small', onclick: () => { closePopover(); tagDlg(id, v.number); } }, 'برچسب') : null,
        ctx.editor && isDesigner() && v.number !== ctx.head ? h('button', { class: 'btn small', onclick: () => { closePopover(); restore(id, v.number, ctx.head); } }, 'بازگردانی') : null)))));
}

function changeList(items, onPick) {
  if (!items.length) return h('p', { class: 'muted' }, 'تغییری نسبت به آخرین نسخه وجود ندارد.');
  const order = { added: 0, changed: 1, moved: 2, removed: 3 };
  return h('ul', { class: 'changes' }, [...items].sort((a, b) => order[a.kind] - order[b.kind]).map((i) => h('li', { 'data-id': i.id, onclick: () => onPick && onPick(i) },
    h('span', { class: 'tagk ' + i.kind }, KIND_FA[i.kind]), h('span', {}, typeFa(i.type) + (i.name ? ` «${i.name}»` : '')),
    i.details && i.details.length ? h('span', { class: 'muted' }, i.details.map((d) => `${fieldFa(d.field)}: ${d.from ?? '∅'} ← ${d.to ?? '∅'}`).join(' ، ')) : null)));
}
const summaryChips = (items) => h('div', { class: 'summary' }, ['added', 'removed', 'changed', 'moved'].map((k) => {
  const n = items.filter((i) => i.kind === k).length;
  return n ? h('span', { class: 'chip ' + k }, `${KIND_FA[k]}: ${num(n)}`) : null;
}));

/* ================= editor ================= */
const A = (type, opts) => ({ type, opts: opts || {} });
const EVT = (d) => ({ eventDefinitionType: 'bpmn:' + d + 'EventDefinition' });
const V = (label, icon, type, opts) => [label, icon, type, opts || {}];
// [icon key, title, variants]: first variant is created by clicking the icon, the arrow opens the whole list (like the reference palette)
const DOCK_GROUPS = [
  [
    ['startEvent', 'رویداد شروع', [V('شروع ساده', 'bpmn-icon-start-event-none', 'bpmn:StartEvent'), V('پیام', 'bpmn-icon-start-event-message', 'bpmn:StartEvent', EVT('Message')), V('تایمر', 'bpmn-icon-start-event-timer', 'bpmn:StartEvent', EVT('Timer')),
      V('شرطی', 'bpmn-icon-start-event-condition', 'bpmn:StartEvent', EVT('Conditional')), V('سیگنال', 'bpmn-icon-start-event-signal', 'bpmn:StartEvent', EVT('Signal')),
      V('چندگانه (Multiple)', 'bpmn-icon-start-event-multiple', 'bpmn:StartEvent', { ...EVT('Message'), extraDefs: ['Timer'] }),
      V('چندگانه موازی (Parallel)', 'bpmn-icon-start-event-parallel-multiple', 'bpmn:StartEvent', { ...EVT('Message'), extraDefs: ['Timer'], parallelMultiple: true })]],
    ['intermediateEvent', 'رویداد میانی', [V('میانی ساده', 'bpmn-icon-intermediate-event-none', 'bpmn:IntermediateThrowEvent'), V('تایمر', 'bpmn-icon-intermediate-event-catch-timer', 'bpmn:IntermediateCatchEvent', EVT('Timer')),
      V('دریافت پیام', 'bpmn-icon-intermediate-event-catch-message', 'bpmn:IntermediateCatchEvent', EVT('Message')), V('ارسال پیام', 'bpmn-icon-intermediate-event-throw-message', 'bpmn:IntermediateThrowEvent', EVT('Message')),
      V('دریافت سیگنال', 'bpmn-icon-intermediate-event-catch-signal', 'bpmn:IntermediateCatchEvent', EVT('Signal')), V('ارسال سیگنال', 'bpmn-icon-intermediate-event-throw-signal', 'bpmn:IntermediateThrowEvent', EVT('Signal')),
      V('پیوند (Link)', 'bpmn-icon-intermediate-event-catch-link', 'bpmn:IntermediateCatchEvent', EVT('Link'))]],
    ['endEvent', 'رویداد پایان', [V('پایان ساده', 'bpmn-icon-end-event-none', 'bpmn:EndEvent'), V('پیام', 'bpmn-icon-end-event-message', 'bpmn:EndEvent', EVT('Message')), V('خطا', 'bpmn-icon-end-event-error', 'bpmn:EndEvent', EVT('Error')),
      V('لغو (Cancel)', 'bpmn-icon-end-event-cancel', 'bpmn:EndEvent', EVT('Cancel')), V('جبران (Compensation)', 'bpmn-icon-end-event-compensation', 'bpmn:EndEvent', EVT('Compensate')),
      V('چندگانه (Multiple)', 'bpmn-icon-end-event-multiple', 'bpmn:EndEvent', { ...EVT('Message'), extraDefs: ['Signal'] }),
      V('نهایی (Terminate)', 'bpmn-icon-end-event-terminate', 'bpmn:EndEvent', EVT('Terminate')), V('سیگنال', 'bpmn-icon-end-event-signal', 'bpmn:EndEvent', EVT('Signal')), V('Escalation', 'bpmn-icon-end-event-escalation', 'bpmn:EndEvent', EVT('Escalation'))]],
  ],
  [
    ['task', 'فعالیت', [V('فعالیت ساده', 'bpmn-icon-task', 'bpmn:Task'), V('وظیفه کاربر', 'bpmn-icon-user-task', 'bpmn:UserTask'), V('وظیفه سرویس', 'bpmn-icon-service-task', 'bpmn:ServiceTask'), V('دریافت', 'bpmn-icon-receive-task', 'bpmn:ReceiveTask'),
      V('ارسال', 'bpmn-icon-send-task', 'bpmn:SendTask'), V('اسکریپت', 'bpmn-icon-script-task', 'bpmn:ScriptTask'), V('دستی', 'bpmn-icon-manual-task', 'bpmn:ManualTask'), V('قانون کسب‌وکار', 'bpmn-icon-business-rule-task', 'bpmn:BusinessRuleTask')]],
    ['subProcess', 'زیرفرایند', [V('جمع‌شده (+)', 'bpmn-icon-subprocess-collapsed', 'bpmn:SubProcess', { isExpanded: false }), V('باز', 'bpmn-icon-subprocess-expanded', 'bpmn:SubProcess', { isExpanded: true }),
      V('تراکنش', 'bpmn-icon-transaction', 'bpmn:Transaction', { isExpanded: true }), V('رویدادی', 'bpmn-icon-event-subprocess-expanded', 'bpmn:SubProcess', { triggeredByEvent: true, isExpanded: true })]],
    ['gateway', 'دروازه', [V('انحصاری XOR', 'bpmn-icon-gateway-xor', 'bpmn:ExclusiveGateway'), V('موازی AND', 'bpmn-icon-gateway-parallel', 'bpmn:ParallelGateway'), V('فراگیر OR', 'bpmn-icon-gateway-or', 'bpmn:InclusiveGateway'),
      V('مبتنی بر رویداد', 'bpmn-icon-gateway-eventbased', 'bpmn:EventBasedGateway'), V('پیچیده', 'bpmn-icon-gateway-complex', 'bpmn:ComplexGateway')]],
    ['callActivity', 'فراخوانی فرایند', [V('فراخوانی فرایند', 'bpmn-icon-call-activity', 'bpmn:CallActivity')]],
  ],
  [['participant', 'استخر (Pool)', [V('استخر', 'bpmn-icon-participant', 'bpmn:Participant'), V('افزودن Lane به استخر انتخاب‌شده', 'bpmn-icon-lane-insert-below', 'bpmn:Lane'), V('مایل‌استون (Milestone)', 'bpmn-icon-group', 'bpmn:Milestone')]]],
  [
    ['dataObject', 'شیء داده', [V('شیء داده', 'bpmn-icon-data-object', 'bpmn:DataObjectReference')]], ['dataStore', 'مخزن داده', [V('مخزن داده', 'bpmn-icon-data-store', 'bpmn:DataStoreReference')]],
    ['group', 'گروه', [V('گروه', 'bpmn-icon-group', 'bpmn:Group')]], ['annotation', 'یادداشت', [V('یادداشت', 'bpmn-icon-text-annotation', 'bpmn:TextAnnotation')]],
  ],
];
const PAGES = { a4: [1123, 794, 'A4 افقی'], a3: [1587, 1123, 'A3 افقی'], a2: [2245, 1587, 'A2 افقی'], auto: [900, 640, 'خودکار (کوچک)'], inf: [1587, 1123, 'بی‌نهایت'] };
function loadPageKey() { try { const k = localStorage.getItem('studio.page'); return PAGES[k] ? k : 'a3'; } catch { return 'a3'; } }
const SWATCHES = [['آبی', '#dbeafe', '#1d4ed8'], ['سبز', '#dcfce7', '#15803d'], ['زرد', '#fef9c3', '#ca8a04'], ['قرمز', '#fee2e2', '#b91c1c'], ['بنفش', '#ede9fe', '#6d28d9'], ['خاکستری', '#e5e7eb', '#374151']];

function setSnap(inst, on) {
  const gs = inst.get('gridSnapping', false);
  if (!gs) return false;
  try { if (typeof gs.toggleActive === 'function') gs.toggleActive(on); else if (typeof gs.setActive === 'function') gs.setActive(on); else return false; return true; }
  catch { return false; }
}

/* align / distribute implemented here (only needs modeling.moveElements) so it does not depend on optional bpmn-js modules */
function pickShapes(inst) {
  const sel = inst.get('selection').get().filter((e) => !e.waypoints && !e.labelTarget && e.type !== 'label' && e.width);
  const set = new Set(sel);
  return sel.filter((e) => !(e.parent && set.has(e.parent)));      // a moved container already carries its children
}
function alignManual(inst, type) {
  const els = pickShapes(inst); if (els.length < 2) return false;
  const modeling = inst.get('modeling');
  const minL = Math.min(...els.map((e) => e.x)), maxR = Math.max(...els.map((e) => e.x + e.width));
  const minT = Math.min(...els.map((e) => e.y)), maxB = Math.max(...els.map((e) => e.y + e.height));
  const moves = els.map((e) => {
    let dx = 0, dy = 0;
    if (type === 'left') dx = minL - e.x;
    if (type === 'right') dx = maxR - (e.x + e.width);
    if (type === 'center') dx = (minL + maxR) / 2 - (e.x + e.width / 2);
    if (type === 'top') dy = minT - e.y;
    if (type === 'bottom') dy = maxB - (e.y + e.height);
    if (type === 'middle') dy = (minT + maxB) / 2 - (e.y + e.height / 2);
    return [e, Math.round(dx), Math.round(dy)];
  });
  for (const [e, dx, dy] of moves) if (dx || dy) modeling.moveElements([e], { x: dx, y: dy });
  return true;
}
function distributeManual(inst, axis) {
  const els = pickShapes(inst); if (els.length < 3) return false;
  const modeling = inst.get('modeling'), h_ = axis === 'horizontal';
  const pos = (e) => (h_ ? e.x : e.y), size = (e) => (h_ ? e.width : e.height);
  const sorted = [...els].sort((a, b) => pos(a) - pos(b));
  const first = sorted[0], last = sorted[sorted.length - 1];
  const span = pos(last) + size(last) - pos(first), total = sorted.reduce((t, e) => t + size(e), 0);
  const gap = (span - total) / (sorted.length - 1);
  let cursor = pos(first) + size(first) + gap;
  const moves = [];
  for (let i = 1; i < sorted.length - 1; i++) { moves.push([sorted[i], Math.round(cursor - pos(sorted[i]))]); cursor += size(sorted[i]) + gap; }
  for (const [e, d] of moves) if (d) modeling.moveElements([e], h_ ? { x: d, y: 0 } : { x: 0, y: d });
  return true;
}

async function fileToImage(file) {
  if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) throw new Error('فقط تصویر PNG، JPEG، GIF یا WebP پذیرفته می‌شود');
  if (file.size > 6e6) throw new Error('حجم تصویر بیش از ۶ مگابایت است');
  const url = URL.createObjectURL(file), img = new Image();
  await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('تصویر خوانده نشد')); img.src = url; });
  const k = Math.min(1, 900 / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
  const src = file.type === 'image/jpeg' ? c.toDataURL('image/jpeg', 0.85) : c.toDataURL('image/png');
  const w = Math.min(360, c.width), hh = Math.min(300, Math.round(w * c.height / c.width));
  return { src, w, h: hh };
}

/* ---- left toolbox: icon strip with drop-down variants (like the reference palette) ---- */
function buildDock(ed, ops) {
  const inst = ed.modeler;
  let fly = null, flyOff = null;
  const closeFly = () => { if (fly) { flyOff && flyOff(); fly.remove(); fly = null; } };
  const openFly = (anchor, items) => {
    if (fly && fly._anchor === anchor) return closeFly();
    closeFly();
    fly = h('div', { class: 'fly', role: 'menu' }, items); fly._anchor = anchor;
    host().append(fly);
    const r = anchor.getBoundingClientRect();
    fly.style.left = Math.round(r.right + 6) + 'px';
    fly.style.top = Math.max(8, Math.min(r.top, innerHeight - fly.offsetHeight - 8)) + 'px';
    const out = (e) => { if (fly && !fly.contains(e.target) && !anchor.contains(e.target)) closeFly(); };
    const esc = (e) => { if (e.key === 'Escape') closeFly(); };
    setTimeout(() => { document.addEventListener('pointerdown', out, true); document.addEventListener('keydown', esc); }, 0);
    flyOff = () => { document.removeEventListener('pointerdown', out, true); document.removeEventListener('keydown', esc); };
  };
  const fitem = (label, icon, fn, on) => h('button', { class: 'fitem' + (on ? ' on' : ''), role: 'menuitem', onclick: (ev) => { closeFly(); fn(ev); } }, icon ? h('i', { class: icon }) : null, label);

  const cell = (key, title, variants) => {
    const wrap = h('div', { class: 'cell', 'data-key': key });
    wrap.append(h('button', { class: 'main', title, 'aria-label': title, onclick: (ev) => { closeFly(); const v = variants[0]; ops.start(ev, A(v[2], v[3])); } }, dockIcon(key)));
    if (variants.length > 1) {
      const arr = h('button', { class: 'arr', title: 'انواع ' + title, 'aria-label': 'انواع ' + title, onclick: () => openFly(arr, variants.map((v) => fitem(v[0], v[1], (ev) => ops.start(ev, A(v[2], v[3]))))) }, '▸');
      wrap.append(arr);
    }
    return wrap;
  };
  const tool = (icon, title, fn) => h('div', { class: 'cell' }, h('button', { class: 'main', title, 'aria-label': title, onclick: (ev) => { closeFly(); fn(ev); } }, h('i', { class: icon + ' ti' })));
  const svc = (name) => inst.get(name, false);

  const toolCells = [];
  if (svc('handTool')) toolCells.push(tool('bpmn-icon-hand-tool', 'ابزار دست (جابه‌جایی بوم)', (ev) => svc('handTool').activateHand(ev)));
  if (svc('lassoTool')) toolCells.push(tool('bpmn-icon-lasso-tool', 'انتخاب با کادر', (ev) => svc('lassoTool').activateSelection(ev)));
  if (svc('spaceTool')) toolCells.push(tool('bpmn-icon-space-tool', 'ایجاد/کم‌کردن فاصله', (ev) => svc('spaceTool').activateSelection(ev)));
  if (svc('globalConnect')) toolCells.push(tool('bpmn-icon-connection-multi', 'اتصال (جریان توالی / پیام / ارتباط، خودکار)', (ev) => svc('globalConnect').start(ev)));

  const special = [
    h('div', { class: 'cell' }, h('button', { class: 'main', title: 'سرتیتر', 'aria-label': 'سرتیتر', onclick: (ev) => { closeFly(); ops.header(ev); } }, dockIcon('header'))),
    h('div', { class: 'cell' }, h('button', { class: 'main', title: 'تصویر', 'aria-label': 'تصویر', onclick: () => { closeFly(); ops.image(); } }, dockIcon('image'))),
  ];
  const gearBtn = h('button', { class: 'arr gear', title: 'تنظیمات بوم (شبکه، چسبیدن، اندازه‌ی برگه)', 'aria-label': 'تنظیمات بوم' }, '⚙');
  gearBtn.addEventListener('click', () => openFly(gearBtn, [
    fitem('نمایش شبکه', null, () => { ed.grid = !ed.grid; ops.setGrid(ed.grid); }, ed.grid),
    inst.get('gridSnapping', false) ? fitem('چسبیدن به شبکه', null, () => { ed.snap = !ed.snap; ops.setSnap(ed.snap); }, ed.snap) : null,
    h('div', { class: 'fsep' }, 'اندازه‌ی برگه'),
    ...Object.entries(PAGES).map(([k, p]) => fitem(p[2], null, () => ops.setPage(k), ed.pageKey === k)),
  ]));

  const collapsedKey = 'studio.dock';
  const dock = h('div', { class: 'dock', dir: 'ltr' });
  const flat = Object.fromEntries([...DOCK_GROUPS[0], ...DOCK_GROUPS[1]].map((c) => [c[0], c]));
  const sub = [flat.subProcess[0], flat.subProcess[1], [...flat.subProcess[2], ...flat.callActivity[2]]];
  const layout = [['startEvent', 'task', null, 'gateway', 'intermediateEvent', 'endEvent'].map((k) => (k ? flat[k] : sub)), DOCK_GROUPS[2], DOCK_GROUPS[3]];
  const body = h('div', { class: 'dbody' },
    h('div', { class: 'cells' }, toolCells), toolCells.length ? h('hr') : null,
    layout.map((g) => [h('div', { class: 'cells' }, g.map(([k, t, v]) => cell(k, t, v))), h('hr')]),
    h('div', { class: 'cells' }, special), h('hr'), h('div', { class: 'cells' }, h('div', { class: 'cell wide' }, gearBtn)));
  const toggle = h('button', { class: 'collapse', title: 'جمع/باز کردن جعبه‌ابزار', 'aria-label': 'جمع/باز کردن جعبه‌ابزار', onclick: () => {
    dock.classList.toggle('collapsed'); toggle.textContent = dock.classList.contains('collapsed') ? '▶' : '◀';
    try { localStorage.setItem(collapsedKey, dock.classList.contains('collapsed') ? '1' : '0'); } catch {}
    closeFly(); setTimeout(ops.resized, 0);
  } }, '◀');
  dock.append(toggle, body);
  try { if (localStorage.getItem(collapsedKey) === '1') { dock.classList.add('collapsed'); toggle.textContent = '▶'; } } catch {}
  dock._close = closeFly;
  return dock;
}

async function viewEditor(id, vNum) {
  shell(h('p', { class: 'empty' }, 'در حال بارگذاری…'), true);
  const ed = S.ed = { id, dirty: false, modeler: null, viewer: null, grid: true, snap: true, pageKey: loadPageKey(), page: null, ro: null };
  try { [ed.d, ed.versions] = await Promise.all([http('/api/diagrams/' + id), http(`/api/diagrams/${id}/versions`)]); }
  catch (e) { return shell(h('p', { class: 'empty err' }, e.message)); }
  const head = ed.d.headVersion;
  ed.shown = vNum && vNum !== head ? vNum : head;
  ed.readOnly = !isDesigner() || ed.shown !== head || !!ed.d.archived;
  let ver;
  try { ver = await http(`/api/diagrams/${id}/versions/${ed.shown}`); } catch (e) { return shell(h('p', { class: 'empty err' }, e.message)); }
  await StudioBpmn.ready();

  const dirtyEl = h('span', { class: 'chip changed', hidden: true }, '● ذخیره‌نشده');
  const titleEl = h('b', {}, ed.d.title), metaEl = h('small', {});
  const setMeta = () => { titleEl.textContent = ed.d.title; metaEl.textContent = [ed.d.system, ed.d.actor && 'عامل: ' + ed.d.actor, ed.d.role && 'نقش: ' + ed.d.role].filter(Boolean).join(' · '); };
  setMeta();
  const mod = h('div', { class: 'cv', dir: 'ltr' }), vw = h('div', { class: 'cv', dir: 'ltr' });
  const fileIn = h('input', { type: 'file', accept: '.bpmn,.xml,.bpm', hidden: true });
  const imgIn = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', hidden: true });
  const cur = () => (ed.readOnly ? ed.viewer : ed.modeler);

  const exportSel = h('select', { 'aria-label': 'خروجی', style: 'width:auto', onchange: async (e) => {
    const k = e.target.value; e.target.value = ''; if (!k) return;
    const base = `${ed.d.title}-v${ed.shown}`;
    try {
      if (k === 'bpmn') download((await cur().saveXML({ format: true })).xml, base + '.bpmn', 'application/xml');
      if (k === 'xml') download((await cur().saveXML({ format: true })).xml, base + '.xml', 'application/xml');
      if (k === 'svg') download(await withFonts((await cur().saveSVG()).svg), base + '.svg', 'image/svg+xml');
      if (k === 'png') download(await svgToPng((await cur().saveSVG()).svg), base + '.png');
      if (k === 'pdf') window.open(`${BASE}poster.html?d=${id}&v=${ed.shown}#print`, '_blank', 'noopener');
    } catch (err) { toast(err.message, true); }
  } }, h('option', { value: '' }, 'خروجی…'), h('option', { value: 'bpmn' }, 'BPMN 2.0 (‎.bpmn‎)'), h('option', { value: 'xml' }, 'XML (‎.xml‎)'),
  h('option', { value: 'svg' }, 'تصویر SVG'), h('option', { value: 'png' }, 'تصویر PNG'), h('option', { value: 'pdf' }, 'پوستر / PDF'));

  const histBtn = h('button', { class: 'btn icon', title: 'تاریخچه نسخه‌ها', 'aria-label': 'تاریخچه نسخه‌ها', onclick: async (e) => {
    const pop = popover(e.currentTarget, h('div', { class: 'empty' }, 'در حال بارگذاری…'));
    try { ed.versions = await http(`/api/diagrams/${id}/versions`); pop.replaceChildren(versionList(id, ed.versions, { head: ed.d.headVersion, shown: ed.shown, editor: true })); }
    catch (err) { pop.replaceChildren(h('div', { class: 'empty err' }, err.message)); }
  } }, '☰');
  const fsBtn = h('button', { class: 'btn', onclick: () => (document.fullscreenElement ? document.exitFullscreen() : editorEl.requestFullscreen?.()) }, '⛶ تمام‌صفحه');

  const bar = h('div', { class: 'ebar' },
    h('a', { class: 'btn small', href: '#/' }, '→ گردش‌کارها'), histBtn,
    h('div', { class: 'ttl' }, titleEl, metaEl), h('span', { class: 'vbadge ltr' }, 'v' + ed.shown), dirtyEl,
    isDesigner() && !ed.d.archived ? h('button', { class: 'btn small icon', title: 'ویرایش مشخصات', onclick: editMeta }, '✎') : null,
    h('span', { class: 'grp' },
      !ed.readOnly ? h('button', { class: 'btn primary', onclick: saveFlow }, 'ثبت نسخه جدید') : null,
      !ed.readOnly ? h('button', { class: 'btn', onclick: () => fileIn.click(), title: 'ورود از BPMN / XML / BPM' }, 'ورود فایل') : null,
      exportSel),
    h('span', { class: 'grp' }, h('button', { class: 'btn', onclick: idsDlg, title: 'شناسه‌ی مرحله‌ها برای اتصال سیستم‌های دیگر' }, 'شناسه مراحل'), h('a', { class: 'btn', href: `${BASE}poster.html?d=${id}&v=${ed.shown}`, target: '_blank', rel: 'noopener' }, 'پوستر'),
      isDesigner() && !ed.d.archived ? h('button', { class: 'btn', onclick: shareDlg }, 'اشتراک‌گذاری') : null, fsBtn));

  const banner = h('div', { class: 'banner', hidden: ed.shown === head && !ed.d.archived },
    h('span', {}, ed.d.archived ? 'این گردش کار بایگانی شده و فقط‌خواندنی است.' : `نسخه v${ed.shown} (فقط‌خواندنی) — آخرین نسخه v${head} است.`),
    ed.shown !== head ? h('a', { class: 'btn small', href: '#/d/' + id }, 'بازگشت به آخرین نسخه') : null,
    isDesigner() && ed.shown !== head && !ed.d.archived ? h('button', { class: 'btn small primary', onclick: () => restore(id, ed.shown, head) }, 'بازگردانی این نسخه') : null);

  const coordEl = h('span', { class: 'coord' }, '0 × 0 px'), selEl = h('span', {}, ''), zoomEl = h('span', {}, ''), pageEl = h('span', {}, '');
  const backBtn = h('button', { class: 'btn primary backbtn', hidden: true, onclick: () => toDiagram() }, '↩ بازگشت به نمودار');
  const idBtn = h('button', { class: 'idchip', hidden: true, title: 'کلیک: کپی شناسه', onclick: async () => toast((await copyText(ed.selected.id)) ? 'شناسه کپی شد' : 'کپی نشد') });
  const idEdit = h('button', { class: 'idchip', hidden: true, title: 'ویرایش شناسه', 'aria-label': 'ویرایش شناسه', onclick: () => editId() }, '✎');
  const statusBar = h('div', { class: 'statusbar', dir: 'ltr' }, h('span', { title: 'موقعیت نشانگر روی بوم' }, '⌖ ', coordEl), h('span', { title: 'اندازه‌ی عنصر انتخاب‌شده' }, '▭ ', selEl), h('span', { title: 'شناسه‌ی عنصر انتخاب‌شده' }, idBtn, ' ', idEdit), h('span', { title: 'زوم' }, '🔍 ', zoomEl), h('span', { title: 'اندازه‌ی برگه' }, '▦ ', pageEl));
  const cvwrap = h('div', { class: 'cvwrap' }, mod, vw, backBtn, statusBar);
  const stage = h('div', { class: 'stage' }, cvwrap);
  const tools = h('div', { class: 'tools' });
  const editorEl = h('div', { class: 'editor' }, bar, tools, banner, stage);
  shell(editorEl, true);
  ed.onFs = () => { fsBtn.textContent = document.fullscreenElement ? '✕ خروج از تمام‌صفحه' : '⛶ تمام‌صفحه'; };
  document.addEventListener('fullscreenchange', ed.onFs);

  const pageSize = () => { const p = PAGES[ed.pageKey]; return { w: p[0], h: p[1] }; };
  try {
    if (ed.readOnly) {
      mod.hidden = true; tools.hidden = true;
      ed.viewer = new BpmnViewer({ container: vw, ...StudioBpmn.options('viewer') });
      await ed.viewer.importXML(ver.xml);
      ed.page = StudioBpmn.page(ed.viewer, { ...pageSize(), grid: false, infinite: ed.pageKey === 'inf' }); ed.page.fit();
    } else {
      vw.hidden = true;
      ed.modeler = new BpmnJS({ container: mod, keyboard: { bindTo: document }, ...StudioBpmn.options('modeler') });
      await ed.modeler.importXML(ver.xml);
      ed.page = StudioBpmn.page(ed.modeler, { ...pageSize(), grid: ed.grid, infinite: ed.pageKey === 'inf' }); ed.page.fit();
      if (!setSnap(ed.modeler, ed.snap)) ed.snap = false;
      ed.modeler.on('commandStack.changed', () => { ed.dirty = true; dirtyEl.hidden = false; });
      buildTools();
      const ops = {
        start: (ev, a) => startCreate(ev, a), header: (ev) => startHeader(ev), image: () => imgIn.click(),
        setGrid: (on) => ed.page.setGrid(on), setSnap: (on) => setSnap(ed.modeler, on),
        setPage: (k) => { ed.pageKey = k; try { localStorage.setItem('studio.page', k); } catch {} if (k === 'inf') ed.page.setInfinite(true); else { const p = pageSize(); ed.page.setSize(p.w, p.h); } ed.page.fit(); },
        resized: () => { try { ed.modeler.get('canvas').resized(); ed.page.clamp(); } catch {} },
      };
      ed.dock = buildDock(ed, ops);
      stage.insertBefore(ed.dock, cvwrap);
      // Shortcuts use event.code (physical key), so they also work on the Persian keyboard layout where event.key is a Persian letter.
      ed.onKey = (e) => {
        const t = e.target;
        if ((t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) || document.querySelector('dialog[open]')) return;
        if (!(e.ctrlKey || e.metaKey)) { if (e.code === 'Home') { e.preventDefault(); toDiagram(); } return; }
        const act = { KeyZ: e.shiftKey ? 'redo' : 'undo', KeyY: 'redo', KeyS: 'save', KeyC: 'copy', KeyV: 'paste', KeyA: 'selectAll' }[e.code];
        if (!act) return;
        e.preventDefault(); e.stopPropagation();
        if (act === 'save') return saveFlow();
        if (act === 'undo') ed.modeler.get('commandStack').undo();
        else if (act === 'redo') ed.modeler.get('commandStack').redo();
        else { const ea = ed.modeler.get('editorActions', false); if (ea) ea.trigger(act); }
      };
      window.addEventListener('keydown', ed.onKey, true);
      StudioBpmn.headerHandler = (info) => headerForm(info);
      StudioBpmn.innerEditHandler = (info) => inlineEdit(info.element);
    }
    // status bar: pointer position in diagram pixels, selection size, zoom, page size; and the "back to diagram" button
    const refreshStatus = () => {
      try {
        const inst = cur(), vb = inst.get('canvas').viewbox(), c = ed.page && ed.page.contentBox();
        zoomEl.textContent = Math.round((vb.scale || 1) * 100) + '%';
        const b = ed.page && ed.page.bounds(); pageEl.textContent = !b ? '' : ed.page.isInfinite() ? '∞' : `${Math.round(b.x2 - b.x1)} × ${Math.round(b.y2 - b.y1)} px`;
        backBtn.hidden = !c || (c.x2 > vb.x && c.x1 < vb.x + vb.width && c.y2 > vb.y && c.y1 < vb.y + vb.height);
      } catch { /* status is informational only */ }
    };
    cvwrap.addEventListener('mousemove', (e) => {
      try { const vb = cur().get('canvas').viewbox(), r = cvwrap.getBoundingClientRect(); coordEl.textContent = `${Math.round(vb.x + (e.clientX - r.left) / (vb.scale || 1))} × ${Math.round(vb.y + (e.clientY - r.top) / (vb.scale || 1))} px`; } catch { /* ignore */ }
    });
    cvwrap.addEventListener('mouseleave', () => { coordEl.textContent = '0 × 0 px'; });
    cur().on('canvas.viewbox.changed', refreshStatus);
    cur().on('commandStack.changed', refreshStatus);
    const showId = (one) => { ed.selected = one; idBtn.hidden = !one; idBtn.textContent = one ? 'id: ' + one.id : ''; idEdit.hidden = !one || ed.readOnly; };
    cur().on('selection.changed', (e) => { const n = e && e.newSelection; showId(n && n.length === 1 && !n[0].labelTarget ? n[0] : null); });
    cur().on('selection.changed', (e) => { const n = e && e.newSelection; selEl.textContent = n && n.length === 1 && n[0].width ? `${Math.round(n[0].width)} × ${Math.round(n[0].height)} px` : n && n.length > 1 ? `${n.length} عنصر` : ''; });
    refreshStatus();
    ed.ro = new ResizeObserver(() => { try { cur().get('canvas').resized(); ed.page && ed.page.clamp(); } catch {} });
    ed.ro.observe(cvwrap);
    StudioBpmn.redraw(cur());                // text is re-measured with the loaded fonts
  } catch (e) { stage.replaceChildren(h('p', { class: 'empty err' }, 'نمایش نمودار ممکن نشد: ' + e.message)); return; }

  fileIn.addEventListener('change', async () => {
    const f = fileIn.files[0]; fileIn.value = ''; if (!f) return;
    try {
      const xml = await readBpmnFile(f);
      await ed.modeler.importXML(xml); ed.page.refresh(true); ed.page.fit();
      ed.dirty = true; dirtyEl.hidden = false;
      toast('فایل وارد شد. پس از بررسی، «ثبت نسخه جدید» را بزنید تا تغییرات (نسبت به نسخه قبل) ثبت شود');
    } catch (e) { toast(e.message, true); }
  });
  imgIn.addEventListener('change', async () => {
    const f = imgIn.files[0]; imgIn.value = ''; if (!f) return;
    try {
      const im = await fileToImage(f), inst = ed.modeler;
      const ef = inst.get('elementFactory'), bf = inst.get('bpmnFactory'), canvas = inst.get('canvas'), vb = canvas.viewbox();
      const shape = ef.createShape({ type: 'bpmn:TextAnnotation', width: im.w, height: im.h });
      attachExt(bf, shape.businessObject, 'studio:Image', { src: im.src });
      inst.get('modeling').createShape(shape, { x: Math.round(vb.x + vb.width / 2), y: Math.round(vb.y + vb.height / 2) }, canvas.getRootElement());
    } catch (e) { toast(e.message, true); }
  });
  editorEl.append(fileIn, imgIn);

  function attachExt(bf, bo, type, attrs) {
    const ext = bf.create(type, attrs), wrap = bf.create('bpmn:ExtensionElements', { values: [ext] });
    ext.$parent = wrap; wrap.$parent = bo; bo.extensionElements = wrap;
  }
  function startCreate(ev, a) {
    const inst = ed.modeler, ef = inst.get('elementFactory'), bf = inst.get('bpmnFactory');
    if (a.type === 'bpmn:Lane') {            // a lane is added to an existing pool/lane instead of being dropped on the canvas
      const target = inst.get('selection').get().find((e) => e.type === 'bpmn:Participant' || e.type === 'bpmn:Lane');
      if (!target) return toast('ابتدا یک استخر (Pool) یا Lane را روی بوم انتخاب کنید', true);
      try { inst.get('modeling').addLane(target, 'bottom'); } catch { toast('افزودن Lane ممکن نشد', true); }
      return;
    }
    if (a.type === 'bpmn:Milestone') return startMilestone(ev);
    const { extraDefs, parallelMultiple, ...rest } = a.opts || {};
    const shape = a.type === 'bpmn:Participant' ? ef.createParticipantShape(true) : ef.createShape({ type: a.type, ...rest });
    const bo = shape.businessObject;
    if (bo && extraDefs) { bo.eventDefinitions = bo.eventDefinitions || []; extraDefs.forEach((d) => bo.eventDefinitions.push(bf.create('bpmn:' + d + 'EventDefinition'))); }
    if (bo && parallelMultiple) bo.parallelMultiple = true;
    inst.get('create').start(ev, shape);
  }
  // Milestone (a phase band, like in process-modelling tools): as tall as the selected pool, otherwise a default height
  function startMilestone(ev) {
    const inst = ed.modeler, ef = inst.get('elementFactory'), bf = inst.get('bpmnFactory');
    const pool = inst.get('selection').get().find((e) => e.type === 'bpmn:Participant');
    const count = inst.get('elementRegistry').filter((e) => e.businessObject && e.businessObject.extensionElements && (e.businessObject.extensionElements.values || []).some((v) => v.$type === 'studio:Milestone')).length;
    const shape = ef.createShape({ type: 'bpmn:TextAnnotation', width: 300, height: pool ? Math.round(pool.height) : 480 });
    shape.businessObject.text = 'مایل‌استون ' + (count + 1);
    attachExt(bf, shape.businessObject, 'studio:Milestone', {});
    inst.get('create').start(ev, shape);
  }
  // Diagram header: filled from the workflow's own details, editable with a double-click
  function startHeader(ev) {
    const inst = ed.modeler, ef = inst.get('elementFactory'), bf = inst.get('bpmnFactory');
    const shape = ef.createShape({ type: 'bpmn:TextAnnotation', width: 380, height: 190 });
    shape.businessObject.text = ed.d.title;
    attachExt(bf, shape.businessObject, 'studio:Header', { title: ed.d.title, author: ed.d.createdBy || S.user.username, version: 'v' + ed.d.headVersion, description: ed.d.description || '', dir: 'rtl' });
    inst.get('create').start(ev, shape);
  }
  function headerForm({ element, ext }) {
    if (ed.readOnly || !ed.modeler) return;
    const f = {
      title: h('input', { type: 'text', maxlength: 120, value: ext.title != null ? ext.title : (element.businessObject.text || '') }),
      author: h('input', { type: 'text', maxlength: 80, value: ext.author || '' }),
      version: h('input', { type: 'text', maxlength: 30, value: ext.version || '' }),
      description: h('textarea', { rows: 3, maxlength: 300 }, ext.description || ''),
      dir: h('select', {}, h('option', { value: 'rtl' }, 'راست‌به‌چپ (فارسی)'), h('option', { value: 'ltr' }, 'چپ‌به‌راست (English)')),
    };
    f.dir.value = ext.dir === 'ltr' ? 'ltr' : 'rtl';
    modal('ویرایش سرتیتر نمودار', [
      h('div', { class: 'formgrid' }, h('div', { class: 'full' }, h('label', {}, 'عنوان'), f.title), h('div', {}, h('label', {}, 'نویسنده'), f.author), h('div', {}, h('label', {}, 'نسخه'), f.version),
        h('div', { class: 'full' }, h('label', {}, 'توضیحات'), f.description), h('div', { class: 'full' }, h('label', {}, 'چیدمان'), f.dir)),
      h('p', { style: 'margin-top:.8rem' }, h('button', { class: 'btn small', onclick: () => { f.title.value = ed.d.title; f.author.value = ed.d.createdBy; f.version.value = 'v' + ed.d.headVersion; f.description.value = ed.d.description || ''; } }, 'پر کردن از مشخصات گردش کار'))],
    [{ label: 'ذخیره', kind: 'primary', onClick: async (close) => {
      const m = ed.modeler.get('modeling');
      m.updateModdleProperties(element, ext, { title: f.title.value, author: f.author.value, version: f.version.value, description: f.description.value, dir: f.dir.value });
      m.updateProperties(element, { text: f.title.value });
      close();
    } }]);
  }
  // events and gateways draw their name under the shape, so they are edited with a small box right under the shape
  function inlineEdit(element) {
    if (ed.readOnly || !ed.modeler) return;
    const inst = ed.modeler, vb = inst.get('canvas').viewbox(), sc = vb.scale || 1;
    const w = Math.max(150, element.width * sc), x = (element.x - vb.x) * sc + (element.width * sc - w) / 2, y = (element.y + element.height - vb.y) * sc + 6;   // right under the shape, where the label is
    const ta = h('textarea', { class: 'inline-edit', rows: 2, 'aria-label': 'متن شکل', style: `left:${Math.round(x)}px;top:${Math.round(y)}px;width:${Math.round(w)}px` }, element.businessObject.name || '');
    let done = false;
    const finish = (save) => {
      if (done) return; done = true;
      const v = ta.value.trim(); ta.remove();
      if (save && v !== (element.businessObject.name || '')) inst.get('modeling').updateLabel(element, v);
    };
    ta.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finish(true); } else if (e.key === 'Escape') finish(false); });
    ta.addEventListener('blur', () => finish(true));
    cvwrap.append(ta); ta.focus(); ta.select();
  }
  function editId() {
    const el = ed.selected; if (!el || ed.readOnly || !ed.modeler) return;
    const inp = h('input', { type: 'text', value: el.id, maxlength: 64, style: 'direction:ltr' });
    modal('ویرایش شناسه‌ی عنصر', [h('p', { class: 'muted' }, 'شناسه برای اتصال سیستم‌های دیگر است: فقط حروف انگلیسی، عدد و _ . - ؛ با حرف یا _ شروع شود.'), h('label', {}, 'شناسه'), inp],
      [{ label: 'ذخیره', kind: 'primary', onClick: async (close) => {
        const v = inp.value.trim();
        if (!/^[A-Za-z_][A-Za-z0-9_.\-]{0,63}$/.test(v)) { toast('شناسه نامعتبر است', true); return false; }
        if (v !== el.id && ed.modeler.get('elementRegistry').get(v)) { toast('این شناسه برای عنصر دیگری استفاده شده است', true); return false; }
        if (v !== el.id) { ed.modeler.get('modeling').updateProperties(el, { id: v }); idBtn.textContent = 'id: ' + v; }
        close();
      } }]);
  }
  async function idsDlg() {
    let m; try { m = await http(`/api/diagrams/${id}/versions/${ed.shown}/model`); } catch (e) { return toast(e.message, true); }
    const base = `${location.origin}${BASE}`;
    const copy = (t) => h('button', { class: 'btn small', title: 'کپی', onclick: async () => toast((await copyText(t)) ? 'کپی شد' : 'کپی نشد') }, '⧉');
    const rows = m.nodes.filter((n) => !n.attachedTo || true);
    modal(`شناسه‌ی مرحله‌ها — نسخه‌ی v${ed.shown}`, [
      h('p', { class: 'muted' }, 'سیستم‌های دیگر با این شناسه‌ها از API می‌پرسند «بعد از این مرحله چه می‌شود و برای چه کسی است». شناسه‌ی هر عنصر را می‌توانید در بوم (نوار پایین) هم ببینید و ویرایش کنید.'),
      h('div', { class: 'tablewrap idtable' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'شناسه'), h('th', {}, 'نام'), h('th', {}, 'نوع'), h('th', {}, 'مسئول (Lane / استخر)'), h('th', {}))),
        h('tbody', {}, rows.length ? rows.map((n) => h('tr', {}, h('td', {}, h('span', { class: 'ltr' }, n.id)), h('td', {}, n.name || '—'), h('td', {}, typeFa(n.type)), h('td', {}, n.lane || n.pool || '—'), h('td', {}, copy(n.id))))
          : [h('tr', {}, h('td', { colspan: 5, class: 'empty' }, 'مرحله‌ای در این نمودار نیست'))]))),
      h('div', { class: 'keybox' }, `# مرحله‌ی بعد و مسئول آن
GET ${base}api/v1/workflows/${id}/versions/${ed.shown}/steps/<شناسه‌ی مرحله>/next
X-Api-Key: bpmk_...

# نمایش جای پرونده روی پوستر (پیوند پوستر را با poster-link بگیرید)
${base}poster.html?t=<token>&at=<شناسه‌ی مرحله>&case=<شماره‌ی پرونده>`)], [], true);
  }
  // bring the view back to the diagram from anywhere on the page
  function toDiagram() {
    const inst = cur(); if (!inst || !ed.page) return;
    if (ed.page.contentBox()) inst.get('canvas').zoom('fit-viewport', 'auto'); else ed.page.fit();
    ed.page.clamp();
  }

  /* ---- top tool strip: align, zoom, undo, colours ---- */
  function buildTools() {
    const inst = ed.modeler, sel = () => inst.get('selection').get();
    const btn = (label, title, fn, cls = '') => h('button', { class: 'btn small ' + cls, title, onclick: fn }, label);
    const align = (t, label, title) => btn(label, title, () => { if (!alignManual(inst, t)) toast('حداقل دو عنصر را انتخاب کنید (Shift + کلیک یا کشیدن کادر)', true); });
    const dist = (a, label, title) => btn(label, title, () => { if (!distributeManual(inst, a)) toast('برای توزیع، حداقل سه عنصر لازم است', true); });
    const zoom = (f) => () => { const c = inst.get('canvas'); if (f === 0) ed.page.fit(); else c.zoom(f === 1 ? 1 : c.zoom() * f, f === 1 ? 'auto' : undefined); ed.page.clamp(); };
    const canColor = typeof inst.get('modeling').setColor === 'function';
    const color = (fill, stroke) => { const s = sel(); if (!s.length) return toast('ابتدا یک یا چند عنصر را انتخاب کنید', true); inst.get('modeling').setColor(s, { fill, stroke }); };
    tools.replaceChildren(...[
      h('span', { class: 'grp' }, h('span', { class: 'lbl' }, 'تراز'), align('left', 'چپ', 'تراز چپ'), align('center', 'وسط', 'تراز افقی وسط'), align('right', 'راست', 'تراز راست'),
        align('top', 'بالا', 'تراز بالا'), align('middle', 'میانه', 'تراز عمودی میانه'), align('bottom', 'پایین', 'تراز پایین'), dist('horizontal', 'توزیع افقی', 'فاصله‌ی افقی یکسان'), dist('vertical', 'توزیع عمودی', 'فاصله‌ی عمودی یکسان')),
      h('span', { class: 'grp' }, btn('↶', 'بازگردانی (Ctrl+Z)', () => inst.get('commandStack').undo(), 'icon'), btn('↷', 'تکرار (Ctrl+Y)', () => inst.get('commandStack').redo(), 'icon')),
      h('span', { class: 'grp' }, btn('−', 'کوچک‌نمایی', zoom(0.8), 'icon'), btn('کل برگه', 'نمایش کل برگه', zoom(0)), btn('یافتن نمودار', 'بازگشت به نمودار (کلید Home)', () => toDiagram()), btn('+', 'بزرگ‌نمایی', zoom(1.25), 'icon'), btn('۱۰۰٪', 'اندازه واقعی', zoom(1))),
      !canColor ? null : h('span', { class: 'grp' }, h('span', { class: 'lbl' }, 'رنگ عنصر انتخابی'),
        h('button', { class: 'sw reset', title: 'بازگشت به رنگ پیش‌فرض نوع عنصر', 'aria-label': 'رنگ پیش‌فرض', onclick: () => color(undefined, undefined) }),
        SWATCHES.map(([n, f, s]) => h('button', { class: 'sw', title: n, 'aria-label': n, style: `background:${f};border-color:${s}`, onclick: () => color(f, s) })))].filter(Boolean));
  }

  async function editMeta() {
    await refreshSystems();
    const form = diagramForm(ed.d);
    modal('ویرایش مشخصات گردش کار', form.el, [{ label: 'ذخیره', kind: 'primary', onClick: async (close) => {
      const v = form.values();
      if (!v.system.trim() || !v.title.trim()) { toast('سامانه و نام گردش کار الزامی است', true); return false; }
      ed.d = await http('/api/diagrams/' + id, { method: 'PATCH', body: v }); setMeta(); close();
    } }]);
  }

  async function saveFlow() {
    if (ed.readOnly) return;
    const { xml } = await ed.modeler.saveXML({ format: true });
    let prev;
    try { prev = await http(`/api/diagrams/${id}/preview`, { method: 'POST', body: { xml } }); } catch (e) { return toast(e.message, true); }
    if (!prev.items.length) return toast('تغییری نسبت به آخرین نسخه وجود ندارد');
    const msg = h('input', { type: 'text', maxlength: 200, placeholder: 'مثلاً: افزودن مسیر رد درخواست', autofocus: true });
    modal('ثبت نسخه جدید', [h('p', {}, 'این نسخه پس از ', h('b', { class: 'ltr' }, 'v' + prev.headVersion), ' ثبت می‌شود. تغییرات شما:'),
      summaryChips(prev.items), changeList(prev.items), h('label', {}, 'پیام نسخه (توضیح کوتاه تغییرات)'), msg],
    [{ label: 'ثبت نسخه', kind: 'primary', onClick: async (close) => {
      if (!msg.value.trim()) { toast('پیام نسخه را بنویسید', true); return false; }
      try {
        const r = await http(`/api/diagrams/${id}/versions`, { method: 'POST', body: { xml, message: msg.value, baseVersion: prev.headVersion } });
        ed.dirty = false; close(); toast(r.unchanged ? 'تغییری نسبت به آخرین نسخه نبود' : `نسخه v${r.version} ثبت شد`); goto('#/d/' + id);
      } catch (e) {
        if (e.status === 409 && e.data && e.data.headVersion) {
          close();
          modal('تداخل با نسخه جدیدتر', [h('p', { class: 'err' }, e.message), h('p', {}, 'نسخه خودتان را به‌صورت فایل نگه دارید، سپس صفحه را دوباره بارگذاری کنید.')],
            [{ label: 'دانلود نسخه من', onClick: () => { download(xml, ed.d.title + '-my-changes.bpmn', 'application/xml'); return false; } }]);
          return;
        }
        throw e;
      }
    } }]);
  }

  async function shareDlg() {
    const sel = h('select', {}, ed.versions.map((v) => h('option', { value: v.number }, `v${v.number} — ${v.message}`)));
    sel.value = ed.shown; const out = h('div', {});
    async function loadList() {
      const rows = await http(`/api/diagrams/${id}/shares`);
      out.replaceChildren(...rows.map((s) => {
        const url = `${location.origin}${BASE}poster.html?t=${s.token}`;
        const embed = `<iframe src="${url}&embed=1" style="width:100%;height:600px;border:0" loading="lazy"></iframe>`;
        return h('div', { class: 'kv', style: 'margin:.5rem 0' }, h('div', {}, `نسخه v${s.versionNumber}`, s.revoked ? ' (لغو شده)' : ''),
          s.revoked ? null : [h('input', { type: 'text', readonly: true, value: url, onfocus: (e) => e.target.select() }),
            h('small', { class: 'muted' }, 'کد تعبیه در سایت (نیازمند EMBED_ORIGINS روی سرور):'), h('textarea', { rows: 2, readonly: true, onfocus: (e) => e.target.select() }, embed),
            h('button', { class: 'btn small danger', onclick: async () => { await http(`/api/shares/${s.id}/revoke`, { method: 'POST' }); loadList(); } }, 'لغو پیوند')],
          h('div', { class: 'muted', style: 'font-size:.78rem' }, `${s.createdBy} · ${fa(s.createdAt)}`));
      }));
    }
    modal('اشتراک‌گذاری پوستر (فقط‌خواندنی)', [h('p', { class: 'muted' }, 'هر کس پیوند را داشته باشد بدون ورود همین نسخه را می‌بیند. هر زمان بخواهید لغو کنید.'), h('label', {}, 'نسخه'), sel, out],
      [{ label: 'ساخت پیوند جدید', kind: 'primary', onClick: async () => { await http(`/api/diagrams/${id}/shares`, { method: 'POST', body: { version: +sel.value } }); await loadList(); return false; } }]);
    loadList();
  }
}

/* ---- shared actions that don't need the editor instance ---- */
async function restore(id, n, head) {
  modal('بازگردانی نسخه', [h('p', {}, `نسخه v${n} به‌عنوان یک نسخه جدید روی آخرین نسخه ثبت می‌شود. هیچ نسخه‌ای پاک نمی‌شود.`)],
    [{ label: 'بازگردانی', kind: 'primary', onClick: async (close) => {
      const r = await http(`/api/diagrams/${id}/versions/${n}/restore`, { method: 'POST', body: { baseVersion: head } });
      close(); toast(r.unchanged ? 'این نسخه همان آخرین نسخه است' : `نسخه v${r.version} ثبت شد`); if (S.ed) S.ed.dirty = false; goto('#/d/' + id);
    } }]);
}
function tagDlg(id, n) {
  const t = h('input', { type: 'text', maxlength: 40, placeholder: 'مثلاً: تأیید-نهایی' });
  modal(`برچسب‌گذاری نسخه v${n}`, [h('label', {}, 'نام برچسب'), t], [{ label: 'افزودن', kind: 'primary', onClick: async (close) => {
    await http(`/api/diagrams/${id}/tags`, { method: 'POST', body: { name: t.value, version: n } }); close(); toast('برچسب افزوده شد');
  } }]);
}

async function openDiff(id, from, to) {
  if (from === to) return toast('دو نسخه متفاوت انتخاب کنید', true);
  let r;
  try { r = await http(`/api/diagrams/${id}/diff?from=${from}&to=${to}`); } catch (e) { return toast(e.message, true); }
  const oldCv = h('div', { class: 'cv2' }), newCv = h('div', { class: 'cv2' });
  let vOld, vNew;
  const list = changeList(r.items, (i) => { for (const v of [vOld, vNew]) { try { const el = v.get('elementRegistry').get(i.id); if (el) v.get('canvas').scrollToElement(el); } catch {} } });
  const m = modal(`تغییرات v${from} ← v${to}`, [summaryChips(r.items), list,
    h('div', { class: 'panes' }, h('div', { class: 'pane' }, h('h4', {}, `قبل (v${from}) — قرمز: حذف‌شده`), oldCv),
      h('div', { class: 'pane' }, h('h4', {}, `بعد (v${to}) — سبز: افزوده · نارنجی: تغییر · آبی خط‌چین: جابه‌جا`), newCv))], [], true);
  vOld = new BpmnViewer({ container: oldCv, ...StudioBpmn.options('viewer') }); vNew = new BpmnViewer({ container: newCv, ...StudioBpmn.options('viewer') });
  const stop = () => { try { vOld.destroy(); vNew.destroy(); } catch {} };
  m.el.addEventListener('close', stop); m.el.addEventListener('cancel', stop);
  await Promise.all([vOld.importXML(r.fromXml), vNew.importXML(r.toXml)]);
  const mark = (v, kinds) => { const cv = v.get('canvas'), reg = v.get('elementRegistry'); for (const i of r.items) if (kinds.includes(i.kind) && reg.get(i.id)) cv.addMarker(i.id, 'diff-' + i.kind); cv.zoom('fit-viewport', 'center'); };
  mark(vOld, ['removed', 'changed', 'moved']); mark(vNew, ['added', 'changed', 'moved']);
  let busy = false;
  const sync = (a, b) => a.on('canvas.viewbox.changed', () => { if (busy) return; busy = true; b.get('canvas').viewbox(a.get('canvas').viewbox()); busy = false; });
  sync(vOld, vNew); sync(vNew, vOld);
}

/* ================= admin ================= */
async function viewAdmin() {
  const usersEl = h('div'), auditEl = h('div');
  const filter = h('input', { type: 'search', placeholder: 'جست‌وجو در گزارش ممیزی…' });
  let audit = [];
  const drawAudit = () => {
    const needle = norm(filter.value).trim();
    const rows = audit.filter((a) => !needle || norm([a.userName, a.action, ACTION_FA[a.action], a.detail].join(' ')).includes(needle));
    auditEl.replaceChildren(h('div', { class: 'tablewrap', style: 'max-height:440px' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'زمان'), h('th', {}, 'کاربر'), h('th', {}, 'رویداد'), h('th', {}, 'جزئیات'))),
      h('tbody', {}, rows.length ? rows.map((a) => h('tr', {}, h('td', {}, fa(a.timestamp)), h('td', {}, a.userName), h('td', {}, h('span', { class: 'act ' + actionTone(a.action) }, ACTION_FA[a.action] || a.action)),
        h('td', { class: 'muted', title: a.detail || '' }, h('span', { class: 'ltr' }, fmtDetail(a.detail).slice(0, 80))))) : [h('tr', {}, h('td', { colspan: 4, class: 'empty' }, 'رویدادی یافت نشد'))]))));
  };
  filter.addEventListener('input', drawAudit);
  const ext = !!S.user.external;
  async function load() {
    const [users, rows] = await Promise.all([ext ? [] : http('/api/users'), http('/api/audit')]);
    audit = rows;
    if (!ext) usersEl.replaceChildren(h('div', { class: 'tablewrap' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'کاربر'), h('th', {}, 'نقش'), h('th', {}, 'وضعیت'), h('th', {}, 'عملیات'))),
      h('tbody', {}, users.map((u) => {
        const self = u.username === S.user.username;
        const role = h('select', { class: 'inline', disabled: self, 'aria-label': 'نقش ' + u.username, onchange: async (e) => {
          try { await http(`/api/users/${u.id}/role`, { method: 'POST', body: { role: e.target.value } }); toast('نقش تغییر کرد'); } catch (err) { toast(err.message, true); }
          load();
        } }, ['viewer', 'designer', 'admin'].map((r) => h('option', { value: r }, ROLE_FA[r])));
        role.value = u.role;
        return h('tr', {}, h('td', {}, h('span', { class: 'who2' }, h('span', { class: 'avatar' }, u.username.slice(0, 1).toUpperCase()), u.username)), h('td', {}, role),
          h('td', {}, h('span', { class: 'act ' + (u.disabled ? 'bad' : 'good') }, u.disabled ? 'غیرفعال' : 'فعال')),
          h('td', {}, h('span', { class: 'seg' },
            self ? null : h('button', { class: 'btn small', onclick: async () => { await http(`/api/users/${u.id}/disabled`, { method: 'POST', body: { disabled: !u.disabled } }); load(); } }, u.disabled ? 'فعال‌سازی' : 'غیرفعال‌سازی'),
            h('button', { class: 'btn small', onclick: () => resetPw(u) }, 'بازنشانی رمز'))));
      })))));
    drawAudit();
  }
  function resetPw(u) {
    const pw = h('input', { type: 'password', autocomplete: 'new-password' });
    modal('بازنشانی رمز ' + u.username, [h('label', {}, 'رمز جدید (حداقل ۱۰ نویسه)'), pw], [{ label: 'ذخیره', kind: 'primary', onClick: async (close) => { await http(`/api/users/${u.id}/password`, { method: 'POST', body: { password: pw.value } }); toast('رمز بازنشانی شد'); close(); } }]);
  }
  const keysEl = h('div'), kname = h('input', { type: 'text', maxlength: 80, placeholder: 'نام سیستم مصرف‌کننده، مثلاً «سامانه‌ی پرونده‌ها»' });
  const API_HELP = `GET  api/v1/workflows
GET  api/v1/workflows/{id}
GET  api/v1/workflows/{id}/versions/{n|latest}/model
GET  api/v1/workflows/{id}/versions/{n|latest}/start
GET  api/v1/workflows/{id}/versions/{n|latest}/steps/{stepId}/next
POST api/v1/workflows/{id}/versions/{n|latest}/poster-link

هدر: X-Api-Key: bpmk_...   (یا Authorization: Bearer bpmk_...)`;
  async function loadKeys() {
    const keys = await http('/api/apikeys');
    keysEl.replaceChildren(h('div', { class: 'tablewrap' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'نام'), h('th', {}, 'کلید'), h('th', {}, 'ساخته‌شده'), h('th', {}, 'آخرین استفاده'), h('th', {}, 'وضعیت'), h('th', {}))),
      h('tbody', {}, keys.length ? keys.map((k) => h('tr', {}, h('td', {}, k.name), h('td', {}, h('span', { class: 'ltr' }, k.prefix + '…')), h('td', {}, `${k.createdBy} · ${faDate(k.createdAt)}`),
        h('td', {}, k.lastUsedAt ? fa(k.lastUsedAt) : 'هنوز استفاده نشده'), h('td', {}, h('span', { class: 'act ' + (k.revoked ? 'bad' : 'good') }, k.revoked ? 'لغو شده' : 'فعال')),
        h('td', {}, k.revoked ? null : h('button', { class: 'btn small danger', onclick: async () => { await http(`/api/apikeys/${k.id}/revoke`, { method: 'POST' }); toast('کلید لغو شد'); loadKeys(); } }, 'لغو'))))
        : [h('tr', {}, h('td', { colspan: 6, class: 'empty' }, 'هنوز کلیدی ساخته نشده'))]))));
  }
  async function createKey() {
    try {
      const r = await http('/api/apikeys', { method: 'POST', body: { name: kname.value } });
      kname.value = ''; loadKeys();
      const box = h('input', { type: 'text', readonly: true, value: r.key, style: 'direction:ltr' });
      modal('کلید API ساخته شد', [h('p', { class: 'err' }, 'این کلید فقط همین یک بار نشان داده می‌شود؛ همین حالا آن را در جای امن ذخیره کنید.'), box,
        h('p', { style: 'margin-top:.7rem' }, h('button', { class: 'btn', onclick: async () => toast((await copyText(r.key)) ? 'کپی شد' : 'کپی نشد؛ کلید را دستی انتخاب کنید') }, 'کپی کلید')),
        h('div', { class: 'keybox' }, `curl -H "X-Api-Key: ${r.key}" ${location.origin}${BASE}api/v1/workflows`)], []);
      box.focus(); box.select();
    } catch (e) { toast(e.message, true); }
  }
  const un = h('input', { type: 'text', autocomplete: 'off' }), pw = h('input', { type: 'password', autocomplete: 'new-password' });
  const role = h('select', {}, h('option', { value: 'viewer' }, 'بیننده'), h('option', { value: 'designer' }, 'طراح'), h('option', { value: 'admin' }, 'مدیر'));
  shell(h('div', {}, h('div', { class: 'phead' }, h('div', {}, h('h1', {}, 'مدیریت'), h('p', { class: 'muted' }, 'کاربران، نقش‌ها و گزارش ممیزی'))),
    ext ? h('p', { class: 'muted', style: 'margin-bottom:1rem' }, 'کاربران و نقش‌ها از سایت اصلی (ورود یکپارچه) مدیریت می‌شوند.') : h('div', { class: 'grid2' },
      h('section', { class: 'card' }, h('h3', {}, 'کاربران'), usersEl),
      h('section', { class: 'card' }, h('h3', {}, 'کاربر جدید'), h('label', {}, 'نام کاربری (انگلیسی)'), un, h('label', {}, 'رمز عبور (حداقل ۱۰ نویسه)'), pw, h('label', {}, 'نقش'), role,
        h('p', { style: 'margin-top:1rem' }, h('button', { class: 'btn primary', onclick: async () => {
          try { await http('/api/users', { method: 'POST', body: { username: un.value, password: pw.value, role: role.value } }); un.value = pw.value = ''; load(); toast('کاربر ساخته شد'); }
          catch (e) { toast(e.message, true); }
        } }, 'ساخت کاربر')))),
    h('section', { class: 'card', style: 'margin-top:1.2rem' }, h('h3', {}, 'کلیدهای API (برای سیستم‌های دیگر)'),
      h('p', { class: 'muted' }, 'سیستم‌های دیگر با این کلیدها فقط می‌توانند ساختار گردش‌کارها را بخوانند: مرحله‌ی بعد و مسئول هر مرحله. کلید فقط هنگام ساخت یک بار نمایش داده می‌شود.'),
      h('div', { class: 'toolbar' }, kname, h('button', { class: 'btn primary', onclick: createKey }, 'ساخت کلید')), keysEl,
      h('details', { style: 'margin-top:.8rem' }, h('summary', {}, 'مسیرهای API'), h('div', { class: 'keybox' }, API_HELP))),
    h('section', { class: 'card', style: 'margin-top:1.2rem' }, h('h3', {}, 'گزارش ممیزی (۳۰۰ رویداد آخر، غیرقابل ویرایش)'), h('div', { class: 'toolbar' }, searchBox(filter)), auditEl)));
  load().catch((e) => toast(e.message, true)); loadKeys().catch((e) => toast(e.message, true));
}

boot();
