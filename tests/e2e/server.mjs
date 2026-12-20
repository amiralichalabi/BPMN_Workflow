// Mock API + static files, so the browser tests run without .NET or SQL Server.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../api/wwwroot');
const PORT = +(process.env.PORT || 4173);

import { SAMPLE_XML, LANE_XML } from './sample.mjs';
const style = { font: 'auto', fontSize: 13, colors: { task:{fill:'#dbeafe',stroke:'#1d4ed8'}, subProcess:{fill:'#e0e7ff',stroke:'#4338ca'}, startEvent:{fill:'#dcfce7',stroke:'#15803d'}, intermediateEvent:{fill:'#fef9c3',stroke:'#ca8a04'}, endEvent:{fill:'#fee2e2',stroke:'#b91c1c'}, gateway:{fill:'#fde68a',stroke:'#a16207'}, data:{fill:'#f1f5f9',stroke:'#475569'}, header:{fill:'#0f3d4c',stroke:'#0f3d4c'} } };
const mkRow = (n, title, system, extra = {}) => ({ id: `${n}${n}${n}${n}${n}${n}${n}${n}-${n}${n}${n}${n}-${n}${n}${n}${n}-${n}${n}${n}${n}-${n}${n}${n}${n}${n}${n}${n}${n}${n}${n}${n}${n}`, title, system, actor: 'عامل ' + n, role: 'نقش ' + n, description: 'توضیحات ' + title, headVersion: 3, createdBy: 'admin', createdAt: '2026-11-20T08:00:00Z', updatedBy: 'sara', updatedAt: '2026-11-25T10:30:00Z', archived: false, ...extra });
const users = [{ id: 1, username: 'admin', role: 'admin', disabled: false, createdAt: '2026-11-20T08:00:00Z' }, { id: 2, username: 'sara', role: 'designer', disabled: false, createdAt: '2026-11-21T08:00:00Z' }, { id: 3, username: 'ali', role: 'viewer', disabled: true, createdAt: '2026-11-22T08:00:00Z' }];
const apikeys = [];
let db, session;
export function reset() {
  db = [mkRow(1, 'ثبت درخواست مرخصی', 'سامانه منابع انسانی'), mkRow(2, 'پرداخت فاکتور', 'سامانه مالی'), mkRow(3, 'Purchase Order', 'سامانه خرید')];
  session = { user: null };
}
reset();
const versions = (n) => [3, 2, 1].map((v) => ({ number: v, message: v === 1 ? 'ایجاد نمودار' : `تغییر ${v}`, author: 'sara', createdAt: '2026-11-2' + v + 'T10:00:00Z', hash: 'a1b2c3d4', added: v > 1 ? 2 : 0, removed: 0, changed: v > 1 ? 1 : 0, moved: 0, sizeBytes: 1000, tags: [] }));
const json = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
const readBody = (req) => new Promise((r) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { try { r(JSON.parse(b || '{}')); } catch { r({}); } }); });

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'); let p = u.pathname; const m = req.method;
  if (p === '/sub') { res.writeHead(302, { location: '/sub/' }); return res.end(); }       // like UsePathBase + redirect
  if (p.startsWith('/sub/')) p = p.slice(4);
  if (p === '/health') return json(res, 200, { status: 'ok' });
  if (p === '/__reset') { reset(); return json(res, 200, {}); }
  if (p === '/__external') { session.user = { username: 'host-user', role: 'admin', external: true }; return json(res, 200, {}); }
  if (p.startsWith('/api/')) {
    const body = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(m) ? await readBody(req) : {};
    let g;
    if (p === '/api/auth/me') return session.user ? json(res, 200, session.user) : json(res, 401, { error: 'x' });
    if (p === '/api/auth/login') { session.user = { username: body.username || 'admin', role: body.username === 'viewer' ? 'viewer' : body.username === 'designer' ? 'designer' : 'admin' }; return json(res, 200, session.user); }
    if (p === '/api/auth/logout') { session.user = null; return json(res, 200, {}); }
    if (p === '/api/settings/style') return json(res, 200, style);
    if (p === '/api/users' && m === 'GET') return json(res, 200, users);
    if (p === '/api/users' && m === 'POST') { users.push({ id: users.length + 1, username: body.username, role: body.role, disabled: false, createdAt: new Date().toISOString() }); return json(res, 200, {}); }
    if ((g = p.match(/^\/api\/users\/(\d+)\/(disabled|role|password)$/)) && m === 'POST') { const u = users.find((x) => x.id === +g[1]); if (g[2] === 'disabled') u.disabled = !!body.disabled; if (g[2] === 'role') u.role = body.role; return json(res, 200, {}); }
    if (p === '/api/apikeys' && m === 'GET') return json(res, 200, [...apikeys].reverse().map((k) => ({ id: k.id, name: k.name, prefix: k.key.slice(0, 12), createdBy: 'admin', createdAt: '2026-12-01T08:00:00Z', lastUsedAt: null, revoked: k.revoked })));
    if (p === '/api/apikeys' && m === 'POST') { if (!body.name) return json(res, 400, { error: 'نام کلید الزامی است' }); const k = { id: apikeys.length + 1, name: body.name, key: 'bpmk_' + Math.random().toString(36).slice(2).padEnd(43, 'x'), revoked: false }; apikeys.push(k); return json(res, 200, { id: k.id, name: k.name, key: k.key }); }
    if ((g = p.match(/^\/api\/apikeys\/(\d+)\/revoke$/)) && m === 'POST') { apikeys.find((k) => k.id === +g[1]).revoked = true; return json(res, 200, {}); }
    if ((g = p.match(/^\/api\/diagrams\/([0-9a-f-]{36})\/versions\/(\d+)\/model$/))) return json(res, 200, { nodes: [{ id: 'S', type: 'startEvent', name: 'شروع', lane: null, pool: null }, { id: 'T1', type: 'userTask', name: 'بررسی درخواست', lane: 'مدیر مستقیم', pool: 'فرایند' }, { id: 'G', type: 'exclusiveGateway', name: 'تأیید شد؟', lane: null, pool: 'فرایند' }, { id: 'E', type: 'endEvent', name: 'پایان', lane: null, pool: null }], flows: [] });
    if (p === '/api/audit') return json(res, 200, [{ id: 3, timestamp: '2026-11-28T10:00:00Z', userName: 'admin', action: 'login', detail: null }, { id: 2, timestamp: '2026-11-27T09:00:00Z', userName: 'sara', action: 'version_saved', detail: '{"version":3}' }]);
    if (p === '/api/diagrams' && m === 'GET') {
      const wantArchived = u.searchParams.get('archived') === 'true';
      if (wantArchived && session.user?.role !== 'admin') return json(res, 403, { error: 'فقط مدیر' });
      return json(res, 200, db.filter((d) => d.archived === wantArchived));
    }
    if ((g = p.match(/^\/api\/diagrams\/([0-9a-f-]{36})$/)) && m === 'GET') { const d = db.find((x) => x.id === g[1]); return d && (!d.archived || session.user?.role === 'admin') ? json(res, 200, d) : json(res, 404, { error: 'نمودار یافت نشد' }); }
    if ((g = p.match(/^\/api\/diagrams\/([0-9a-f-]{36})\/(archive|restore)$/)) && m === 'POST') {
      if (session.user?.role !== 'admin') return json(res, 403, { error: 'forbidden' });
      const d = db.find((x) => x.id === g[1]); d.archived = g[2] === 'archive'; return json(res, 200, {});
    }
    if ((g = p.match(/^\/api\/diagrams\/([0-9a-f-]{36})$/)) && m === 'DELETE') {
      if (session.user?.role !== 'admin') return json(res, 403, { error: 'forbidden' });
      const d = db.find((x) => x.id === g[1]);
      if (!d.archived) return json(res, 409, { error: 'ابتدا گردش کار را بایگانی کنید' });
      if (body.confirmTitle !== d.title) return json(res, 400, { error: 'نام تایپ‌شده با نام گردش کار یکی نیست' });
      db = db.filter((x) => x !== d); return json(res, 200, {});
    }
    if ((g = p.match(/^\/api\/diagrams\/([0-9a-f-]{36})\/versions$/))) return json(res, 200, versions());
    if ((g = p.match(/^\/api\/diagrams\/([0-9a-f-]{36})\/versions\/(\d+)$/))) return json(res, 200, { number: +g[2], message: 'x', author: 'sara', createdAt: '2026-11-25T10:00:00Z', hash: 'a1b2c3d4', xml: g[1].startsWith('2222') ? LANE_XML : SAMPLE_XML });
    if (/\/preview$/.test(p)) return json(res, 200, { headVersion: 3, items: [{ id: 'T1', type: 'userTask', name: 'x', kind: 'changed', details: [] }] });
    if (/\/shares$/.test(p)) return json(res, 200, []);
    return json(res, 404, { error: 'not mocked: ' + p });
  }
  const f = path.join(ROOT, p === '/' ? 'index.html' : p);
  if (f.startsWith(ROOT) && fs.existsSync(f) && fs.statSync(f).isFile()) {
    const ext = path.extname(f); const t = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.woff2': 'font/woff2' }[ext] || 'application/octet-stream';
    res.writeHead(200, { 'content-type': t + (t.startsWith('text') ? '; charset=utf-8' : '') }); return res.end(fs.readFileSync(f));
  }
  res.writeHead(404); res.end();
}).listen(PORT, () => console.log('mock server on', PORT));
