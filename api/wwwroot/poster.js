'use strict';
(async () => {
  document.documentElement.dataset.theme = 'light';
  document.documentElement.style.removeProperty('--accent');
  const q = new URLSearchParams(location.search);
  if (q.get('embed') === '1') $('#poster').classList.add('embed');
  const canvas = $('#canvas');
  const fail = (m) => { canvas.replaceChildren(h('p', { class: 'err', style: 'padding:30px' }, m)); };

  /* ---- load data (public link or signed-in user) ---- */
  let data;
  try {
    if (q.get('t')) {
      data = await http('/api/public/' + encodeURIComponent(q.get('t')));
    } else {
      const id = q.get('d') || '';
      if (!/^[0-9a-f-]{36}$/i.test(id)) return fail('آدرس نامعتبر است');
      const dd = await http('/api/diagrams/' + id);
      const n = /^\d+$/.test(q.get('v') || '') ? q.get('v') : dd.headVersion;
      const [v, style] = await Promise.all([http(`/api/diagrams/${id}/versions/${n}`), http('/api/settings/style')]);
      data = { title: dd.title, system: dd.system, number: v.number, createdAt: v.createdAt, author: v.author, hash: v.hash, xml: v.xml, style };
    }
  } catch (e) { return fail(e.status === 401 ? 'برای مشاهده این پوستر باید وارد شوید.' : e.message); }

  if (data.style) StudioBpmn.setStyle(data.style);
  document.title = data.title;
  $('#title').textContent = data.title;
  if (data.system) { $('#sys').hidden = false; $('#sys').textContent = data.system; }
  $('#info').replaceChildren(
    h('span', {}, 'نسخه ', h('span', { class: 'ltr' }, 'v' + data.number)),
    h('span', {}, fa(data.createdAt)), h('span', {}, 'ثبت‌کننده: ' + data.author),
    h('span', {}, 'کد: ', h('span', { class: 'ltr' }, data.hash)));
  renderLegend($('#legend'), StudioBpmn.getStyle().colors);

  /* ---- render ONCE off-screen into a finished SVG: a static picture cannot pan, zoom or scroll out of view ---- */
  await StudioBpmn.ready();
  const off = h('div', { style: 'position:absolute;left:-10000px;top:0;width:1600px;height:900px' });
  document.body.append(off);
  const tmp = new BpmnJS({ container: off, ...StudioBpmn.options('viewer') });
  let svgText;
  try { await tmp.importXML(data.xml); StudioBpmn.redraw(tmp); svgText = (await tmp.saveSVG()).svg; }
  catch (e) { return fail('نمایش نمودار ممکن نشد: ' + e.message); }
  finally { try { tmp.destroy(); } catch {} off.remove(); }

  function mountStatic() {
    const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
    if (doc.querySelector('parsererror')) return fail('نمایش نمودار ممکن نشد');
    const svg = document.importNode(doc.documentElement, true);
    svg.querySelectorAll('script,foreignObject').forEach((n) => n.remove());
    svg.querySelectorAll('*').forEach((n) => [...n.attributes].forEach((a) => { if (/^on/i.test(a.name)) n.removeAttribute(a.name); }));
    const vb = (svg.getAttribute('viewBox') || '0 0 800 600').split(/\s+/).map(Number), pad = 24;
    svg.setAttribute('viewBox', `${vb[0] - pad} ${vb[1] - pad} ${vb[2] + 2 * pad} ${vb[3] + 2 * pad}`);
    svg.removeAttribute('width'); svg.removeAttribute('height');
    svg.setAttribute('class', 'art'); svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', data.title);
    canvas.replaceChildren(svg);
  }
  // ---- "where is the case now?": ?at=<stepId>[,<stepId>...]&case=<label> highlights the step(s) and names who is responsible ----
  const atIds = (q.get('at') || '').split(',').map((x) => x.trim()).filter((x) => /^[A-Za-z_][\w.\-]{0,63}$/.test(x)).slice(0, 10);
  const caseLabel = (q.get('case') || '').slice(0, 60);
  const info = atIds.length ? quickInfo(data.xml) : {};
  if (atIds.length) {
    const parts = atIds.map((id) => {
      const i = info[id]; if (!i) return `شناسه‌ی «${id}» در این نسخه وجود ندارد`;
      const who = i.lane || i.pool; return `«${i.name || id}»` + (who ? ` (مسئول: ${who})` : '');
    });
    $('#where').hidden = false;
    $('#where').replaceChildren(h('span', {}, '📍 ', caseLabel ? `پرونده ${caseLabel}: ` : '', atIds.length > 1 ? 'مرحله‌های فعلی ' : 'مرحله‌ی فعلی ', parts.join(' ، ')));
  }
  const markHere = (root) => atIds.forEach((id) => { const n = root.querySelector(`[data-element-id="${id}"]`); if (n) n.classList.add('studio-here'); });
  mountStatic(); if (atIds.length) markHere(canvas);

  /* ---- optional interactive mode: wheel never moves the diagram (it scrolls the page); use the buttons ---- */
  let live = null;
  async function toggleLive() {
    if (live) { try { live.destroy(); } catch {} live = null; mountStatic(); if (atIds.length) markHere(canvas); $('#b-live').textContent = 'حالت تعاملی'; return; }
    const box = h('div', { class: 'live' });
    canvas.replaceChildren(h('div', { style: 'height:68vh;width:100%;position:relative' }, box));
    live = new BpmnJS({ container: box, zoomScroll: { enabled: false }, ...StudioBpmn.options('viewer') });
    await live.importXML(data.xml);
    const cv = live.get('canvas'); cv.zoom('fit-viewport', 'center');
    atIds.forEach((id) => { try { cv.addMarker(id, 'studio-here'); } catch { /* unknown id */ } });
    const tb = (label, title, fn) => h('button', { class: 'btn small', title, onclick: fn }, label);
    canvas.firstChild.append(h('div', { class: 'zoomtools' }, tb('+', 'بزرگ‌نمایی', () => cv.zoom(cv.zoom() * 1.25)), tb('−', 'کوچک‌نمایی', () => cv.zoom(cv.zoom() / 1.25)), tb('جا دادن', 'نمایش کامل', () => cv.zoom('fit-viewport', 'center'))));
    $('#b-live').textContent = 'حالت ثابت';
  }

  $('#b-live').onclick = () => toggleLive().catch((e) => fail(e.message));
  $('#b-print').onclick = () => { if (live) toggleLive().then(() => print()); else print(); };
  $('#b-svg').onclick = async () => download(await withFonts(svgText), data.title + '.svg', 'image/svg+xml');
  $('#b-png').onclick = async () => download(await svgToPng(svgText), data.title + '.png');
  if (location.hash === '#print') setTimeout(() => print(), 600);
  $('#b-full').onclick = () => document.documentElement.requestFullscreen?.();
})();
