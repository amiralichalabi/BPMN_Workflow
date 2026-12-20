'use strict';
/* Shared bpmn-js extension: colours per element type, header + image decorations, no auto start-event in sub-processes. */
(function () {
  const NS = 'http://bpmn-studio.local/schema';
  const MODDLE = {
    name: 'Studio', uri: NS, prefix: 'studio', xml: { tagAlias: 'lowerCase' },
    types: [
      { name: 'Image', superClass: ['Element'], properties: [{ name: 'src', isAttr: true, type: 'String' }] },
      { name: 'Header', superClass: ['Element'], properties: [
        { name: 'title', isAttr: true, type: 'String' }, { name: 'author', isAttr: true, type: 'String' }, { name: 'version', isAttr: true, type: 'String' },
        { name: 'description', isAttr: true, type: 'String' }, { name: 'dir', isAttr: true, type: 'String' }] },
      { name: 'Milestone', superClass: ['Element'], properties: [] },
    ],
  };
  const FONT_CSS = {
    auto: '"StudioLatin","Vazirmatn",Tahoma,sans-serif', vazirmatn: '"Vazirmatn",Tahoma,sans-serif',
    times: '"Times New Roman",Times,serif', tahoma: 'Tahoma,sans-serif', arial: 'Arial,sans-serif',
    georgia: 'Georgia,serif', courier: '"Courier New",monospace',
  };
  const DEFAULT_STYLE = {
    font: 'auto', fontSize: 13,
    colors: {
      task: { fill: '#dbeafe', stroke: '#1d4ed8' }, subProcess: { fill: '#e0e7ff', stroke: '#4338ca' },
      startEvent: { fill: '#dcfce7', stroke: '#15803d' }, intermediateEvent: { fill: '#fef9c3', stroke: '#ca8a04' },
      endEvent: { fill: '#fee2e2', stroke: '#b91c1c' }, gateway: { fill: '#fde68a', stroke: '#a16207' },
      data: { fill: '#f1f5f9', stroke: '#475569' }, header: { fill: '#0f3d4c', stroke: '#0f3d4c' },
    },
  };
  const state = { style: JSON.parse(JSON.stringify(DEFAULT_STYLE)) };
  const SVG = 'http://www.w3.org/2000/svg';
  const DATA_IMG = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/;

  function colorKey(type) {
    if (type === 'bpmn:StartEvent') return 'startEvent';
    if (type === 'bpmn:EndEvent') return 'endEvent';
    if (type === 'bpmn:IntermediateCatchEvent' || type === 'bpmn:IntermediateThrowEvent' || type === 'bpmn:BoundaryEvent') return 'intermediateEvent';
    if (/Gateway$/.test(type)) return 'gateway';
    if (type === 'bpmn:SubProcess' || type === 'bpmn:Transaction' || type === 'bpmn:AdHocSubProcess') return 'subProcess';
    if (/Task$/.test(type) || type === 'bpmn:CallActivity') return 'task';
    if (type === 'bpmn:DataObjectReference' || type === 'bpmn:DataStoreReference') return 'data';
    return null;
  }
  function studioExt(bo) {
    const ev = bo && bo.extensionElements && bo.extensionElements.values;
    return ev ? ev.find((v) => v.$type === 'studio:Image' || v.$type === 'studio:Header' || v.$type === 'studio:Milestone') : null;
  }
  const mk = (tag, attrs) => { const e = document.createElementNS(SVG, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
  function lum(hex) { const n = parseInt(hex.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; }

  function drawImage(parent, el, ext) {
    const rect = mk('rect', { x: 0, y: 0, width: el.width, height: el.height, fill: 'rgba(255,255,255,0.01)', stroke: 'none' });
    parent.appendChild(rect);
    const src = ext.src || '';
    if (DATA_IMG.test(src)) parent.appendChild(mk('image', { href: src, x: 0, y: 0, width: el.width, height: el.height, preserveAspectRatio: 'xMidYMid meet' }));
    else { const t = mk('text', { x: el.width / 2, y: el.height / 2, 'text-anchor': 'middle', fill: '#999' }); t.textContent = '🖼'; parent.appendChild(t); }
    return rect;
  }
  const HEADER_LABELS = { rtl: ['نویسنده:', 'نسخه:', 'توضیحات:'], ltr: ['Author:', 'Version:', 'Description:'] };
  const clip = (str, max) => { str = String(str || ''); return str.length > max ? str.slice(0, Math.max(1, max - 1)) + '…' : str; };
  function headerData(ext, bo) {
    return { title: ext.title != null ? ext.title : (bo.text || ''), author: ext.author || '', version: ext.version || '', description: ext.description || '', dir: ext.dir === 'ltr' ? 'ltr' : 'rtl' };
  }
  // Diagram header: bordered box, big title on top, a rule, then a Author / Version / Description table.
  function drawHeader(parent, el, bo, ext) {
    const d = headerData(ext, bo), W = el.width, H = el.height, line = state.style.colors.header.stroke, ink = '#14202e';
    const font = FONT_CSS[state.style.font] || FONT_CSS.auto, rtl = d.dir === 'rtl';
    const titleH = Math.round(H * 0.36), pad = 12, tfs = Math.max(14, Math.min(30, Math.round(titleH * 0.55)));
    const rect = mk('rect', { x: 0, y: 0, width: W, height: H, fill: '#ffffff', stroke: line, 'stroke-width': 1.6 });
    parent.appendChild(rect);
    parent.appendChild(mk('path', { d: `M0 ${titleH}H${W}`, stroke: line, 'stroke-width': 1.6, fill: 'none' }));
    const txt = (x, y, anchor, content, weight, size) => {
      const t = mk('text', { x, y, 'text-anchor': anchor, 'dominant-baseline': 'central', 'font-weight': weight, 'font-size': size, 'font-family': font, fill: ink });
      t.textContent = content; parent.appendChild(t);
    };
    txt(rtl ? W - pad : pad, titleH / 2, rtl ? 'end' : 'start', clip(d.title, Math.floor((W - 2 * pad) / (tfs * 0.55))), 700, tfs);
    const rowH = (H - titleH) / 3, fs = Math.max(10, Math.min(14, Math.round(rowH * 0.45))), labels = HEADER_LABELS[d.dir];
    [d.author, d.version, d.description].forEach((val, i) => {
      const y = titleH + rowH * (i + 0.5);
      txt(rtl ? W * 0.72 : W * 0.28, y, rtl ? 'start' : 'end', labels[i], 700, fs);
      txt(rtl ? W * 0.68 : W * 0.32, y, rtl ? 'end' : 'start', clip(val, Math.floor((W * 0.62) / (fs * 0.55))), 400, fs);
    });
    return rect;
  }
  // Milestone: a dashed vertical band with a title strip on top; it is sent behind the other shapes and only its border is clickable.
  function drawMilestone(parent, el, bo) {
    const c = state.style.colors.header, W = el.width, H = el.height, hh = Math.min(30, H);
    const body = mk('rect', { x: 0, y: 0, width: W, height: H, fill: 'rgba(100,116,139,0.05)', stroke: '#64748b', 'stroke-width': 1.4, 'stroke-dasharray': '8 5' });
    parent.appendChild(body);
    parent.appendChild(mk('rect', { x: 0, y: 0, width: W, height: hh, fill: c.fill, stroke: c.stroke, 'stroke-width': 1.4 }));
    const t = mk('text', { x: W / 2, y: hh / 2, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-weight': 700, 'font-size': Math.round(state.style.fontSize * 1.05),
      'font-family': FONT_CSS[state.style.font] || FONT_CSS.auto, fill: lum(c.fill) > 0.6 ? '#14202e' : '#ffffff' });
    t.textContent = clip((bo.text || '').split('\n')[0], Math.max(4, Math.floor(W / 8)));
    parent.appendChild(t);
    return body;
  }
  function colorize(gfx, el, key) {
    const di = el.di || (el.businessObject && el.businessObject.di);
    try { if (di && (di.get('bioc:fill') || di.get('bioc:stroke') || di.fill || di.stroke)) return; } catch (e) { /* no bioc */ }
    const c = state.style.colors[key];
    if (!c || !gfx || !gfx.style) return;
    gfx.style.fill = c.fill; gfx.style.stroke = c.stroke;
  }

  /* ===== Events and gateways: the name sits BELOW the shape, centred exactly on the shape's centre =====
     bpmn-js draws it as a separate label whose box can sit off-centre (imported files, edited text, other fonts).
     Here the shape draws its own label from its own centre, so shape and text can never get out of step; the text is wrapped
     to a sensible width and the separate label bpmn-js created is not drawn. */
  const mctx = document.createElement('canvas').getContext('2d');
  const fontStack = () => FONT_CSS[state.style.font] || FONT_CSS.auto;
  const textWidth = (t, size, bold) => { mctx.font = `${bold ? 700 : 400} ${size}px ${fontStack()}`; return mctx.measureText(t).width; };
  function wrapText(text, size, maxW) {
    const out = [];
    String(text).split(/\n/).forEach((para) => {
      let line = '';
      para.split(/\s+/).filter(Boolean).forEach((word) => {
        const attempt = line ? line + ' ' + word : word;
        if (textWidth(attempt, size) <= maxW) { line = attempt; return; }
        if (line) { out.push(line); line = ''; }
        let chunk = '';
        for (const ch of word) { if (!chunk || textWidth(chunk + ch, size) <= maxW) chunk += ch; else { out.push(chunk); chunk = ch; } }
        line = chunk;
      });
      out.push(line);
    });
    return out.length ? out : [''];
  }
  const isInnerKind = (el) => {          // "circles and diamonds" (boundary events keep bpmn-js' own label: they are glued to a task)
    const t = el && el.businessObject && el.businessObject.$type;
    return !!t && (t === 'bpmn:StartEvent' || t === 'bpmn:EndEvent' || t === 'bpmn:IntermediateCatchEvent' || t === 'bpmn:IntermediateThrowEvent' || /Gateway$/.test(t));
  };
  const LABEL_GAP = 6, LABEL_MAX_LINES = 5;
  const labelWidthFor = (W) => Math.min(170, Math.max(100, W * 2.6));
  function belowLines(name, W) {
    const size = state.style.fontSize, maxW = labelWidthFor(W);
    let lines = wrapText(name, size, maxW);
    if (lines.length > LABEL_MAX_LINES) {
      lines = lines.slice(0, LABEL_MAX_LINES);
      let l = lines[LABEL_MAX_LINES - 1];
      while (l.length > 1 && textWidth(l + '…', size) > maxW) l = l.slice(0, -1);
      lines[LABEL_MAX_LINES - 1] = l + '…';
    }
    return { lines, size, lh: size * 1.35 };
  }
  function drawShapeWithLabel(parent, el, bo, bpmnRenderer, key) {
    const outline = bpmnRenderer.drawShape(parent, el);                 // the standard shape, untouched
    try { if (key) colorize(outline, el, key); } catch (e) { /* cosmetic */ }
    const name = (bo.name || '').trim();
    if (name) {
      const W = el.width, H = el.height, { lines, size, lh } = belowLines(name, W);
      lines.forEach((ln, i) => {
        const t = mk('text', { x: W / 2, y: H + LABEL_GAP + lh / 2 + i * lh, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': size, 'font-family': fontStack(), fill: '#14202e', class: 'studio-below-label' });
        t.textContent = ln; parent.appendChild(t);
      });
    }
    return outline;
  }
  // the separate external label bpmn-js creates for events/gateways is not drawn (the name lives inside the shape)
  function drawHiddenLabel(parent, el) {
    const r = mk('rect', { x: 0, y: 0, width: Math.max(1, el.width || 1), height: Math.max(1, el.height || 1), fill: 'none', stroke: 'none', 'pointer-events': 'none' });
    parent.appendChild(r); return r;
  }

  // Label text is centred explicitly: bpmn-js positions each line for left-to-right text, which pushes Persian text to the right.
  const NO_CENTER = ['bpmn:Participant', 'bpmn:Lane', 'bpmn:TextAnnotation', 'bpmn:Group'];
  function centerTexts(parent, el) {
    const bo = el.businessObject;
    if (!bo || NO_CENTER.includes(bo.$type) || !el.width) return;
    const cx = el.width / 2;
    parent.querySelectorAll('text.djs-label').forEach((t) => {
      t.setAttribute('text-anchor', 'middle');
      t.querySelectorAll('tspan').forEach((ts) => ts.setAttribute('x', cx));
    });
  }

  const isKind = (el, type) => { const e = el && el.businessObject && studioExt(el.businessObject); return !!e && e.$type === type; };

  function StudioRenderer(eventBus, bpmnRenderer, elementRegistry) {
    eventBus.on('render.shape', 1500, function (evt, ctx) {
      const el = ctx.element, bo = el.businessObject;
      if (!bo) return undefined;
      const ext = studioExt(bo);
      if (ext && ext.$type === 'studio:Image') return drawImage(ctx.gfx, el, ext);
      if (ext && ext.$type === 'studio:Header') return drawHeader(ctx.gfx, el, bo, ext);
      if (ext && ext.$type === 'studio:Milestone') return drawMilestone(ctx.gfx, el, bo);
      if (el.labelTarget && isInnerKind(el.labelTarget)) return drawHiddenLabel(ctx.gfx, el);
      const key = el.labelTarget ? null : colorKey(bo.$type);
      if (!el.labelTarget && isInnerKind(el)) {
        try { return drawShapeWithLabel(ctx.gfx, el, bo, bpmnRenderer, key); }
        catch (e) { ctx.gfx.replaceChildren(); /* fall back to the standard drawing below */ }
      }
      const gfx = bpmnRenderer.drawShape(ctx.gfx, el);
      try { if (key) colorize(gfx, el, key); centerTexts(ctx.gfx, el); } catch (e) { /* cosmetic only */ }
      return gfx;
    });

    eventBus.on('element.dblclick', 2000, function (evt) {
      const target = evt.element && (evt.element.labelTarget || evt.element);
      if (!target || !isInnerKind(target) || !window.StudioBpmn || !window.StudioBpmn.innerEditHandler) return undefined;
      window.StudioBpmn.innerEditHandler({ element: target });
      return false;
    });

    // double-click on the diagram header opens the app's header form instead of the text editor
    eventBus.on('element.dblclick', 2000, function (evt) {
      if (!isKind(evt.element, 'studio:Header') || !window.StudioBpmn || !window.StudioBpmn.headerHandler) return undefined;
      window.StudioBpmn.headerHandler({ element: evt.element, ext: studioExt(evt.element.businessObject) });
      return false;
    });

    // a milestone only reacts to clicks on its border, so shapes inside it stay selectable
    eventBus.on('shape.added', 500, function (evt) {
      try { if (evt.element && evt.element.labelTarget && isInnerKind(evt.element.labelTarget) && evt.gfx) evt.gfx.querySelectorAll('.djs-hit').forEach((n) => n.remove()); } catch (e) { /* ignore */ }
      try {
        if (!isKind(evt.element, 'studio:Milestone') || !evt.gfx) return;
        const hit = evt.gfx.querySelector('.djs-hit-all');
        if (hit) { hit.setAttribute('class', 'djs-hit djs-hit-stroke'); hit.setAttribute('stroke-width', '16'); hit.setAttribute('fill', 'none'); }
      } catch (e) { /* default hit area is still usable */ }
    });
    let raf = 0;
    const sendBack = () => {
      raf = 0;
      try {
        elementRegistry.forEach((el) => {
          if (!isKind(el, 'studio:Milestone')) return;
          const g = elementRegistry.getGraphics(el);
          if (g && g.parentNode && g.parentNode.firstChild !== g) g.parentNode.insertBefore(g, g.parentNode.firstChild);
        });
      } catch (e) { /* ordering is cosmetic */ }
    };
    eventBus.on(['import.done', 'commandStack.changed'], () => { if (!raf) raf = requestAnimationFrame(sendBack); });
  }
  StudioRenderer.$inject = ['eventBus', 'bpmnRenderer', 'elementRegistry'];

  // bpmn-js adds a start event inside every new expanded sub-process (the "circle in the middle"). Remove it.
  function SubProcessCleanup(eventBus, modeling) {
    eventBus.on('commandStack.shape.create.postExecuted', 100, function (e) {
      const shape = e.context && e.context.shape;
      const bo = shape && shape.businessObject;
      if (!bo || !['bpmn:SubProcess', 'bpmn:Transaction', 'bpmn:AdHocSubProcess'].includes(bo.$type) || bo.triggeredByEvent) return;
      const starters = (shape.children || []).filter((c) => c.businessObject && c.businessObject.$type === 'bpmn:StartEvent'
        && !(c.incoming && c.incoming.length) && !(c.outgoing && c.outgoing.length));
      if (starters.length) modeling.removeElements(starters);
    });
  }
  SubProcessCleanup.$inject = ['eventBus', 'modeling'];

  const RendererModule = { __init__: ['studioRenderer'], studioRenderer: ['type', StudioRenderer] };
  const CleanupModule = { __init__: ['subProcessCleanup'], subProcessCleanup: ['type', SubProcessCleanup] };

  /* "Sheet of paper" model: a white page of fixed base size that grows (in steps) when elements get close to its
     edge, never scrolls beyond itself, and draws the grid only inside the page. */
  function createPage(inst, opts) {
    const canvas = inst.get('canvas'), reg = inst.get('elementRegistry'), eventBus = inst.get('eventBus');
    const st = { w: opts.w || 1587, h: opts.h || 1123, grid: !!opts.grid, infinite: !!opts.infinite, bounds: null, busy: false, raf: 0 };
    const layer = canvas.getLayer('studio-page', -2);
    const MARGIN = 80, STEP = 100, PAD = 120;

    function content() {
      let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
      reg.forEach((el) => {
        if (el.labelTarget && isInnerKind(el.labelTarget)) return;
        let pts = el.waypoints ? el.waypoints : (el.width ? [{ x: el.x, y: el.y }, { x: el.x + el.width, y: el.y + el.height }] : []);
        if (!el.labelTarget && el.width && isInnerKind(el) && ((el.businessObject.name) || '').trim())     // the label drawn under the shape
          pts = [...pts, { x: el.x + el.width / 2 - 85, y: el.y + el.height + 70 }, { x: el.x + el.width / 2 + 85, y: el.y + el.height + 70 }];
        pts.forEach((p) => { x1 = Math.min(x1, p.x); y1 = Math.min(y1, p.y); x2 = Math.max(x2, p.x); y2 = Math.max(y2, p.y); });
      });
      return Number.isFinite(x1) ? { x1, y1, x2, y2 } : null;
    }
    function compute() {
      if (st.infinite) return { x1: -30000, y1: -30000, x2: 30000, y2: 30000 };
      let b = { x1: 0, y1: 0, x2: st.w, y2: st.h };
      const c = content();
      if (c) b = {
        x1: Math.min(0, Math.floor((c.x1 - MARGIN) / STEP) * STEP), y1: Math.min(0, Math.floor((c.y1 - MARGIN) / STEP) * STEP),
        x2: Math.max(st.w, Math.ceil((c.x2 + MARGIN) / STEP) * STEP), y2: Math.max(st.h, Math.ceil((c.y2 + MARGIN) / STEP) * STEP),
      };
      return b;
    }
    function pattern(id, size, color, w) {
      const p = mk('pattern', { id, width: size, height: size, patternUnits: 'userSpaceOnUse' });
      p.appendChild(mk('path', { d: `M${size} 0H0V${size}`, fill: 'none', stroke: color, 'stroke-width': w }));
      return p;
    }
    function draw() {
      const b = st.bounds, W = b.x2 - b.x1, H = b.y2 - b.y1;
      layer.replaceChildren();
      const defs = mk('defs', {});
      defs.appendChild(pattern('sg-minor', 10, '#e6ebf1', 0.6));
      defs.appendChild(pattern('sg-major', 100, '#cdd6e0', 1));
      layer.appendChild(defs);
      layer.appendChild(mk('rect', { x: b.x1, y: b.y1, width: W, height: H, fill: '#ffffff', stroke: st.infinite ? 'none' : '#b9c4d0', 'stroke-width': 1.5, class: 'studio-sheet', 'pointer-events': 'none' }));
      if (st.grid) {
        layer.appendChild(mk('rect', { x: b.x1, y: b.y1, width: W, height: H, fill: 'url(#sg-minor)', 'pointer-events': 'none' }));
        layer.appendChild(mk('rect', { x: b.x1, y: b.y1, width: W, height: H, fill: 'url(#sg-major)', 'pointer-events': 'none' }));
      }
    }
    function clamp() {
      const b = st.bounds;
      if (st.busy || !b || st.infinite) return;
      const vb = canvas.viewbox();
      if (!vb || !vb.width) return;
      const minX = b.x1 - PAD, maxX = b.x2 + PAD, minY = b.y1 - PAD, maxY = b.y2 + PAD;
      const nx = vb.width >= maxX - minX ? (minX + maxX) / 2 - vb.width / 2 : Math.min(Math.max(vb.x, minX), maxX - vb.width);
      const ny = vb.height >= maxY - minY ? (minY + maxY) / 2 - vb.height / 2 : Math.min(Math.max(vb.y, minY), maxY - vb.height);
      if (Math.abs(nx - vb.x) > 0.5 || Math.abs(ny - vb.y) > 0.5) {
        st.busy = true;
        try { canvas.viewbox({ x: nx, y: ny, width: vb.width, height: vb.height }); } finally { st.busy = false; }
      }
    }
    function refresh(force) {
      const nb = compute(), o = st.bounds;
      if (!force && o && nb.x1 === o.x1 && nb.y1 === o.y1 && nb.x2 === o.x2 && nb.y2 === o.y2) return;
      st.bounds = nb; draw(); clamp();
    }
    function fit() {
      if (!st.bounds) refresh(true);
      if (st.infinite) { const c = content(); if (c) { canvas.zoom('fit-viewport', 'auto'); return; } canvas.viewbox({ x: 0, y: 0, width: canvas.getSize().width, height: canvas.getSize().height }); return; }
      const b = st.bounds, size = canvas.getSize(), W = b.x2 - b.x1, H = b.y2 - b.y1, m = 40;
      const scale = Math.min(size.width / (W + 2 * m), size.height / (H + 2 * m));
      const vw = size.width / scale, vh = size.height / scale;
      st.busy = true;
      try { canvas.viewbox({ x: b.x1 + W / 2 - vw / 2, y: b.y1 + H / 2 - vh / 2, width: vw, height: vh }); } finally { st.busy = false; }
    }
    const later = () => { cancelAnimationFrame(st.raf); st.raf = requestAnimationFrame(() => refresh(false)); };
    eventBus.on('canvas.viewbox.changed', clamp);
    eventBus.on(['commandStack.changed', 'elements.changed', 'import.done'], later);
    refresh(true);
    return {
      refresh, fit, clamp, contentBox: content,
      bounds: () => st.bounds,
      isInfinite: () => st.infinite,
      setInfinite(on) { st.infinite = !!on; refresh(true); },
      setGrid(on) { st.grid = !!on; if (st.bounds) draw(); },
      setSize(w, h) { st.w = w; st.h = h; st.infinite = false; refresh(true); },
      destroy() { cancelAnimationFrame(st.raf); },
    };
  }

  // Load the fonts before bpmn-js measures any text (otherwise the first measurement uses a fallback font).
  function ready() {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    const loads = Promise.all(['400 13px Vazirmatn', '700 13px Vazirmatn', '400 13px StudioLatin'].map((f) => document.fonts.load(f, 'آب ab').catch(() => {})));
    return Promise.race([loads, new Promise((r) => setTimeout(r, 2500))]);
  }

  window.StudioBpmn = {
    NS, FONT_CSS, DEFAULT_STYLE, page: createPage, ready,
    getStyle: () => state.style,
    setStyle(s) { state.style = { font: s.font, fontSize: s.fontSize, colors: Object.assign({}, DEFAULT_STYLE.colors, s.colors) }; },
    options(kind) {
      const st = state.style;
      return {
        additionalModules: kind === 'modeler' ? [RendererModule, CleanupModule] : [RendererModule],
        moddleExtensions: { studio: MODDLE },
        textRenderer: { defaultStyle: { fontFamily: FONT_CSS[st.font] || FONT_CSS.auto, fontSize: st.fontSize } },
      };
    },
    redraw(inst) {
      try {
        const reg = inst.get('elementRegistry'), gf = inst.get('graphicsFactory');
        reg.forEach((el) => { const gfx = reg.getGraphics(el); if (gfx && !el.waypoints) gf.update('shape', el, gfx); });
      } catch (e) { /* ignore */ }
    },
  };
})();
