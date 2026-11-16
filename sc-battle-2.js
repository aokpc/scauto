/// <reference path="./sc-probe.d.ts" />
// ==UserScript==
// @name         sc-battle (ShinyColors auto battle via __scProbe) [template]
// @namespace    local.sc-probe
// @version      0.1.0
// @description  __scProbe を使ってシャニマスのバトルを自動で回すための雛形。骨組みのみで、戦略は tick() に自分で書く
// @match        https://shinycolors.enza.fun/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    // ------------------------------------------------------ sc-battle 雛形
    // 前提: shinycolors-pixi-probe.user.js (__scProbe) が同じページに
    // 入っていること。画面の取得と操作は __scProbe 経由で行う。
    //
    // これは骨組みだけの雛形:
    //   - 一定間隔で __scProbe.snapshotWithTree() を取るループ
    //   - start / stop / status のライフサイクル
    //   - 画面左下のバッジ、Alt+Shift+B (開始/停止) と Esc (停止)
    // 戦略 (何を見て何を押すか) は tick() の TODO 部分に書くこと。
    //
    // 使い方:
    //   __scBattle.start()          開始
    //   __scBattle.stop()           停止
    //   __scBattle.status()         状態と直近ログ
    //   __scBattle.config           設定 (pollMs / maxMinutes)
    var VERSION = '0.1.0';

    var config = {
        pollMs: 700,     // snapshot を取る間隔
        maxMinutes: 30,  // ハードリミット (分)。過ぎたら自動停止
    };

    var S = {
        running: false,
        timer: null,
        busy: false,     // tick 処理中 (重なり防止)
        startedAt: 0,
        ticks: 0,
        log: [],         // {at, msg} 直近100件
        stopReason: null,
    };

    function now() { return Date.now(); }
    function ts() { return new Date().toTimeString().slice(0, 8); }
    var console = __scProbe.getConsole();
    function blog(msg) {
        S.log.push({ at: ts(), msg: msg });
        if (S.log.length > 100) S.log.shift();
        try { console.log('[sc-battle]', msg); } catch (e) { /* noop */ }
        renderBadge();
    }

    /**
     * @param {ScBounds} bounds 
     * @returns {ScPoint}
     */
    function bound2center(bounds) {
        return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }
    }

    function sleep(ms) {
        return new Promise((resolve, reject) => {
            setTimeout(resolve, ms)
        })
    }
    /**
     * @param {ScTreeNode} tree 
     * @param {string} path 
     * @returns {ScTreeNode}
     */
    function treePath(tree, path) {
        path.split("/").slice(1).forEach(e => {
            tree = tree.children[e]
        })
        return tree;
    }

    const battleUtil = {
        /**
         * @type {ScBattle.BattleState}
         */
        state: {
            judge: {
                1: {},
                2: {},
                3: {},
            },
            skills: [],
        },

        mode: 2, // vo da vi

        /**
         * @param {ScSnapshotWithTree} snap 
         */
        async run1turn(snap) {
            if (this.run1turn.locked) {
                return;
            }
            if (!snap.images.find(e => e.file.startsWith("active_skills/icon/1000"))) {
                return;
            }
            this.run1turn.locked = true;
            this.state.judge[1].interesting = treePath(snap.tree, "/0/0/4/0/0/2").bounds.x > 0 ? treePath(snap.tree, "/0/0/4/0/0/2").bounds.width : 100
            this.state.judge[2].interesting = treePath(snap.tree, "/0/0/4/1/0/2").bounds.x > 0 ? treePath(snap.tree, "/0/0/4/1/0/2").bounds.width : 100
            this.state.judge[3].interesting = treePath(snap.tree, "/0/0/4/2/0/2").bounds.x > 0 ? treePath(snap.tree, "/0/0/4/2/0/2").bounds.width : 100
            this.state.magia = !!snap.images.find(e => e.file === "icon_heart_100.png")
            if (this.state.magia) {
            } else {
                await this.skill(snap)
            }

            this.run1turn.locked = false;
        },
        /**
         * @param {ScSnapshotWithTree} snap 
         */
        async skill(snap) {
            const skillbase = treePath(snap.tree, "/0/0/8/5");
            const skills = []
            skillbase.children.forEach(e => {
                const f = e.children.find(e => e && e.name === "skillIcon" && e.texture)
                f && skills.push(f)
            })
            this.__skills = skills

            const skill = skills.find(e => e.texture.textureCacheIds[0] === "active_skills/icon/1000" + this.mode + ".png") || skills.find(e => e.texture.textureCacheIds[0] === "active_skills/icon/10001.png") || skills.find(e => e.texture.textureCacheIds[0] === "active_skills/icon/10002.png") || skills.find(e => e.texture.textureCacheIds[0] === "active_skills/icon/10003.png")
            await __scProbe.tap(bound2center(skill.bounds))
            await sleep(500)
            if (this.state.judge[this.mode].interesting === 100) {
                if (this.state.judge[1].interesting !== 100) {
                    await __scProbe.tap(bound2center(treePath(snap.tree, "/0/0/4/0/0").bounds))
                } else if (this.state.judge[2].interesting !== 100) {
                    await __scProbe.tap(bound2center(treePath(snap.tree, "/0/0/4/1/0").bounds))
                } else if (this.state.judge[3].interesting !== 100) {
                    await __scProbe.tap(bound2center(treePath(snap.tree, "/0/0/4/2/0").bounds))
                }
            } else {
                await __scProbe.tap(bound2center(snap.tree.children[0].children[0].children[4].children[this.mode - 1].children[0].bounds))
            }
            await sleep(700);
            await this.timingGauge();
            await sleep(2000);
        },
        timingGauge() {
            return new Promise((resolve, reject) => {
                const cb = () => {
                    try {
                        const snap = __scProbe.snapshotWithTree()
                        const gaugePos = snap.images.find(e => e.file === "timing_gauge_slider.png").center.x
                        const perfect = treePath(snap.tree, snap.images.find(e => e.file === "gauge_perfect.png").path).children[0].bounds

                        if ((((perfect.x + perfect.width) - gaugePos) < 15) && (((perfect.x + perfect.width) - gaugePos) > 0)) {
                            __scProbe.tap({ x: 100, y: 100 });
                            resolve();
                        } else {
                            requestAnimationFrame(cb);
                        }
                    } catch (_) {
                        resolve();
                    }
                }
                requestAnimationFrame(cb);
            })
        },
        /**
         * 思い出アピール ルーレットの目押し。timingGauge と同じ形。
         * 画面中央 (選択フレームの中心) に good パネルが来た瞬間に
         * 中央を1回タップする。ルーレットが出ていない / 終わった
         * 場合はタップせずに終わる。
         * @returns {Promise<boolean>} タップしたら true
         */
        memoryRoulette() {
            return new Promise((resolve) => {
                const cb = () => {
                    try {
                        const snap = __scProbe.snapshot()
                        const panels = snap.images.filter(e => e.file.includes("memory_roulette_"))
                        if (panels.length === 0) {
                            resolve(false);
                            return;
                        }
                        const cx = snap.coordinate.logical.width / 2
                        const cy = snap.coordinate.logical.height / 2
                        const center = panels.find(e =>
                            e.bounds.x <= cx && cx < e.bounds.x + e.bounds.width &&
                            e.bounds.y <= cy && cy < e.bounds.y + e.bounds.height)
                        if (center && center.file.includes("memory_roulette_good")) {
                            __scProbe.tap({ x: cx, y: cy });
                            resolve(true);
                        } else {
                            requestAnimationFrame(cb);
                        }
                    } catch (_) {
                        resolve(false);
                    }
                }
                requestAnimationFrame(cb);
            })
        }
    }
    window.__battleUtil = battleUtil;

    function probe() {
        var p = window.__scProbe;
        return (p && typeof p.snapshot === 'function' &&
            typeof p.tap === 'function') ? p : null;
    }

    // ------------------------------------------------------------ メインループ
    // pollMs ごとに呼ばれる。引数 snap は __scProbe.snapshotWithTree() の結果:
    //   snap.buttons / snap.candidates  {name, id, path, labels, texture, center, bounds}
    //   snap.texts                      {text, path, center, bounds}
    //   snap.images                     {file, key, path, center, bounds}
    //   snap.coordinate.logical         {width, height} 論理座標系
    //   snap.tree                       シリアライズ済みツリー (ルートノード)。
    //                                   各ノードは {path, ctor, name?, text?,
    //                                   texture?, events?, bounds?, global?,
    //                                   visible?, children?} を持つ
    // 押すときは __scProbe.tap(ボタン名 or {x, y}) が Promise を返す。
    /**
     * 
     * @param {ScSnapshotWithTree} snap 
     */
    function tick(snap) {
        battleUtil.run1turn(snap);
    }

    function loop() {
        if (!S.running || S.busy) return;
        S.busy = true;
        try {
            var p = probe();
            if (!p) { stop('__scProbe が見つからない'); return; }
            if ((now() - S.startedAt) / 60000 >= config.maxMinutes) {
                stop('時間上限 ' + config.maxMinutes + '分'); return;
            }
            var snap = null;
            try {
                // ツリー付きで取る (古いプローブでは snapshot() にフォールバック)
                snap = typeof p.snapshotWithTree === 'function'
                    ? p.snapshotWithTree() : p.snapshot();
            } catch (e) { /* 遷移中は次 tick で */ }
            if (!snap) return;
            S.ticks++;
            tick(snap);
        } finally {
            S.busy = false;
            renderBadge();
        }
    }

    // ------------------------------------------------------------ 開始 / 停止
    function start(opts) {
        if (S.running) { blog('既に実行中です'); return status(); }
        if (opts) {
            Object.keys(opts).forEach(function (k) {
                if (k in config) config[k] = opts[k];
            });
        }
        if (!probe()) {
            blog('エラー: __scProbe が見つかりません。プローブを先に入れてください');
            return status();
        }
        S.running = true;
        S.startedAt = now();
        S.ticks = 0;
        S.stopReason = null;
        S.timer = setInterval(loop, config.pollMs);
        blog('開始 (雛形: 戦略は tick() に書いてください)');
        renderBadge();
        return status();
    }
    function stop(reason) {
        if (!S.running) return status();
        S.running = false;
        if (S.timer) { clearInterval(S.timer); S.timer = null; }
        S.stopReason = reason || '手動停止';
        blog('停止: ' + S.stopReason + ' (ticks ' + S.ticks + ')');
        renderBadge();
        return status();
    }
    function status() {
        return {
            version: VERSION,
            running: S.running,
            ticks: S.ticks,
            elapsedMin: S.startedAt
                ? Math.round((now() - S.startedAt) / 600) / 100 : 0,
            stopReason: S.stopReason,
            config: Object.assign({}, config),
            log: S.log.slice(-20),
        };
    }

    // ------------------------------------------------------------ バッジ UI
    var badge = null;
    function renderBadge() {
        try {
            if (!badge) {
                if (!document.body) return;
                badge = document.createElement('div');
                badge.id = 'sc-battle-badge';
                badge.style.cssText =
                    'position:fixed;left:8px;bottom:8px;z-index:99999;cursor:pointer;' +
                    'background:rgba(20,20,30,.85);color:#eee;border:1px solid #556;' +
                    'border-radius:6px;padding:4px 8px;font:11px monospace';
                badge.addEventListener('click', function () {
                    if (S.running) stop('バッジから停止');
                });
                document.body.appendChild(badge);
            }
            badge.textContent = '⚔ scBattle ' +
                (S.running ? '実行中 ticks=' + S.ticks : '停止') +
                (S.running ? ' (クリックで停止)' : ' (__scBattle.start())');
        } catch (e) { /* バッジは無くても動く */ }
    }
    document.addEventListener('keydown', function (ev) {
        if (ev.key === 'Escape' && S.running) { stop('Esc'); return; }
        if (ev.altKey && ev.shiftKey &&
            (ev.key === 'B' || ev.key === 'b')) {
            if (S.running) stop('Alt+Shift+B'); else start();
        }
    });

    window.__scBattle = {
        version: VERSION,
        config: config,
        start: start,
        stop: stop,
        status: status,
    };
    renderBadge();
    try {
        console.log('[sc-battle] template loaded v' + VERSION +
            ' — __scBattle.start() で開始');
        if (!probe()) {
            blog("probeが見つかりません")
        } else {

        }
    } catch (e) { /* noop */ }
})();
