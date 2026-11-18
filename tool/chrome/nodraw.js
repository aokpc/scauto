// 描画スキップ用 init script: 実 WebGL context のまま draw 系メソッドだけを no-op 化する。
// window.__noDraw が true の間、drawElements/drawArrays/clear 等の「毎フレーム」系だけを即 return する。
// テクスチャアップロード (texImage2D 等) は実処理のまま残す: 一度きりのコストで、
// スキップするとテクスチャが空のまま固定され、描画再開してもそのシーンが真っ黒になるため。
// シーングラフ・状態管理は本物が動くので __scProbe の回収には影響しない。
// スクショが必要な時だけ __noDraw=false にすると次のフレームから通常描画に戻る。
(() => {
  if (window.__noDrawInstalled) return;
  window.__noDrawInstalled = true;
  window.__noDraw = true;
  window.__drawSkipped = 0;
  const protos = [
    window.WebGLRenderingContext && WebGLRenderingContext.prototype,
    window.WebGL2RenderingContext && WebGL2RenderingContext.prototype,
  ].filter(Boolean);
  const fns = [
    'drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced',
    'drawRangeElements', 'clear',
  ];
  for (const p of protos) {
    for (const name of fns) {
      if (typeof p[name] !== 'function' || p[name].__nodraw) continue;
      const orig = p[name];
      const wrapped = function (...args) {
        if (window.__noDraw) { window.__drawSkipped++; return; }
        return orig.apply(this, args);
      };
      wrapped.__nodraw = true;
      p[name] = wrapped;
    }
  }
})();
