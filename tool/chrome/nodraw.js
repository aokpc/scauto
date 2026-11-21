// 描画スキップ用 init script: 実 WebGL context のまま draw 系メソッドだけを no-op 化する。
// window.__noDraw が true の間、「画面 (デフォルトフレームバッファ) への」
// drawElements/drawArrays/clear 等だけを即 return する。
// テクスチャへの描画 (RenderTexture がバインドされている間) は実処理のまま残す:
// コンサートのアイドル spine は画面外でテクスチャへ事前描画されキャッシュされる
// (実測: _spine はツリー外で、表示は RenderTexture のスプライト)。
// これを止めると空のテクスチャがキャッシュされ、描画を戻しても二度と表示されない。
// テクスチャアップロード (texImage2D 等) も実処理のまま:
// スキップするとテクスチャが空のまま固定され、描画再開してもそのシーンが真っ黒になるため。
// シーングラフ・状態管理は本物が動くので __scProbe の回収には影響しない。
// スクショが必要な時だけ __noDraw=false にすると次のフレームから通常描画に戻る。
(() => {
  if (window.__noDrawInstalled) return;
  window.__noDrawInstalled = true;
  window.__noDraw = true;
  window.__drawSkipped = 0;
  window.__drawToTex = 0;
  const protos = [
    window.WebGLRenderingContext && WebGLRenderingContext.prototype,
    window.WebGL2RenderingContext && WebGL2RenderingContext.prototype,
  ].filter(Boolean);
  const drawFns = [
    'drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced',
    'drawRangeElements', 'clear',
  ];
  for (const p of protos) {
    // 現在バインド中のフレームバッファを context ごとに追跡する。
    // null = 画面、それ以外 = RenderTexture への描画パス。
    if (typeof p.bindFramebuffer === 'function' && !p.bindFramebuffer.__nodraw) {
      const origBind = p.bindFramebuffer;
      const wrappedBind = function (target, framebuffer) {
        // FRAMEBUFFER (0x8D40) / DRAW_FRAMEBUFFER (0x8CA9) のときだけ追跡する
        if (target === 0x8D40 || target === 0x8CA9) this.__ndFb = framebuffer;
        return origBind.apply(this, arguments);
      };
      wrappedBind.__nodraw = true;
      p.bindFramebuffer = wrappedBind;
    }
    for (const name of drawFns) {
      if (typeof p[name] !== 'function' || p[name].__nodraw) continue;
      const orig = p[name];
      const wrapped = function (...args) {
        if (window.__noDraw && !this.__ndFb) { window.__drawSkipped++; return; }
        if (window.__noDraw) window.__drawToTex++;
        return orig.apply(this, args);
      };
      wrapped.__nodraw = true;
      p[name] = wrapped;
    }
  }
})();
