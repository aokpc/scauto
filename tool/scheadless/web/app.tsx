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

// ---- ツール引数 (tools 関数の .args プロパティ) ---------------------------
// 宣言はキー → 型記法文字列: "bool" / "bool[true]" / "number" /
// "number[0,slider,0,1,10]" ([規定値, slider, min, step, max]) /
// "string" / "string[A,select,A,B,C]" ([規定値, select, 候補...])。
// キーが SECTION_NAME の形なら SECTION ごとに枠で表示する。
// 入力値は localStorage に保存し、宣言側の規定値を上書きする。
type ArgValue = boolean | number | string;

interface ArgSpec {
  key: string;
  section: string; // '' = 無名セクション
  name: string;
  type: 'bool' | 'number' | 'string';
  def: ArgValue;
  control?: 'slider' | 'select';
  min?: number;
  step?: number;
  max?: number;
  options?: string[];
}

interface ToolInfo {
  name: string;
  args: ArgSpec[] | null; // null = 引数宣言なし
}

const LS_ARGS_KEY = 'scheadless.toolArgs.v1';

// 型記法文字列だけを解析する (HLUI の input ノードでも共用)
type SpecCore = Pick<ArgSpec, 'type' | 'def' | 'control' | 'min' | 'step' | 'max' | 'options'>;

function parseSpecString(raw: string): SpecCore {
  const m = /^\s*(\w+)\s*(?:\[([\s\S]*)\])?\s*$/.exec(String(raw));
  const typeName = (m ? m[1] : 'string').toLowerCase();
  const tokens = m && m[2] !== undefined ? m[2].split(',').map((s) => s.trim()) : [];
  const spec: SpecCore = { type: 'string', def: '' };
  if (typeName === 'bool') {
    spec.type = 'bool';
    spec.def = tokens.length ? tokens[0] === 'true' || tokens[0] === '1' : false;
  } else if (typeName === 'number') {
    spec.type = 'number';
    spec.def = tokens.length && tokens[0] !== '' ? Number(tokens[0]) : 0;
    if (tokens[1] === 'slider') {
      spec.control = 'slider';
      if (tokens[2] !== undefined && tokens[2] !== '') spec.min = Number(tokens[2]);
      if (tokens[3] !== undefined && tokens[3] !== '') spec.step = Number(tokens[3]);
      if (tokens[4] !== undefined && tokens[4] !== '') spec.max = Number(tokens[4]);
    }
  } else {
    spec.type = 'string';
    spec.def = tokens.length ? tokens[0] : '';
    if (tokens[1] === 'select') {
      spec.control = 'select';
      spec.options = tokens.slice(2);
    }
  }
  return spec;
}

function parseArgSpec(key: string, raw: string): ArgSpec {
  const us = key.indexOf('_');
  const section = us > 0 ? key.slice(0, us) : '';
  const name = us > 0 ? key.slice(us + 1) : key;
  return { key, section, name, ...parseSpecString(raw) };
}

// ---- HLUI タブ (ゲーム側 __scHLUI がサーバー経由で出すタブ)
interface HluiTabData {
  name: string;
  content: any[];
  values: Record<string, ArgValue>;
  updatedAt: string;
}

function parseToolArgs(args: Record<string, string> | null | undefined): ArgSpec[] | null {
  if (!args || typeof args !== 'object') return null;
  const keys = Object.keys(args);
  if (!keys.length) return null;
  return keys.map((k) => parseArgSpec(k, args[k]));
}

// localStorage の保存値 (tool名 → { キー: 値 }) を読む
function loadStoredArgs(): Record<string, Record<string, ArgValue>> {
  try {
    const v = JSON.parse(localStorage.getItem(LS_ARGS_KEY) || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch { return {}; }
}
function saveStoredArgs(all: Record<string, Record<string, ArgValue>>) {
  try { localStorage.setItem(LS_ARGS_KEY, JSON.stringify(all)); } catch { /* 保存できなくても動く */ }
}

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
  const [tools, setTools] = useState<ToolInfo[]>([]);
  const [selected, setSelected] = useState<string[]>(['claimAll']);
  const [queue, setQueue] = useState<{ name: string; state: string }[]>([]);
  const [taskRunning, setTaskRunning] = useState(false);
  const [taskLog, setTaskLog] = useState<string[]>([]);
  const [autoStatus, setAutoStatus] = useState<any>(null);
  const [autoShot, setAutoShot] = useState(false);
  const [storedArgs, setStoredArgs] = useState<Record<string, Record<string, ArgValue>>>(loadStoredArgs);
  // ---- 左タブ (home は固定で閉じられない。HLUI タブは動的)
  const [hluiTabs, setHluiTabs] = useState<HluiTabData[]>([]);
  const [activeTab, setActiveTab] = useState('home');
  const runTokenRef = useRef(0);

  const loadHluiTabs = async () => {
    const r = await api('GET', '/api/hlui/tabs');
    if (r.ok && Array.isArray(r.tabs)) setHluiTabs(r.tabs);
  };
  useEffect(() => {
    loadHluiTabs();
    const t = setInterval(loadHluiTabs, 3000);
    return () => clearInterval(t);
  }, []);
  const closeHluiTab = async (name: string) => {
    await api('POST', '/api/hlui/tabs/' + encodeURIComponent(name) + '/close');
    if (activeTab === name) setActiveTab('home');
    loadHluiTabs();
  };
  const hluiSetValue = (tabName: string, id: string, value: ArgValue) => {
    setHluiTabs((prev) => prev.map((t) =>
      t.name === tabName ? { ...t, values: { ...t.values, [id]: value } } : t));
    api('POST', '/api/hlui/tabs/' + encodeURIComponent(tabName) + '/values', { id, value });
  };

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
    const list = await cmdEval(
      '(function(){ var t = (window.__scProbe && __scProbe.tools) || {};' +
      ' return Object.keys(t).map(function(k){ return { name: k, args: (t[k] && t[k].args) || null }; }); })()');
    if (Array.isArray(list)) {
      setTools(list.map((t: any) => ({ name: String(t.name), args: parseToolArgs(t.args) })));
    }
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

  // ---- 引数の解決 (規定値 → localStorage 保存値で上書き)
  const argValue = (tool: ToolInfo, spec: ArgSpec): ArgValue => {
    const stored = storedArgs[tool.name];
    return stored && spec.key in stored ? stored[spec.key] : spec.def;
  };
  const resolvedArgs = (tool: ToolInfo): Record<string, ArgValue> => {
    const outArg: Record<string, ArgValue> = {};
    (tool.args || []).forEach((s) => { outArg[s.key] = argValue(tool, s); });
    return outArg;
  };
  const setArgValue = (tool: ToolInfo, spec: ArgSpec, value: ArgValue) => {
    setStoredArgs((prev) => {
      const next = { ...prev, [tool.name]: { ...(prev[tool.name] || {}), [spec.key]: value } };
      saveStoredArgs(next);
      return next;
    });
  };
  const resetArgs = (tool: ToolInfo) => {
    setStoredArgs((prev) => {
      const next = { ...prev };
      delete next[tool.name];
      saveStoredArgs(next);
      return next;
    });
  };
  const hasOverride = (tool: ToolInfo) =>
    !!storedArgs[tool.name] && Object.keys(storedArgs[tool.name]).length > 0;

  const taskStartJs = (name: string, args: Record<string, ArgValue>) =>
    '(function(){ var name = ' + JSON.stringify(name) + '; var args = ' + JSON.stringify(args) + ';' +
    ' var t = window.__scTask = { name: name, args: args, state: "running", log: [], startedAt: Date.now() };' +
    ' Promise.resolve().then(function(){ return __scProbe.tools[name]({ args: args, log: function(m){ t.log.push(String(m)); } }); })' +
    ' .then(function(r){ t.state = "done"; t.result = (r === undefined ? null : r); },' +
    ' function(e){ t.state = "error"; t.error = String(e && e.message || e); });' +
    ' return "started"; })()';

  const runQueue = async () => {
    const names = tools.map((t) => t.name).filter((t) => selected.includes(t));
    if (!names.length || taskRunning) return;
    const token = ++runTokenRef.current;
    setTaskRunning(true);
    setQueue(names.map((n) => ({ name: n, state: '待機' })));
    for (let i = 0; i < names.length; i++) {
      if (runTokenRef.current !== token) break;
      const name = names[i];
      const tool = tools.find((t) => t.name === name)!;
      const args = resolvedArgs(tool);
      setQueue((q) => q.map((e, j) => (j === i ? { ...e, state: '実行中' } : e)));
      pushLog('--- タスク開始: ' + name + (tool.args ? ' args=' + JSON.stringify(args) : ''));
      let finalState = 'エラー';
      try {
        const started = await cmdEval(taskStartJs(name, args));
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

  // ---- 引数フォーム (SECTION ごとに枠、型ごとにコントロール)
  const renderArgField = (tool: ToolInfo, spec: ArgSpec) => {
    const v = argValue(tool, spec);
    const disabled = taskRunning;
    if (spec.type === 'bool') {
      const on = v === true;
      return (
        <div class="arg-row" key={spec.key}>
          <span class="arg-name">{spec.name}</span>
          <button type="button" class={`toggle ${on ? 'on' : 'off'}`} disabled={disabled}
            onClick={() => setArgValue(tool, spec, !on)}>{on ? 'ON' : 'OFF'}</button>
          <span class="meta">規定値 {spec.def === true ? 'ON' : 'OFF'}</span>
        </div>
      );
    }
    if (spec.type === 'number' && spec.control === 'slider') {
      return (
        <div class="arg-row" key={spec.key}>
          <span class="arg-name">{spec.name}</span>
          <input type="range" min={spec.min} max={spec.max} step={spec.step} disabled={disabled}
            value={Number(v)}
            onInput={(e) => setArgValue(tool, spec, Number((e.target as HTMLInputElement).value))} />
          <span class="arg-val">{String(v)}</span>
          <span class="meta">規定値 {String(spec.def)}</span>
        </div>
      );
    }
    if (spec.type === 'number') {
      return (
        <div class="arg-row" key={spec.key}>
          <span class="arg-name">{spec.name}</span>
          <input type="number" disabled={disabled} value={Number(v)}
            onInput={(e) => setArgValue(tool, spec, Number((e.target as HTMLInputElement).value))} />
          <span class="meta">規定値 {String(spec.def)}</span>
        </div>
      );
    }
    if (spec.control === 'select') {
      return (
        <div class="arg-row" key={spec.key}>
          <span class="arg-name">{spec.name}</span>
          <select disabled={disabled} value={String(v)}
            onChange={(e) => setArgValue(tool, spec, (e.target as HTMLSelectElement).value)}>
            {(spec.options || []).map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
          <span class="meta">規定値 {String(spec.def)}</span>
        </div>
      );
    }
    return (
      <div class="arg-row" key={spec.key}>
        <span class="arg-name">{spec.name}</span>
        <input type="text" disabled={disabled} value={String(v)}
          onInput={(e) => setArgValue(tool, spec, (e.target as HTMLInputElement).value)} />
        <span class="meta">規定値 {String(spec.def)}</span>
      </div>
    );
  };

  const renderToolArgs = (tool: ToolInfo) => {
    if (!tool.args) return null;
    const sections: { section: string; specs: ArgSpec[] }[] = [];
    tool.args.forEach((s) => {
      let g = sections.find((x) => x.section === s.section);
      if (!g) { g = { section: s.section, specs: [] }; sections.push(g); }
      g.specs.push(s);
    });
    return (
      <div class="tool-args">
        {sections.map((g) => (
          <fieldset class="arg-section" key={g.section || '(none)'}>
            {g.section ? <legend>{g.section}</legend> : null}
            {g.specs.map((s) => renderArgField(tool, s))}
          </fieldset>
        ))}
        <div class="row">
          <button type="button" disabled={taskRunning || !hasOverride(tool)}
            onClick={() => resetArgs(tool)}>規定値に戻す</button>
          <span class="meta">入力値はこのブラウザの localStorage に保存され、規定値を上書きします</span>
        </div>
      </div>
    );
  };

  // ---- HLUI タブのコンテンツ描画 (ツリーを再帰)
  const renderHluiNodes = (tab: HluiTabData, nodes: any[]): any[] =>
    (nodes || []).map((n, i) => {
      if (!n || typeof n !== 'object') return null;
      const key = (typeof n.id === 'string' && n.id) || ('i' + i);
      if (Array.isArray(n.section)) {
        return (
          <fieldset class="arg-section" key={key}>
            {renderHluiNodes(tab, n.section)}
          </fieldset>
        );
      }
      if (typeof n.text === 'string') {
        const Tag = (['p', 'h1', 'h2', 'h3'].includes(n.tag) ? n.tag : 'span') as any;
        return (
          <Tag key={key} class="hlui-text">
            {typeof n.icon === 'string' && n.icon
              ? <img class="hlui-icon" src={n.icon} alt="" />
              : null}
            {n.text}
          </Tag>
        );
      }
      if (typeof n.input === 'string') {
        const spec = parseSpecString(n.spec || 'string');
        const v: ArgValue = tab.values[n.id] !== undefined ? tab.values[n.id] : spec.def;
        const disabled = !!n.disable;
        let control: any = null;
        if (spec.type === 'bool') {
          const on = v === true;
          control = (
            <button type="button" class={`toggle ${on ? 'on' : 'off'}`} disabled={disabled}
              onClick={() => hluiSetValue(tab.name, n.id, !on)}>{on ? 'ON' : 'OFF'}</button>
          );
        } else if (spec.type === 'number' && spec.control === 'slider') {
          control = (
            <span class="row">
              <input type="range" min={spec.min} max={spec.max} step={spec.step} disabled={disabled}
                value={Number(v)}
                onInput={(e) => hluiSetValue(tab.name, n.id, Number((e.target as HTMLInputElement).value))} />
              <span class="arg-val">{String(v)}</span>
            </span>
          );
        } else if (spec.type === 'number') {
          control = (
            <input type="number" disabled={disabled} value={Number(v)}
              onInput={(e) => hluiSetValue(tab.name, n.id, Number((e.target as HTMLInputElement).value))} />
          );
        } else if (spec.control === 'select') {
          control = (
            <select disabled={disabled} value={String(v)}
              onChange={(e) => hluiSetValue(tab.name, n.id, (e.target as HTMLSelectElement).value)}>
              {(spec.options || []).map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          );
        } else {
          control = (
            <input type="text" disabled={disabled} value={String(v)}
              onInput={(e) => hluiSetValue(tab.name, n.id, (e.target as HTMLInputElement).value)} />
          );
        }
        return (
          <div class="arg-row" key={key}>
            <span class="arg-name">{n.input}</span>
            {control}
          </div>
        );
      }
      if (typeof n.unsafehtml === 'string') {
        return <div key={key} dangerouslySetInnerHTML={{ __html: n.unsafehtml }} />;
      }
      return null;
    });

  const activeHlui = activeTab !== 'home' ? hluiTabs.find((t) => t.name === activeTab) : undefined;

  return (
    <div class="layout">
      <nav class="tabbar">
        <button type="button" class={`tab-btn ${activeTab === 'home' || (activeTab !== 'home' && !activeHlui) ? 'active' : ''}`}
          onClick={() => setActiveTab('home')}>home</button>
        {hluiTabs.map((t) => (
          <div key={t.name} class={`tab-item-row ${activeHlui && activeHlui.name === t.name ? 'active' : ''}`}>
            <button type="button" class="tab-btn"
              onClick={() => setActiveTab(t.name)}>{t.name}</button>
            <button type="button" class="tab-close" title="タブを閉じる"
              onClick={() => closeHluiTab(t.name)}>×</button>
          </div>
        ))}
        <p class="meta">HLUI タブはゲーム側の __scHLUI から追加されます</p>
      </nav>
      {activeHlui ? (
        <main>
          <header>
            <h1>{activeHlui.name}</h1>
            <span class="meta">更新 {activeHlui.updatedAt ?? ''}</span>
          </header>
          <section>
            {activeHlui.content && activeHlui.content.length
              ? renderHluiNodes(activeHlui, activeHlui.content)
              : <p class="meta">(コンテンツがありません)</p>}
          </section>
        </main>
      ) : (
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
              {tools.map((tool) => (
                <div key={tool.name} class="tool-item">
                  <label style="display:block;margin:2px 0">
                    <input type="checkbox" checked={selected.includes(tool.name)} disabled={taskRunning}
                      onChange={() => toggleSelect(tool.name)} /> {tool.name}
                    {queue.find((q) => q.name === tool.name) &&
                      <span class="meta"> — {queue.find((q) => q.name === tool.name)!.state}</span>}
                  </label>
                  {renderToolArgs(tool)}
                </div>
              ))}
            </div>
          : <p class="meta">{ready ? 'ツールが登録されていません' : 'セッションが起動していません'}</p>}
        <div class="row" style="margin-top:8px">
          <button onClick={runQueue} disabled={!ready || taskRunning || !tools.some((t) => selected.includes(t.name))}>選択タスクを実行</button>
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
      )}
    </div>
  );
}

render(<App />, document.getElementById('app')!);
