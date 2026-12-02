import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { SAMPLE_XML, HEADER_XML } from './sample.mjs';

const HAS_BPMN = fs.existsSync(new URL('../../api/wwwroot/lib/17.11.1/bpmn-modeler.production.min.js', import.meta.url));
const ID1 = '11111111-1111-1111-1111-111111111111';
const shot = (page, name) => page.screenshot({ path: `shots/${name}.png`, fullPage: false });

async function login(page, user = 'admin') {
  await page.addInitScript(() => localStorage.setItem('studio.e2e', '1'));   // must be registered BEFORE the first page load
  await page.request.get('/__reset');
  await page.goto('/');
  await page.fill('input[autocomplete=username]', user); await page.fill('input[type=password]', 'x'); await page.click('button[type=submit]');
  await page.waitForSelector('table tbody tr.r');
}

/* ===================== no bpmn-js needed ===================== */
test('library: search, filter, sort, expand, history menu', async ({ page }) => {
  await login(page);
  await expect(page.locator('tr.r')).toHaveCount(3);
  await page.fill('input[type=search]', 'مالی'); await expect(page.locator('tr.r')).toHaveCount(1);
  await page.fill('input[type=search]', ''); await expect(page.locator('tr.r')).toHaveCount(3);
  await page.locator('tr.r').first().locator('button[aria-label="جزئیات"]').click(); await expect(page.locator('tr.detail')).toHaveCount(1);
  await page.locator('tr.r').first().locator('button[title="تاریخچه نسخه‌ها"]').click(); await expect(page.locator('.pop .tl li')).toHaveCount(3);
  await shot(page, 'library');
});

test('all UI text is centred (header cells, labels, buttons, table cells)', async ({ page }) => {
  await login(page);
  const bad = await page.evaluate(() => [...document.querySelectorAll('th, td, label, .btn, h1, h2, h3, p, .kv, .vbadge')]
    .filter((e) => e.offsetParent && getComputedStyle(e).textAlign !== 'center' && !e.closest('svg')).map((e) => e.tagName + ':' + (e.textContent || '').trim().slice(0, 20)));
  expect(bad, 'elements with non-centred text').toEqual([]);
});

test('admin: archive, view archive, restore, permanent delete with typed confirmation', async ({ page }) => {
  await login(page);
  const row = page.locator('tr.r', { hasText: 'پرداخت فاکتور' });
  await row.locator('button[title="عملیات مدیر"]').click();
  await page.click('.pop .menu button:has-text("بایگانی")');
  await page.click('dialog button:has-text("بایگانی")'); await expect(page.locator('tr.r')).toHaveCount(2);
  await page.click('button:has-text("بایگانی‌شده‌ها")'); await expect(page.locator('tr.r')).toHaveCount(1);
  await shot(page, 'archive-list');
  // restore
  await page.locator('tr.r').first().locator('button[title="عملیات مدیر"]').click(); await page.click('.pop .menu button:has-text("بازیابی")');
  await expect(page.locator('tr.r')).toHaveCount(0);
  // archive again then delete forever
  await page.click('button:has-text("نمایش گردش‌کارهای فعال")');
  await page.locator('tr.r', { hasText: 'پرداخت فاکتور' }).locator('button[title="عملیات مدیر"]').click();
  await page.click('.pop .menu button:has-text("بایگانی")'); await page.click('dialog button:has-text("بایگانی")');
  await page.click('button:has-text("بایگانی‌شده‌ها")');
  await page.locator('tr.r').first().locator('button[title="عملیات مدیر"]').click(); await page.click('.pop .menu button:has-text("حذف دائم")');
  await page.fill('dialog input[type=text]', 'wrong name'); await page.click('dialog button:has-text("حذف دائم")');
  await expect(page.locator('dialog')).toBeVisible();                       // wrong name: still open, nothing deleted
  await page.fill('dialog input[type=text]', 'پرداخت فاکتور'); await page.click('dialog button:has-text("حذف دائم")');
  await expect(page.locator('tr.r')).toHaveCount(0);
});

test('login page has the hero + artwork; user menu offers settings, password, logout', async ({ page }) => {
  await page.request.get('/__reset');
  await page.goto('/');
  await expect(page.locator('.loginhero')).toBeVisible(); await expect(page.locator('svg.loginart')).toBeVisible();
  await page.fill('input[autocomplete=username]', 'admin'); await page.fill('input[type=password]', 'x'); await page.click('button[type=submit]');
  await page.waitForSelector('.userchip');
  await page.click('.userchip'); await expect(page.locator('.pop .menu button')).toHaveCount(3);
  await page.click('.pop .menu button:has-text("خروج")'); await expect(page.locator('form.login')).toBeVisible();
});

test('library header shows live statistics and a coloured system tag per row', async ({ page }) => {
  await login(page);
  await expect(page.locator('.stats .stat b').first()).toHaveText('۳');                // three workflows (Persian digits)
  const colours = await page.locator('tr.r .sysbadge').evaluateAll((els) => els.map((e) => e.getAttribute('style')));
  expect(new Set(colours).size).toBe(3);                                               // each system has its own colour
  await shot(page, 'library-refresh');
});

test('admin page: change role, reset password, filter the audit log', async ({ page }) => {
  await login(page);
  await page.goto('/#/admin'); await page.waitForSelector('select.inline');
  await expect(page.locator('select[aria-label="نقش admin"]')).toBeDisabled();           // cannot change your own role
  await page.selectOption('select[aria-label="نقش sara"]', 'viewer'); await expect(page.locator('.toast')).toContainText('نقش تغییر کرد');
  await page.locator('tr', { hasText: 'sara' }).locator('button:has-text("بازنشانی رمز")').click();
  await page.fill('dialog input[type=password]', 'a-long-enough-password'); await page.click('dialog button:has-text("ذخیره")');
  await expect(page.locator('.toast').last()).toContainText('رمز بازنشانی شد');
  await page.fill('.card input[type=search]', 'ورود'); await expect(page.locator('.card tbody tr', { hasText: 'ورود' })).toHaveCount(1);
  await shot(page, 'admin');
});

test('non-admin never sees archive/delete controls', async ({ page }) => {
  await login(page, 'designer');
  await expect(page.locator('button[title="عملیات مدیر"]')).toHaveCount(0);
  await expect(page.locator('button:has-text("بایگانی‌شده‌ها")')).toHaveCount(0);
});

/* ===================== needs the real bpmn-js (runs in CI) ===================== */
test.describe('canvas (real bpmn-js)', () => {
  test.skip(!HAS_BPMN, 'bpmn-js is not installed in this environment');

  async function openEditor(page) { await login(page); await page.goto(`/#/d/${ID1}`); await page.waitForSelector('.djs-container svg g.layer-studio-page rect.studio-sheet', { timeout: 15000 }); }

  test('page model: A3 sheet, grows with content, pan is clamped (no infinite scroll)', async ({ page }) => {
    await openEditor(page);
    const sheet = await page.evaluate(() => { const r = document.querySelector('rect.studio-sheet'); return { w: +r.getAttribute('width'), h: +r.getAttribute('height') }; });
    expect(sheet).toEqual({ w: 1587, h: 1123 });
    // try to drag the view very far away with the wheel: the viewbox must stay near the sheet
    const box = await page.locator('.cvwrap').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    for (let i = 0; i < 15; i++) await page.mouse.wheel(0, 2000);
    for (let i = 0; i < 15; i++) await page.mouse.wheel(2000, 0);
    const vb = await page.evaluate(() => { const c = window.__S.ed.modeler.get('canvas').viewbox(); return { x: c.x, y: c.y, w: c.width, h: c.height }; });
    expect(vb.y).toBeLessThan(1123 + 200); expect(vb.x).toBeLessThan(1587 + 200);
    // add an element far right: the sheet must grow
    await page.evaluate(() => { const i = window.__S.ed.modeler, ef = i.get('elementFactory'), cv = i.get('canvas');
      i.get('modeling').createShape(ef.createShape({ type: 'bpmn:Task' }), { x: 2300, y: 300 }, cv.getRootElement()); });
    await page.waitForFunction(() => +document.querySelector('rect.studio-sheet').getAttribute('width') > 1587);
    await shot(page, 'editor-page-grown');
  });

  test('shape labels are centred (Persian, English, long text)', async ({ page }) => {
    await openEditor(page);
    await page.evaluate(async (xml) => { await window.__S.ed.modeler.importXML(xml); window.__S.ed.page.refresh(true); window.__S.ed.page.fit(); }, SAMPLE_XML);
    await page.waitForTimeout(400);
    const offsets = await page.evaluate(() => [...document.querySelectorAll('.djs-element.djs-shape')].map((g) => {
      const text = g.querySelector('text.djs-label'); const vis = g.querySelector('.djs-visual > :first-child');
      if (!text || !vis) return null;
      const t = text.getBoundingClientRect(), v = vis.getBoundingClientRect();
      return { name: text.textContent.slice(0, 20), dx: Math.abs((t.left + t.right) / 2 - (v.left + v.right) / 2), external: !!g.querySelector('.djs-visual > :first-child')?.closest('[data-element-id]')?.matches('.djs-label') };
    }).filter(Boolean));
    expect(offsets.length).toBeGreaterThan(2);
    for (const o of offsets.filter((x) => !x.external)) expect(o.dx, `label "${o.name}" off-centre`).toBeLessThan(3);
    await shot(page, 'editor-labels');
  });

  test('left toolbox: docked at the left, task flyout lists 8 types, creates an element', async ({ page }) => {
    await openEditor(page);
    const dock = await page.locator('.dock').boundingBox(); const canvasBox = await page.locator('.cvwrap').boundingBox();
    expect(dock.x).toBeLessThan(canvasBox.x); expect(dock.width).toBeLessThan(140);
    await page.locator('.cell[data-key=task] .arr').click();
    await expect(page.locator('.fly .fitem')).toHaveCount(8);
    await shot(page, 'editor-dock-flyout');
    const before = await page.evaluate(() => window.__S.ed.modeler.get('elementRegistry').getAll().length);
    await page.locator('.fly .fitem', { hasText: 'وظیفه کاربر' }).click();
    const c = await page.locator('.cvwrap').boundingBox();
    await page.mouse.move(c.x + 300, c.y + 300); await page.mouse.click(c.x + 300, c.y + 300);
    await page.waitForFunction((n) => window.__S.ed.modeler.get('elementRegistry').getAll().length > n, before);
    // collapse toggle
    await page.click('.dock .collapse'); expect((await page.locator('.dock').boundingBox()).width).toBeLessThan(60);
  });

  test('sub-process has no automatic inner start event (no circle)', async ({ page }) => {
    await openEditor(page);
    await page.locator('.cell[data-key=subProcess] .arr').click();
    await page.locator('.fly .fitem', { hasText: 'باز' }).first().click();     // the EXPANDED variant is the one that used to get a start event
    const c = await page.locator('.cvwrap').boundingBox();
    await page.mouse.move(c.x + 400, c.y + 300); await page.mouse.click(c.x + 400, c.y + 300);
    await page.waitForTimeout(500);
    const starts = await page.evaluate(() => window.__S.ed.modeler.get('elementRegistry').filter((e) => e.type === 'bpmn:StartEvent' && e.parent && e.parent.type === 'bpmn:SubProcess').length);
    expect(starts).toBe(0);
    await shot(page, 'editor-subprocess');
  });

  test('header looks like the reference (title box + Author/Version/Description) and milestone renders', async ({ page }) => {
    await openEditor(page);
    await page.evaluate(async (xml) => { await window.__S.ed.modeler.importXML(xml); window.__S.ed.page.refresh(true); window.__S.ed.page.fit(); }, HEADER_XML);
    await page.waitForTimeout(400);
    const texts = await page.evaluate(() => [...document.querySelectorAll('.djs-element text')].map((t) => t.textContent));
    expect(texts).toEqual(expect.arrayContaining(['Diagram 1', 'Author:', 'Version:', 'Description:', 'Amirali.Chalabi', '1.0']));
    expect(texts.some((x) => x.includes('مایل‌استون'))).toBe(true);
    await shot(page, 'editor-header-milestone');
  });

  test('Ctrl+Z / Ctrl+Y work, also with the Persian keyboard layout (event.key is a Persian letter)', async ({ page }) => {
    await openEditor(page);
    const count = () => page.evaluate(() => window.__S.ed.modeler.get('elementRegistry').getAll().length);
    const n0 = await count();
    await page.evaluate(() => { const i = window.__S.ed.modeler; i.get('modeling').createShape(i.get('elementFactory').createShape({ type: 'bpmn:Task' }), { x: 300, y: 300 }, i.get('canvas').getRootElement()); });
    const n1 = await count(); expect(n1).toBeGreaterThan(n0);
    await page.evaluate(() => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ظ', code: 'KeyZ', ctrlKey: true, bubbles: true })));   // Persian layout
    expect(await count()).toBe(n0);
    await page.evaluate(() => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ن', code: 'KeyY', ctrlKey: true, bubbles: true })));
    expect(await count()).toBe(n1);
    await page.keyboard.press('Control+z'); expect(await count()).toBe(n0);       // English layout
  });

  test('infinite page + "back to diagram" button + pixel coordinates', async ({ page }) => {
    await openEditor(page);
    await page.locator('.dock .gear').click(); await page.locator('.fly .fitem', { hasText: 'بی‌نهایت' }).click();
    expect(+(await page.locator('rect.studio-sheet').getAttribute('width'))).toBeGreaterThan(10000);
    await page.evaluate(() => window.__S.ed.modeler.get('canvas').viewbox({ x: 9000, y: 9000, width: 1200, height: 700 }));   // pan far away
    await expect(page.locator('.backbtn')).toBeVisible();
    await page.locator('.backbtn').click(); await expect(page.locator('.backbtn')).toBeHidden();
    const c = await page.locator('.cvwrap').boundingBox(); await page.mouse.move(c.x + 400, c.y + 300);
    await expect(page.locator('.statusbar .coord')).toHaveText(/^-?\d+ × -?\d+ px$/);
    await shot(page, 'editor-statusbar');
  });

  test('poster: static SVG stays put and visible when the page is scrolled / wheel is used', async ({ page }) => {
    await login(page);
    await page.goto(`/poster.html?d=${ID1}`);
    await page.waitForSelector('#canvas svg.art');
    const before = await page.locator('#canvas svg.art').boundingBox();
    expect(before.width).toBeGreaterThan(300);
    await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
    await page.mouse.wheel(0, 600); await page.waitForTimeout(300); await page.mouse.wheel(0, -600); await page.waitForTimeout(300);
    const after = await page.locator('#canvas svg.art').boundingBox();
    expect(Math.abs(after.x - before.x)).toBeLessThan(2); expect(Math.abs(after.width - before.width)).toBeLessThan(2);
    expect(await page.locator('#canvas svg.art .djs-element').count()).toBeGreaterThan(4);   // shapes are all in the picture
    await shot(page, 'poster');
  });
});

/* ===================== editor wiring with a stub (only when the real bpmn-js is absent) ===================== */
test.describe('editor wiring (stubbed bpmn-js)', () => {
  test.skip(HAS_BPMN, 'the real bpmn-js is present: covered by the canvas tests above');

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('studio.e2e', '1');
      const svg = 'http://www.w3.org/2000/svg';
      window.__calls = [];
      class Stub {
        constructor(opts) {
          const rec = (n) => (...a) => { window.__calls.push(n); return undefined; };
          this.s = {
            canvas: { getLayer: () => document.createElementNS(svg, 'g'), viewbox: () => ({ x: 0, y: 0, width: 800, height: 600, scale: 1 }), getSize: () => ({ width: 800, height: 600 }), zoom: () => 1, resized: rec('resized'), getRootElement: () => ({}), addMarker() {} },
            elementRegistry: { forEach() {}, filter: () => [], getAll: () => [], getGraphics() {} }, graphicsFactory: { update() {} }, eventBus: { on() {} },
            selection: { get: () => [] }, modeling: { updateModdleProperties: rec('updateModdle'), updateProperties: rec('updateProps'), addLane: rec('addLane'), createShape: rec('createShape'), moveElements: rec('move'), setColor: rec('setColor'), removeElements() {} },
            commandStack: { undo: rec('undo'), redo: rec('redo') },
            elementFactory: { createShape: (a) => ({ businessObject: {}, ...a }), createParticipantShape: () => ({ businessObject: {}, type: 'bpmn:Participant' }) },
            bpmnFactory: { create: () => ({}) }, create: { start: (ev, shape) => window.__calls.push('create:' + shape.type + ':' + (shape.isExpanded ?? '') + ':' + (shape.eventDefinitionType || '')) },
            handTool: { activateHand: rec('hand') }, lassoTool: { activateSelection: rec('lasso') }, spaceTool: { activateSelection: rec('space') }, globalConnect: { start: rec('connect') },
            gridSnapping: { toggleActive: rec('snap') },
          };
        }
        get(n, strict) { return this.s[n] ?? (strict === false ? null : (() => { throw new Error('no service ' + n); })()); }
        on() {} destroy() {}
        async importXML() { return {}; }
        async saveXML() { return { xml: '<x/>' }; }
        async saveSVG() { return { svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"/>' }; }
      }
      window.BpmnJS = Stub;
    });
  });

  test('toolbox: dock, flyouts, gear menu, creation calls, save dialog; read-only version has no toolbox', async ({ page }) => {
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await login(page);
    await page.goto(`/#/d/${ID1}`);
    await page.waitForSelector('.dock');
    expect(await page.locator('.dock .cell').count()).toBeGreaterThan(14);
    await page.locator('.cell[data-key=task] .arr').click();
    await expect(page.locator('.fly .fitem')).toHaveCount(8);
    await shot(page, 'editor-dock-stub');
    await page.locator('.fly .fitem', { hasText: 'وظیفه کاربر' }).click();
    await page.locator('.cell[data-key=subProcess] .arr').click(); await page.locator('.fly .fitem', { hasText: 'باز' }).first().click();
    await page.locator('.cell[data-key=startEvent] .arr').click(); await page.locator('.fly .fitem', { hasText: 'تایمر' }).click();
    await page.locator('.cell[data-key=participant] .main').click();
    await page.locator('.cell[data-key=participant] .arr').click(); await page.locator('.fly .fitem', { hasText: 'Lane' }).click();
    await expect(page.locator('.toast')).toContainText('استخر');                       // nothing selected -> helpful message, no crash
    const calls = await page.evaluate(() => window.__calls);
    expect(calls).toContain('create:bpmn:UserTask::');
    expect(calls).toContain('create:bpmn:SubProcess:true:');
    expect(calls).toContain('create:bpmn:StartEvent::bpmn:TimerEventDefinition');
    expect(calls).toContain('create:bpmn:Participant::');
    await page.locator('.dock .gear').click(); await expect(page.locator('.fly .fitem')).toHaveCount(7);
    await page.locator('.fly .fitem', { hasText: 'A4' }).click();
    expect(await page.evaluate(() => localStorage.getItem('studio.page'))).toBe('a4');
    await page.click('.dock .collapse'); expect((await page.locator('.dock').boundingBox()).width).toBeLessThan(60);
    await page.click('.ebar button:has-text("ثبت نسخه جدید")'); await expect(page.locator('dialog')).toBeVisible();   // preview + message dialog
    await page.keyboard.press('Escape');
    await page.goto(`/#/d/${ID1}/v/1`); await page.waitForSelector('.banner:not([hidden])');
    await expect(page.locator('.dock')).toHaveCount(0);
    expect(errors, 'JavaScript errors').toEqual([]);
  });

  test('new event variants, milestone, header form, pixel status bar, shortcuts by physical key, infinite page, export labels', async ({ page }) => {
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await login(page);
    await page.goto(`/#/d/${ID1}`); await page.waitForSelector('.dock');
    await page.locator('.cell[data-key=startEvent] .arr').click(); await expect(page.locator('.fly .fitem')).toHaveCount(7);
    await expect(page.locator('.fly')).toContainText('چندگانه موازی'); await page.locator('.fly .fitem', { hasText: 'چندگانه موازی' }).click();
    await page.locator('.cell[data-key=endEvent] .arr').click(); await expect(page.locator('.fly .fitem')).toHaveCount(9);
    await page.locator('.fly .fitem', { hasText: 'لغو' }).click();
    await page.locator('.cell[data-key=endEvent] .arr').click(); await page.locator('.fly .fitem', { hasText: 'جبران' }).click();
    await page.locator('.cell[data-key=endEvent] .arr').click(); await page.locator('.fly .fitem', { hasText: 'چندگانه' }).click();
    await page.locator('.cell[data-key=participant] .arr').click(); await page.locator('.fly .fitem', { hasText: 'مایل‌استون' }).click();
    await page.locator('button[title="سرتیتر"]').click();
    const calls = await page.evaluate(() => window.__calls);
    expect(calls).toContain('create:bpmn:StartEvent::bpmn:MessageEventDefinition');
    expect(calls).toContain('create:bpmn:EndEvent::bpmn:CancelEventDefinition');
    expect(calls).toContain('create:bpmn:EndEvent::bpmn:CompensateEventDefinition');
    expect(calls.filter((c) => c === 'create:bpmn:TextAnnotation::').length).toBe(2);   // milestone + header
    // header form opens on double-click and saves
    await page.evaluate(() => window.StudioBpmn.headerHandler({ element: { businessObject: { text: 'x' } }, ext: { title: 'x', author: 'a' } }));
    await expect(page.locator('dialog')).toBeVisible(); await page.fill('dialog input >> nth=0', 'عنوان جدید');
    await page.click('dialog button:has-text("ذخیره")');
    expect(await page.evaluate(() => window.__calls)).toEqual(expect.arrayContaining(['updateModdle', 'updateProps']));
    // pixel coordinates (like Paint)
    const c = await page.locator('.cvwrap').boundingBox(); await page.mouse.move(c.x + 300, c.y + 200);
    await expect(page.locator('.statusbar .coord')).toHaveText(/^\d+ × \d+ px$/);
    // shortcuts use the physical key: Persian letters must still undo / redo
    await page.evaluate(() => { window.__calls.length = 0; document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ظ', code: 'KeyZ', ctrlKey: true, bubbles: true })); document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ن', code: 'KeyY', ctrlKey: true, bubbles: true })); });
    expect(await page.evaluate(() => window.__calls)).toEqual(expect.arrayContaining(['undo', 'redo']));
    // infinite page option is remembered
    await page.locator('.dock .gear').click(); await page.locator('.fly .fitem', { hasText: 'بی‌نهایت' }).click();
    expect(await page.evaluate(() => localStorage.getItem('studio.page'))).toBe('inf');
    // export menu does not mention any vendor
    const opts = await page.locator('.ebar select option').allTextContents(); expect(opts.join(' ')).not.toMatch(/bizagi/i);
    expect(errors, 'JavaScript errors').toEqual([]);
  });

  test('poster: static picture mounts, legend has 15 cards, interactive toggle works both ways', async ({ page }) => {
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await login(page);
    await page.goto(`/poster.html?d=${ID1}`);
    await page.waitForSelector('#canvas svg.art');
    await expect(page.locator('.lcard')).toHaveCount(15);
    expect(await page.locator('#canvas svg.art').getAttribute('viewBox')).toBeTruthy();
    await page.click('#b-live'); await expect(page.locator('#canvas .live')).toHaveCount(1); await expect(page.locator('.zoomtools button')).toHaveCount(3);
    await page.click('#b-live'); await expect(page.locator('#canvas svg.art')).toHaveCount(1);
    expect(errors, 'JavaScript errors').toEqual([]);
  });
});
