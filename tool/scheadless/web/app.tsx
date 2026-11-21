// scheadless WebUI: ヘッドレスセッションの状態表示と操作。
// サーバー (server.mjs) の HTTP API を叩くだけの薄いクライアント。
import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

interface SessionInfo {
  state: string;
  url: string | null;
  startedAt: string | null;
  pid: number | null;
  pending: number;
}

const LOGICAL_W = 1136;
const LOGICAL_H = 640;

async function api(method: string, path: string, body?: unknown): Promise<any> {
  const res = await fetch(path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json().catch(() => ({ ok: false, error: 'bad response: ' + res.status }));
}

function App() {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [driver, setDriver] = useState<any>(null);
  const [out, setOut] = useState('');
  const [shotKey, setShotKey] = useState(0);
  const [evalSrc, setEvalSrc] = useState('window.__scProbe.version');
  const [cookSrc, setCookSrc] = useState('{\n  "cookies": []\n}');
  const [draw, setDraw] = useState<boolean | null>(null); // 描画 ON/OFF (null = 不明)
  const [busy, setBusy] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);

  const ready = session?.state === 'ready';

  const refresh = async () => {
    const r = await api('GET', '/status');
    if (r.session) setSession(r.session);
  };
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 3000);
    return () => clearInterval(t);
  }, []);
  // 描画状態 (window.__noDraw) をセッション側から読む
  const queryDraw = async () => {
    const r = await api('POST', '/session/cmd', { cmd: 'eval', js: '!!window.__noDraw' });
    if (r.result && typeof r.result.result === 'boolean') setDraw(!r.result.result);
  };
  useEffect(() => {
    if (ready) { setShotKey(Date.now()); queryDraw(); }
    else setDraw(null);
  }, [ready]);

  const show = (data: unknown) => setOut(JSON.stringify(data, null, 1));
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { show(await fn()); } catch (e) { setOut('error: ' + String(e)); }
    setBusy(false);
    refresh();
  };

  const start = () => act(() => api('POST', '/session/start'));
  const stop = () => act(() => api('POST', '/session/stop'));
  const driverStatus = () => act(async () => {
    const r = await api('POST', '/session/cmd', { cmd: 'status' });
    if (r.result) setDriver(r.result);
    return r;
  });
  const drawOn = () => act(async () => {
    const r = await api('POST', '/session/cmd', { cmd: 'drawon' });
    if (r.ok) { setDraw(true); setTimeout(refreshShot, 600); }
    return r;
  });
  const drawOff = () => act(async () => {
    const r = await api('POST', '/session/cmd', { cmd: 'drawoff' });
    if (r.ok) setDraw(false);
    return r;
  });
  const runEval = () => act(() => api('POST', '/session/cmd', { cmd: 'eval', js: evalSrc }));
  const setCookies = () => act(async () => {
    let input: unknown;
    try { input = JSON.parse(cookSrc); } catch { return { ok: false, error: 'cook json が不正' }; }
    return api('POST', '/cookies', input);
  });
  const refreshShot = () => setShotKey(Date.now());

  // スクリーンショット上のクリックを論理座標タップに変換する
  const onScreenClick = (e: MouseEvent) => {
    const img = imgRef.current;
    if (!img || !ready) return;
    const rect = img.getBoundingClientRect();
    const x = Math.round((e.clientX - rect.left) / rect.width * LOGICAL_W);
    const y = Math.round((e.clientY - rect.top) / rect.height * LOGICAL_H);
    act(async () => {
      const r = await api('POST', '/session/cmd', { cmd: 'tapAt', x, y });
      setTimeout(refreshShot, 900);
      return { tapAt: [x, y], ...r };
    });
  };

  return (
    <main>
      <header>
        <h1>scheadless</h1>
        <span class={`badge ${session?.state ?? ''}`}>{session?.state ?? '...'}</span>
        <span class="meta">
          {session?.url ?? ''}
          {session?.startedAt ? ' / started ' + session.startedAt : ''}
        </span>
      </header>

      <section>
        <h2>セッション</h2>
        <div class="row">
          <button onClick={start} disabled={busy || ready}>start</button>
          <button onClick={stop} disabled={busy || !session || session.state === 'stopped'}>stop</button>
          <button onClick={driverStatus} disabled={busy || !ready}>driver status</button>
          <button onClick={refreshShot} disabled={!ready}>shot 更新</button>
        </div>
        <div class="row" style="margin-top:8px">
          <span class="meta">描画:</span>
          <button onClick={drawOn} disabled={busy || !ready || draw === true}>ON</button>
          <button onClick={drawOff} disabled={busy || !ready || draw === false}>OFF</button>
          <span class="meta">
            {draw === null ? '状態不明' : draw ? 'ON (通常描画)' : 'OFF (no-draw: GPU 負荷減、画面は shot 時のみ描画)'}
          </span>
        </div>
        {driver && (
          <p class="meta">
            probe {driver.probeVersion} / pixi {driver.pixiVersion} /
            battle {String(driver.battle)} / auto {String(driver.auto)} /
            tools {Array.isArray(driver.tools) ? (driver.tools.join(', ') || 'なし') : '不明'}
          </p>
        )}
      </section>

      <section>
        <h2>画面 (クリックでタップ)</h2>
        {ready
          ? <img ref={imgRef} class="screen" src={`/shot.png?k=${shotKey}`} onClick={onScreenClick} alt="game screen" />
          : <div class="placeholder">セッションが起動していません</div>}
      </section>

      <section>
        <h2>eval</h2>
        <div class="row">
          <input type="text" value={evalSrc} onInput={(e) => setEvalSrc((e.target as HTMLInputElement).value)} />
          <button onClick={runEval} disabled={busy || !ready}>実行</button>
        </div>
      </section>

      <section>
        <h2>cookies (セッション停止中のみ)</h2>
        <textarea value={cookSrc} onInput={(e) => setCookSrc((e.target as HTMLTextAreaElement).value)} />
        <div class="row" style="margin-top:8px">
          <button onClick={setCookies} disabled={busy || ready}>set-cookies 実行</button>
        </div>
      </section>

      <section>
        <h2>出力</h2>
        <pre>{out || '(まだありません)'}</pre>
      </section>
    </main>
  );
}

render(<App />, document.getElementById('app')!);
