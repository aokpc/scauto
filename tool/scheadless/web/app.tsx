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
  // ---- タスク (BAAS 風: tools を選んで順次実行、ログを流す)
  const [tools, setTools] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>(['claimAll']);
  const [queue, setQueue] = useState<{ name: string; state: string }[]>([]);
  const [taskRunning, setTaskRunning] = useState(false);
  const [taskLog, setTaskLog] = useState<string[]>([]);
  const [autoStatus, setAutoStatus] = useState<any>(null);
  const [autoShot, setAutoShot] = useState(false);
  const runTokenRef = useRef(0);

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

  // ---- タスク実行 (ページ側 __scTask に状態とログを持たせてポーリングする)
  const cmdEval = async (js: string): Promise<any> => {
    const r = await api('POST', '/session/cmd', { cmd: 'eval', js });
    return r.result ? r.result.result : undefined;
  };
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const pushLog = (line: string) =>
    setTaskLog((prev) => [...prev.slice(-299), new Date().toTimeString().slice(0, 8) + ' ' + line]);

  const loadTools = async () => {
    const names = await cmdEval('Object.keys((window.__scProbe && __scProbe.tools) || {})');
    if (Array.isArray(names)) setTools(names);
  };
  useEffect(() => { if (ready) loadTools(); else { setTools([]); setAutoStatus(null); } }, [ready]);
  // 画面の自動更新 (ライブビュー)
  useEffect(() => {
    if (!ready || !autoShot) return;
    const t = setInterval(() => setShotKey(Date.now()), 5000);
    return () => clearInterval(t);
  }, [ready, autoShot]);
  // sc-auto の状態を定期取得する
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    const poll = async () => {
      const st = await cmdEval('window.__scAuto ? __scAuto.status() : null').catch(() => null);
      if (alive && st) setAutoStatus(st);
    };
    poll();
    const t = setInterval(poll, 5000);
    return () => { alive = false; clearInterval(t); };
  }, [ready]);

  const taskStartJs = (name: string) =>
    '(function(){ var name = ' + JSON.stringify(name) + ';' +
    ' var t = window.__scTask = { name: name, state: "running", log: [], startedAt: Date.now() };' +
    ' Promise.resolve().then(function(){ return __scProbe.tools[name]({ log: function(m){ t.log.push(String(m)); } }); })' +
    ' .then(function(r){ t.state = "done"; t.result = (r === undefined ? null : r); },' +
    ' function(e){ t.state = "error"; t.error = String(e && e.message || e); });' +
    ' return "started"; })()';

  const runQueue = async () => {
    const names = tools.filter((t) => selected.includes(t));
    if (!names.length || taskRunning) return;
    const token = ++runTokenRef.current;
    setTaskRunning(true);
    setQueue(names.map((n) => ({ name: n, state: '待機' })));
    for (let i = 0; i < names.length; i++) {
      if (runTokenRef.current !== token) break;
      const name = names[i];
      setQueue((q) => q.map((e, j) => (j === i ? { ...e, state: '実行中' } : e)));
      pushLog('--- タスク開始: ' + name);
      let finalState = 'エラー';
      try {
        const started = await cmdEval(taskStartJs(name));
        if (started !== 'started') throw new Error('開始できませんでした: ' + String(started));
        let lastLog = 0;
        const deadline = Date.now() + 10 * 60 * 1000;
        while (Date.now() < deadline) {
          if (runTokenRef.current !== token) { finalState = '中断'; break; }
          await sleep(1500);
          const t = await cmdEval('window.__scTask || null');
          if (!t) continue;
          const lines: string[] = (t.log || []).slice(lastLog);
          lastLog = (t.log || []).length;
          lines.forEach((l) => pushLog(name + ': ' + l));
          if (t.state === 'done') { pushLog('--- タスク完了: ' + name + ' ' + JSON.stringify(t.result)); finalState = '完了'; break; }
          if (t.state === 'error') { pushLog('--- タスク失敗: ' + name + ': ' + t.error); finalState = 'エラー'; break; }
        }
        if (finalState === 'エラー' && Date.now() >= deadline) pushLog('--- タスク タイムアウト (10分): ' + name);
      } catch (e) {
        pushLog('--- タスク失敗: ' + name + ': ' + String(e));
      }
      setQueue((q) => q.map((e, j) => (j === i ? { ...e, state: finalState } : e)));
    }
    setTaskRunning(false);
  };
  const stopQueue = () => { runTokenRef.current++; pushLog('--- キュー停止 (実行中のツール自体は止まりません)'); };
  const toggleSelect = (name: string) =>
    setSelected((prev) => (prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]));

  const autoStart = () => act(async () => {
    const r = await api('POST', '/session/cmd', { cmd: 'eval', js: '__scAuto.start()' });
    if (r.result && r.result.result) setAutoStatus(r.result.result);
    return r;
  });
  const autoStop = () => act(async () => {
    const r = await api('POST', '/session/cmd', { cmd: 'eval', js: '__scAuto.stop()' });
    if (r.result && r.result.result) setAutoStatus(r.result.result);
    return r;
  });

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
        <h2>タスク (__scProbe.tools から選択して順次実行)</h2>
        {tools.length
          ? <div>
              {tools.map((name) => (
                <label key={name} style="display:block;margin:2px 0">
                  <input type="checkbox" checked={selected.includes(name)} disabled={taskRunning}
                    onChange={() => toggleSelect(name)} /> {name}
                  {queue.find((q) => q.name === name) &&
                    <span class="meta"> — {queue.find((q) => q.name === name)!.state}</span>}
                </label>
              ))}
            </div>
          : <p class="meta">{ready ? 'ツールが登録されていません' : 'セッションが起動していません'}</p>}
        <div class="row" style="margin-top:8px">
          <button onClick={runQueue} disabled={!ready || taskRunning || !tools.some((t) => selected.includes(t))}>選択タスクを実行</button>
          <button onClick={stopQueue} disabled={!taskRunning}>キュー停止</button>
          <button onClick={loadTools} disabled={!ready || taskRunning}>一覧を更新</button>
          <span class="meta">scripts/ にツールを足すと、ここに自動で並びます</span>
        </div>
      </section>

      <section>
        <h2>自動化 (sc-auto)</h2>
        <div class="row">
          <button onClick={autoStart} disabled={busy || !ready || !!autoStatus?.running}>開始</button>
          <button onClick={autoStop} disabled={busy || !ready || !autoStatus?.running}>停止</button>
          <span class="meta">
            {autoStatus
              ? (autoStatus.running ? `実行中 ticks=${autoStatus.ticks}` : '停止中') +
                (autoStatus.produceState
                  ? ` / S${autoStatus.produceState.season ?? '?'} 残り${autoStatus.produceState.weeksLeft ?? '?'}週` +
                    ` fans ${autoStatus.produceState.fans ?? '?'}`
                  : '')
              : '状態不明'}
          </span>
        </div>
        {autoStatus?.log?.length > 0 && (
          <p class="meta" style="margin-top:8px">
            最新ログ: {autoStatus.log[autoStatus.log.length - 1].msg}
          </p>
        )}
      </section>

      <section>
        <h2>画面 (クリックでタップ)</h2>
        <div class="row" style="margin-bottom:8px">
          <label>
            <input type="checkbox" checked={autoShot} disabled={!ready}
              onChange={() => setAutoShot(!autoShot)} /> 自動更新 (5秒)
          </label>
        </div>
        {ready
          ? <img ref={imgRef} class="screen" src={`/shot.png?k=${shotKey}`} onClick={onScreenClick} alt="game screen" />
          : <div class="placeholder">セッションが起動していません</div>}
      </section>

      <section>
        <h2>タスクログ</h2>
        <pre>{taskLog.length ? taskLog.join('\n') : '(まだありません)'}</pre>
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
