// memoryRoulette — 思い出アピール ルーレットの目押しヘルパー
//
// battleUtil.timingGauge() と同じ形 (Promise + requestAnimationFrame
// ポーリング) で作ってある。やることは1つだけ:
//   ルーレットのパネル列を見て、画面中央 (選択フレームの中心) に
//   good パネルが来た瞬間に中央を1回タップする。
// ルーレットが出ていない / 終わった場合はタップせずに終わる。
//
// 使い方:
//   1. sc-battle.js の battleUtil に組み込む場合:
//      この関数を battleUtil より前に置き、battleUtil の中に
//        memoryRoulette: memoryRoulette,
//      を足す。呼び出しは skill() などから
//        await this.memoryRoulette();
//   2. 単体テスト: このファイルをコンソールに貼ると
//      window.__memoryRoulette でも呼べる:
//        await __memoryRoulette();   // → true: タップした / false: しなかった
//
// 前提: __scProbe (shinycolors-pixi-probe) が入っていること。
// パネルの実測値 (2026-11-14 のスナップショットより):
//   パネル 234×178 が横一列、y=231。選択フレームは固定で中心 x=568
//   (= 画面中央)。ストリップは左へ約1386px/s で流れる。
'use strict';

function memoryRoulette() {
    return new Promise((resolve) => {
        const cb = () => {
            try {
                const snap = __scProbe.snapshot();
                const panels = snap.images.filter(
                    e => e.file.includes('memory_roulette_'));
                if (panels.length === 0) {
                    // ルーレットが出ていない / もう終わった
                    resolve(false);
                    return;
                }
                const cx = snap.coordinate.logical.width / 2;
                const cy = snap.coordinate.logical.height / 2;
                const center = panels.find(e =>
                    e.bounds.x <= cx && cx < e.bounds.x + e.bounds.width &&
                    e.bounds.y <= cy && cy < e.bounds.y + e.bounds.height);
                if (center && center.file.includes('memory_roulette_good')) {
                    __scProbe.tap({ x: cx, y: cy });
                    resolve(true);
                    return;
                }
                requestAnimationFrame(cb);
            } catch (_) {
                resolve(false);
            }
        };
        requestAnimationFrame(cb);
    });
}

if (typeof window !== 'undefined') {
    window.__memoryRoulette = memoryRoulette;
}
