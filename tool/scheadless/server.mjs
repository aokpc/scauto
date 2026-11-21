// scheadless server: ヘッドレス版シャニマス (enza-session) を子プロセスとして
// 起動・管理し、localhost の HTTP API で操作するためのサーバー。
//
//   node server.mjs            # 127.0.0.1:8080 で待ち受け (SCHEADLESS_PORT で変更可)
//
// enza-session / set-cookies は ../chrome/ の既存ツールを使う。プロファイルや
// バイナリの解決は ../chrome/paths.mjs が env (BROWSER_TEST_DIR / CHROME_BIN)
// で行うので、このサーバーを起動するシェルで export しておくこと。
// セッションと set-cookies は同じプロファイルを掴むため同時には動かせない
// (cookies の実行はセッション停止中のみ)。
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CHROME_DIR = path.join(HERE, '..', 'chrome');
const SESSION_SCRIPT = path.join(CHROME_DIR, 'enza-session.mjs');
const COOKIES_SCRIPT = path.join(CHROME_DIR, 'set-cookies.mjs');
const PORT = Number(process.env.SCHEADLESS_PORT || 8080);
const HOST = '127.0.0.1';
const STATIC_DIR = path.join(HERE, 'static');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function serveFile(res, filePath) {
  fs.readFile(filePath, (err, data) => {
    if (err) return send(res, 404, { ok: false, error: 'not found: ' + path.basename(filePath) });
    res.writeHead(200, {
      'content-type': MIME[path.extname(filePath)] || 'application/octet-stream',
      'cache-control': 'no-store',
    });
    res.end(data);
  });
}
const BOOT_TIMEOUT_MS = 180_000;
const CMD_TIMEOUT_MS = 120_000;

// ---------------------------------------------------------------- session
class Session {
  constructor() {
    this.state = 'stopped'; // stopped | starting | ready
    this.child = null;
    this.url = null;
    this.startedAt = null;
    this.nextId = 1;
    this.pending = new Map(); // id -> { resolve, timer }
    this.bootWaiters = [];
    this.log = []; // ドライバの非応答行 (net ログ等) の末尾
  }

  status() {
    return {
      state: this.state,
      url: this.url,
      startedAt: this.startedAt,
      pid: this.child ? this.child.pid : null,
      pending: this.pending.size,
    };
  }

  async start() {
    if (this.state === 'ready') return this.status();
    if (this.state === 'starting') return this.waitBoot();
    this.state = 'starting';
    this.startedAt = new Date().toISOString();
    const child = spawn(process.execPath, [SESSION_SCRIPT], {
      cwd: CHROME_DIR,
      env: process.env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.child = child;
    let buf = '';
    child.stdout.on('data', (d) => {
      buf += d.toString('utf8');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (line) this.onLine(line);
      }
    });
    child.stderr.on('data', (d) => this.pushLog({ stderr: String(d).slice(0, 300) }));
    child.on('exit', (code) => {
      this.pushLog({ exited: code });
      this.state = 'stopped';
      this.child = null;
      this.url = null;
      for (const { resolve, timer } of this.pending.values()) {
        clearTimeout(timer);
        resolve({ error: 'session exited' });
      }
      this.pending.clear();
      this.flushBoot({ error: 'session exited before ready' });
    });
    return this.waitBoot();
  }

  waitBoot() {
    return new Promise((resolve) => {
      if (this.state === 'ready') return resolve(this.status());
      const timer = setTimeout(() => resolve({ ...this.status(), error: 'boot timeout' }), BOOT_TIMEOUT_MS);
      this.bootWaiters.push((result) => { clearTimeout(timer); resolve(result); });
    });
  }

  flushBoot(result) {
    const waiters = this.bootWaiters.splice(0);
    for (const w of waiters) w(result);
  }

  onLine(line) {
    let msg;
    try { msg = JSON.parse(line); } catch { this.pushLog({ raw: line.slice(0, 300) }); return; }
    if (msg.ready) {
      this.state = 'ready';
      this.url = msg.url || null;
      this.flushBoot(this.status());
      return;
    }
    if (msg.id != null && this.pending.has(msg.id)) {
      const { resolve, timer } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      clearTimeout(timer);
      resolve(msg);
      return;
    }
    // HLUI ブリッジ: ページ側 __scHLUI が __scHluiSend 経由で送ったデータ
    if (msg.event === 'hlui' && msg.payload) {
      if (this.onHlui) { try { this.onHlui(msg.payload); } catch { /* ignore */ } }
      return;
    }
    this.pushLog(msg);
  }

  pushLog(entry) {
    this.log.push({ at: new Date().toISOString(), ...entry });
    if (this.log.length > 200) this.log.splice(0, this.log.length - 200);
  }

  async cmd(command) {
    if (this.state !== 'ready' || !this.child) throw new Error('session is not ready: ' + this.state);
    const id = this.nextId++;
    const msg = { ...command, id };
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve({ id, error: 'cmd timeout' });
      }, CMD_TIMEOUT_MS);
      this.pending.set(id, { resolve, timer });
      this.child.stdin.write(JSON.stringify(msg) + '\n');
    });
  }

  async stop() {
    const child = this.child;
    if (!child) { this.state = 'stopped'; return this.status(); }
    try { child.stdin.write(JSON.stringify({ cmd: 'quit' }) + '\n'); } catch { /* ignore */ }
    await Promise.race([
      new Promise((r) => child.once('exit', r)),
      new Promise((r) => setTimeout(r, 15_000)),
    ]);
    if (this.child) { try { this.child.kill('SIGKILL'); } catch { /* ignore */ } }
    this.state = 'stopped';
    this.child = null;
    this.url = null;
    return this.status();
  }
}

const session = new Session();

// ---------------------------------------------------------------- hlui
// __scHLUI (ゲームページ側の IIFE, sc-hlui.js) と WebUI の中継。
// ゲーム側とのデータ受け渡しは WebSocket (ws://127.0.0.1:8080/api/hlui)
// が主経路 (下の websocket 節)。enza-session 経由はフォールバック:
//   ゲーム → server: ページが __scHluiSend(payload) を呼ぶと
//     enza-session が stdout に {event:'hlui', payload} を流し、
//     Session.onHlui → handleHluiFromGame がストアへ取り込む。
//   server → ゲーム: WebUI 由来の変更 (値・閉じる) は WS 配送を試し、
//     WS クライアントが居なければ {cmd:'hluiDeliver'} で enza-session
//     に送り、ページ側の __scHLUI._deliver(payload) を evaluate する。
// /api/hlui/* の HTTP は WebUI ↔ server 間でのみ使う。
// 状態はメモリ上のみ (サーバー再起動で消える)。
const hluiTabs = new Map(); // name -> { name, content, values, closed, updatedAt }

// server → ゲームへの配送。主経路は WebSocket (/api/hlui) で、
// WS クライアントが居なければ enza-session 経由をフォールバックとして
// 使う (セッション未起動時 / WS 未接続時は黙って捨てる)。
function hluiDeliverToGame(payload) {
  if (hluiWsBroadcast(payload)) return;
  if (session.state !== 'ready') return;
  session.cmd({ cmd: 'hluiDeliver', payload }).catch(() => {});
}

// ゲーム側 __scHLUI からのイベントを取り込む。
// reply は 'get' への状態応答の配送先 (省略時は hluiDeliverToGame)。
function handleHluiFromGame(p, reply) {
  if (!p || typeof p.name !== 'string' || !p.name) return;
  const deliver = typeof reply === 'function' ? reply : hluiDeliverToGame;
  const name = p.name;
  if (p.kind === 'put') {
    const cur = hluiTabs.get(name);
    hluiTabs.set(name, {
      name,
      content: Array.isArray(p.content) ? p.content : [],
      values: { ...((cur && cur.values) || {}), ...(p.values || {}) },
      closed: false,
      updatedAt: new Date().toISOString(),
    });
  } else if (p.kind === 'value') {
    if (typeof p.id !== 'string' || !p.id) return;
    const t = hluiGetOrCreate(name);
    t.values = { ...t.values, [p.id]: p.value };
    hluiTouch(t);
  } else if (p.kind === 'close') {
    hluiTabs.delete(name);
  } else if (p.kind === 'get') {
    const cur = hluiTabs.get(name);
    deliver(cur
      ? { kind: 'state', name, exists: true, content: cur.content, values: cur.values, closed: !!cur.closed }
      : { kind: 'state', name, exists: false });
  }
}
session.onHlui = handleHluiFromGame;

function hluiTabView(t) {
  return { name: t.name, content: t.content, values: t.values, closed: t.closed, updatedAt: t.updatedAt };
}
function hluiGetOrCreate(name) {
  let t = hluiTabs.get(name);
  if (!t) {
    t = { name, content: [], values: {}, closed: false, updatedAt: new Date().toISOString() };
    hluiTabs.set(name, t);
  }
  return t;
}
function hluiTouch(t) { t.updatedAt = new Date().toISOString(); }

// ---------------------------------------------------------------- websocket
// ws://127.0.0.1:8080/api/hlui — sc-hlui.js との主経路 (Node 標準のみで
// RFC 6455 の最小実装)。enza-session ブリッジはフォールバック。
// 受け付けるメッセージ (JSON テキストフレーム):
//   HLUI:      {kind:'put'|'value'|'close'|'get', name, ...}  従来と同じ
//   スクショ:  {kind:'shot', id?, settleMs?}
//              → {kind:'shotResult', id, mime, data(base64), dataUrl}
//              ファイルには書かない (ドライバの shotData コマンド使用)
//   直接コマンド: {kind:'cmd', id?, command:{cmd:'status', ...}}
//              → {kind:'cmdResult', id, result}
//   直接 JS:   {kind:'eval', id?, js:'...', timeout?}
//              → {kind:'evalResult', id, result, error?}
//   {kind:'ping'} → {kind:'pong'}
// server → クライアントの HLUI 配送 (state / value / close) も同経路。
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const hluiWsClients = new Set(); // { send(obj): boolean }

function wsAccept(key) {
  return crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
}
function wsEncode(payload, opcode = 1) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
  const len = data.length;
  let head;
  if (len < 126) { head = Buffer.alloc(2); head[1] = len; }
  else if (len < 65536) { head = Buffer.alloc(4); head[1] = 126; head.writeUInt16BE(len, 2); }
  else { head = Buffer.alloc(10); head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
  head[0] = 0x80 | opcode;
  return Buffer.concat([head, data]);
}
// 接続中の全 WS クライアントへ送る。1 件でも届けば true。
function hluiWsBroadcast(obj) {
  let sent = false;
  for (const c of [...hluiWsClients]) {
    try { if (c.send(obj)) sent = true; } catch { /* 切断済みは掃除側で除去 */ }
  }
  return sent;
}

async function handleWsApiMessage(client, msg) {
  const reply = (obj) => client.send(obj);
  if (!msg || typeof msg !== 'object') return;
  // HLUI タブ系はそのままストア処理へ ('get' の応答は送信元へ返す)
  if (msg.kind === 'put' || msg.kind === 'value' || msg.kind === 'close' || msg.kind === 'get') {
    handleHluiFromGame(msg, reply);
    return;
  }
  if (msg.kind === 'ping') { reply({ kind: 'pong', id: msg.id ?? null }); return; }
  if (msg.kind === 'shot') {
    const id = msg.id ?? null;
    try {
      const r = await session.cmd({ cmd: 'shotData', settleMs: msg.settleMs });
      if (r && r.shotData) {
        reply({ kind: 'shotResult', id, mime: r.mime || 'image/png', data: r.shotData, dataUrl: 'data:' + (r.mime || 'image/png') + ';base64,' + r.shotData });
      } else {
        reply({ kind: 'shotResult', id, error: (r && r.error) || 'shotData unsupported' });
      }
    } catch (e) { reply({ kind: 'shotResult', id, error: String(e && e.message || e) }); }
    return;
  }
  if (msg.kind === 'cmd') {
    const id = msg.id ?? null;
    const command = (msg.command && typeof msg.command === 'object') ? msg.command : null;
    if (!command || !command.cmd) { reply({ kind: 'cmdResult', id, error: 'command.cmd is required' }); return; }
    try {
      const result = await session.cmd(command);
      reply({ kind: 'cmdResult', id, result });
    } catch (e) { reply({ kind: 'cmdResult', id, error: String(e && e.message || e) }); }
    return;
  }
  if (msg.kind === 'eval' || msg.kind === 'js') {
    const id = msg.id ?? null;
    if (typeof msg.js !== 'string' || !msg.js) { reply({ kind: 'evalResult', id, error: 'js is required' }); return; }
    try {
      const r = await session.cmd({ cmd: 'eval', js: msg.js, timeout: msg.timeout });
      reply({ kind: 'evalResult', id, result: r && 'result' in r ? r.result : null, ...(r && r.error ? { error: r.error } : {}) });
    } catch (e) { reply({ kind: 'evalResult', id, error: String(e && e.message || e) }); }
    return;
  }
  reply({ kind: 'error', id: msg.id ?? null, error: 'unknown kind: ' + String(msg.kind) });
}

function handleWsUpgrade(req, socket, head) {
  const url = new URL(req.url, `http://${HOST}:${PORT}`);
  if (url.pathname !== '/api/hlui') { socket.destroy(); return; }
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return; }
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n'
    + 'Upgrade: websocket\r\n'
    + 'Connection: Upgrade\r\n'
    + `Sec-WebSocket-Accept: ${wsAccept(key)}\r\n\r\n`);
  if (head && head.length) socket.unshift(head);

  const client = {
    send(obj) {
      if (socket.destroyed) return false;
      const frame = typeof obj === 'string' ? wsEncode(obj) : wsEncode(JSON.stringify(obj));
      socket.write(frame);
      return true;
    },
  };
  hluiWsClients.add(client);

  let buf = Buffer.alloc(0);
  let fragOpcode = 0;
  let fragParts = [];
  const cleanup = () => hluiWsClients.delete(client);
  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (buf.length < 2) return;
      const fin = (buf[0] & 0x80) !== 0;
      const opcode = buf[0] & 0x0f;
      const masked = (buf[1] & 0x80) !== 0;
      let len = buf[1] & 0x7f;
      let off = 2;
      if (len === 126) { if (buf.length < off + 2) return; len = buf.readUInt16BE(off); off += 2; }
      else if (len === 127) { if (buf.length < off + 8) return; len = Number(buf.readBigUInt64BE(off)); off += 8; }
      let maskKey = null;
      if (masked) { if (buf.length < off + 4) return; maskKey = buf.subarray(off, off + 4); off += 4; }
      if (buf.length < off + len) return;
      const payload = Buffer.from(buf.subarray(off, off + len));
      buf = buf.subarray(off + len);
      if (maskKey) for (let i = 0; i < payload.length; i++) payload[i] ^= maskKey[i % 4];
      if (opcode === 8) { // close
        try { socket.write(wsEncode(Buffer.alloc(0), 8)); } catch { /* noop */ }
        socket.end();
        cleanup();
        return;
      }
      if (opcode === 9) { try { socket.write(wsEncode(payload, 10)); } catch { /* noop */ } continue; }
      if (opcode === 10) continue; // pong
      if (opcode === 0) { fragParts.push(payload); if (!fin) continue; }
      else if (opcode === 1 || opcode === 2) {
        if (fin) { fragParts = [payload]; fragOpcode = opcode; }
        else { fragParts = [payload]; fragOpcode = opcode; continue; }
      } else continue;
      const full = Buffer.concat(fragParts);
      const op = fragOpcode;
      fragParts = []; fragOpcode = 0;
      if (op !== 1) continue; // テキスト以外は扱わない
      let msg;
      try { msg = JSON.parse(full.toString('utf8')); } catch { client.send({ kind: 'error', error: 'bad json' }); continue; }
      handleWsApiMessage(client, msg).catch(() => {});
    }
  });
  socket.on('close', cleanup);
  socket.on('error', cleanup);
}

// /api/hlui/* は WebUI ↔ server 間が主用途だが、ブリッジが無い環境の
// __scHLUI が fetch でフォールバックしてくる場合に備え、CORS ヘッダを
// 付ける (バインドは 127.0.0.1 のみ)。公開サイト → 127.0.0.1 は
// Private Network Access のプリフライト対象になるため、
// allow-private-network も必須 (無いと Failed to fetch になる)。
function hluiCors(res) {
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-methods', 'GET, PUT, POST, DELETE, OPTIONS');
  res.setHeader('access-control-allow-headers', 'content-type');
  res.setHeader('access-control-allow-private-network', 'true');
}

// ---------------------------------------------------------------- cookies
function runCookies(input) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [COOKIES_SCRIPT], {
      cwd: CHROME_DIR,
      env: process.env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d.toString('utf8'); });
    child.stderr.on('data', (d) => { err += d.toString('utf8'); });
    child.on('error', reject);
    child.on('exit', (code) => {
      const result = { exitCode: code, backup: null, setOk: [], missing: [], raw: out.trim().split('\n').filter(Boolean) };
      for (const line of result.raw) {
        const b = line.match(/^backup: (\S+) cookies: (.*)$/);
        if (b) result.backup = b[1];
        const ok = line.match(/^set ok: (\S+) /);
        if (ok) result.setOk.push(ok[1]);
        const ng = line.match(/^MISSING: (\S+)$/);
        if (ng) result.missing.push(ng[1]);
      }
      if (err.trim()) result.stderr = err.trim().slice(0, 500);
      resolve(result);
    });
    child.stdin.write(JSON.stringify(input));
    child.stdin.end();
  });
}

// ---------------------------------------------------------------- http
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 1_000_000) req.destroy(); });
    req.on('end', () => {
      if (!data.trim()) return resolve({});
      try { resolve(JSON.parse(data)); } catch { reject(new Error('bad json body')); }
    });
    req.on('error', reject);
  });
}

function send(res, code, obj) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj, null, 1));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${HOST}:${PORT}`);
  try {
    if (req.method === 'GET' && url.pathname === '/') {
      return serveFile(res, path.join(STATIC_DIR, 'index.html'));
    }
    if (req.method === 'GET' && url.pathname.startsWith('/static/')) {
      const rel = path.normalize(url.pathname.slice('/static/'.length));
      const filePath = path.join(STATIC_DIR, rel);
      if (!filePath.startsWith(STATIC_DIR + path.sep)) {
        return send(res, 400, { ok: false, error: 'bad path' });
      }
      return serveFile(res, filePath);
    }
    if (req.method === 'GET' && url.pathname === '/api/info') {
      return send(res, 200, { name: 'scheadless', version: '0.1.0', session: session.status() });
    }
    if (req.method === 'GET' && url.pathname === '/shot.png') {
      if (session.state !== 'ready') {
        return send(res, 409, { ok: false, error: 'session is not ready: ' + session.state });
      }
      // shotData に寄せた: ファイルを介さず PNG をメモリで直接返す。
      // ?settleMs= で描画再開後の待ち時間を指定できる。
      const settleMs = Number(url.searchParams.get('settleMs')) || undefined;
      const result = await session.cmd({ cmd: 'shotData', settleMs });
      if (!result.error && result.shotData) {
        const buf = Buffer.from(result.shotData, 'base64');
        res.writeHead(200, {
          'content-type': result.mime || 'image/png',
          'content-length': buf.length,
          'cache-control': 'no-store',
        });
        return res.end(buf);
      }
      // 古いドライバ (shotData 未対応) 向けフォールバック: ファイル経由
      const fileResult = await session.cmd({ cmd: 'shot', settleMs });
      if (fileResult.error || !fileResult.shot) {
        return send(res, 502, { ok: false, error: 'shot failed', result: fileResult });
      }
      return serveFile(res, fileResult.shot);
    }
    if (req.method === 'GET' && url.pathname === '/status') {
      return send(res, 200, { ok: true, session: session.status(), logTail: session.log.slice(-10) });
    }
    if (req.method === 'POST' && url.pathname === '/session/start') {
      const st = await session.start();
      return send(res, st.error ? 504 : 200, { ok: !st.error, session: st });
    }
    if (req.method === 'POST' && url.pathname === '/session/stop') {
      const st = await session.stop();
      return send(res, 200, { ok: true, session: st });
    }
    if (req.method === 'POST' && url.pathname === '/session/cmd') {
      const body = await readBody(req);
      if (!body.cmd) return send(res, 400, { ok: false, error: 'cmd is required' });
      const result = await session.cmd(body);
      return send(res, 200, { ok: !result.error, result });
    }
    // ---- HLUI タブ API (ゲーム側 __scHLUI と WebUI の中継)
    if (url.pathname.startsWith('/api/hlui')) {
      hluiCors(res);
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        return res.end();
      }
      const m = url.pathname.match(/^\/api\/hlui\/tabs(?:\/([^/]+)(?:\/(values|close))?)?$/);
      if (!m) return send(res, 404, { ok: false, error: 'not found: ' + url.pathname });
      const name = m[1] ? decodeURIComponent(m[1]) : null;
      const sub = m[2] || null;
      if (!name) {
        if (req.method === 'GET') {
          const tabs = [...hluiTabs.values()].filter((t) => !t.closed).map(hluiTabView);
          return send(res, 200, { ok: true, tabs });
        }
        return send(res, 405, { ok: false, error: 'method not allowed' });
      }
      if (!sub && req.method === 'GET') {
        const t = hluiTabs.get(name);
        if (!t) return send(res, 404, { ok: false, error: 'no such tab: ' + name });
        return send(res, 200, { ok: true, tab: hluiTabView(t) });
      }
      if (!sub && req.method === 'PUT') {
        const body = await readBody(req);
        const t = hluiGetOrCreate(name);
        if (Array.isArray(body.content)) t.content = body.content;
        if (body.values && typeof body.values === 'object') Object.assign(t.values, body.values);
        t.closed = false; // ゲーム側が (再) 作成したら開いた状態に戻す
        hluiTouch(t);
        hluiDeliverToGame({ kind: 'state', name, exists: true, content: t.content, values: t.values, closed: false });
        return send(res, 200, { ok: true, tab: hluiTabView(t) });
      }
      if (!sub && req.method === 'DELETE') {
        hluiTabs.delete(name);
        hluiDeliverToGame({ kind: 'close', name });
        return send(res, 200, { ok: true });
      }
      if (sub === 'values' && req.method === 'POST') {
        const body = await readBody(req);
        if (typeof body.id !== 'string' || !body.id) {
          return send(res, 400, { ok: false, error: 'id is required' });
        }
        const t = hluiGetOrCreate(name);
        t.values[body.id] = body.value;
        hluiTouch(t);
        hluiDeliverToGame({ kind: 'value', name, id: body.id, value: body.value });
        return send(res, 200, { ok: true, tab: hluiTabView(t) });
      }
      if (sub === 'close' && req.method === 'POST') {
        const t = hluiTabs.get(name);
        if (!t) return send(res, 404, { ok: false, error: 'no such tab: ' + name });
        t.closed = true;
        hluiTouch(t);
        hluiDeliverToGame({ kind: 'close', name });
        return send(res, 200, { ok: true, tab: hluiTabView(t) });
      }
      return send(res, 405, { ok: false, error: 'method not allowed' });
    }
    if (req.method === 'POST' && url.pathname === '/cookies') {
      if (session.state !== 'stopped') {
        return send(res, 409, { ok: false, error: 'session must be stopped to set cookies (profile lock)' });
      }
      const body = await readBody(req);
      if (!Array.isArray(body.cookies)) return send(res, 400, { ok: false, error: 'cookies array is required' });
      const result = await runCookies(body);
      return send(res, 200, { ok: result.exitCode === 0 && result.missing.length === 0, result });
    }
    return send(res, 404, { ok: false, error: 'not found: ' + req.method + ' ' + url.pathname });
  } catch (e) {
    return send(res, 500, { ok: false, error: String(e && e.message || e) });
  }
});

server.on('upgrade', handleWsUpgrade);

server.listen(PORT, HOST, () => {
  console.log(`scheadless server on http://${HOST}:${PORT}`);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    await session.stop();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
