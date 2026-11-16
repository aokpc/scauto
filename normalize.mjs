// Phase 1 正規化: プローブのレポート JSON を「シーンのスナップショット」に変換する。
// 使い方: node normalize.mjs <report.json> [snapshot.json]
// ゲームには接続しない。レポート JSON だけを入力にするオフライン処理。
//
// 実機レポート (2026-11-13, /home) から分かった識別規則を実装する:
//   1. ノードの name が最も強い識別子 (fullScreenButton, shopButton など意味のある名前)
//   2. 次にサブツリー内のテキスト (ボタン上のラベルや近傍の表示)
//   3. テクスチャは frame 名 (drawer_btn_default_logo.png 等) か
//      アトラス名+frame矩形 (images/ui/my_page/parts.json_image @x,y,w,h) で識別。
//      ベース画像の /assets/<sha256> URL は内容アドレスで意味を持たないので捨てる
//   4. ctor 名は minify で意味を失っている (e / t / P) ので使わない。
//      形状 (text を持つ / texture を持つ / children を持つ) で分類する
//   5. 標準の入力・ライフサイクル以外のイベント名は意味を持つ
//      (gasha / produce / mission など、メニューの遷移先そのもの)
import { readFileSync, writeFileSync } from 'node:fs';

const STANDARD_EVENTS = new Set([
  'touchstart', 'touchmove', 'touchend', 'touchendoutside', 'tap', 'click',
  'mousedown', 'mousemove', 'mouseup', 'mouseover', 'mouseout',
  'pointerdown', 'pointermove', 'pointerup', 'pointertap',
  'longPress', 'longPressAndFlick', 'removed', 'added',
  'enter', 'exit', 'endUpdate', 'endText',
]);

function centerOf(b) {
  if (!b) return null;
  return { x: Math.round((b.x + b.width / 2) * 10) / 10, y: Math.round((b.y + b.height / 2) * 10) / 10 };
}
function texKey(tex) {
  if (!tex) return null;
  const ids = (tex.textureCacheIds || []).filter((id) => !id.startsWith('/assets/'));
  const frame = tex.frame ? `${tex.frame.x},${tex.frame.y},${tex.frame.width}x${tex.frame.height}` : null;
  const base = tex.base && tex.base.textureCacheIds ? tex.base.textureCacheIds[0] : null;
  const main = ids[0] || base || null;
  if (!main) return null;
  return frame ? `${main}@${frame}` : main;
}

export function normalize(report) {
  const stage = report.stages && report.stages[0];
  if (!stage) throw new Error('report.stages[0] がありません (stage 未捕捉のレポート)');
  const tree = stage.tree;

  const texts = [];
  const images = [];
  const raw = [];
  const excluded = [];
  const semanticEvents = [];

  // ライブ版 imageFileOfInfo と同一: フレーム名を画像ファイル名とする
  function imageFile(info) {
    if (!info) return null;
    const ids = info.textureCacheIds || [];
    for (const id of ids) {
      if (/\.(png|jpe?g|webp)$/i.test(id)) return id;
    }
    return ids[0] || info.label || null;
  }

  // サブツリー内のテキストを集める (ボタンラベル付け用)
  function subtreeTexts(node, acc) {
    if (node.text) acc.push(node.text);
    (node.children || []).forEach((c) => subtreeTexts(c, acc));
    return acc;
  }

  // v0.4.1 と同じ2段検出: strong (tap/pointertap/click) + 名前あり → buttons、
  // それ以外のタップ系 (touchend/select/decide/press, interactive) や無名 → candidates
  const TAP_STRONG = new Set(['tap', 'pointertap', 'click']);
  const TAP_WEAK = new Set(['touchend', 'select', 'decide', 'press', 'push']);

  function walk(node, ancestorsVisible) {
    const visible = ancestorsVisible && node.visible !== false && node.renderable !== false;
    const events = node.events || [];
    const semantic = events.filter((e) => !STANDARD_EVENTS.has(e));

    if (visible && node.text) {
      texts.push({
        text: node.text, path: node.path,
        center: centerOf(node.bounds), bounds: node.bounds || null,
      });
    }
    if (visible && node.texture) {
      const file = imageFile(node.texture);
      if (file) {
        images.push({
          file, key: texKey(node.texture), path: node.path,
          center: centerOf(node.bounds), bounds: node.bounds || null,
        });
      }
    }
    if (semantic.length) {
      semanticEvents.push({ path: node.path, name: node.name || null, events: semantic });
    }
    const strong = events.some((e) => TAP_STRONG.has(e));
    const weak = events.some((e) => TAP_WEAK.has(e)) || node.interactive === true;
    if (strong || weak) {
      const entry = {
        name: node.name || null, path: node.path,
        center: centerOf(node.bounds), bounds: node.bounds || null,
        labels: subtreeTexts(node, []), texture: texKey(node.texture),
        tier: strong ? 'strong' : 'weak',
      };
      if (!visible) {
        if (excluded.length < 20) excluded.push({ path: node.path, name: entry.name, events, reason: 'invisible-chain' });
      } else if (!node.bounds || !(node.bounds.width > 0)) {
        if (excluded.length < 20) excluded.push({ path: node.path, name: entry.name, events, reason: 'zero-bounds' });
      } else {
        raw.push(entry);
      }
    }
    (node.children || []).forEach((c) => walk(c, visible));
  }
  walk(tree, true);

  // 画面遷移のキー: URL パス。前回 /tutorial・今回 /home と変わった実績あり
  const url = new URL(report.probe.href);
  const mainCanvas = (report.canvases || []).find((c) => c.inDom) || null;

  // v0.5.1 後処理 (ライブ版と同一): 全面キャッチャ分離 / 重複 dedupe /
  // 無名 strong の buttons 昇格 + id 付与
  const sceneArea = (mainCanvas ? mainCanvas.width : 1136) * (mainCanvas ? mainCanvas.height : 640);
  const backgrounds = [];
  const rest = [];
  for (const e of raw) {
    if (e.bounds.width * e.bounds.height >= sceneArea * 0.7) {
      backgrounds.push({ name: e.name, path: e.path, bounds: e.bounds, tier: e.tier });
    } else { rest.push(e); }
  }
  rest.sort((a, b) =>
    ((b.name ? 1 : 0) - (a.name ? 1 : 0)) ||
    ((b.tier === 'strong' ? 1 : 0) - (a.tier === 'strong' ? 1 : 0)) ||
    (a.path.split('/').length - b.path.split('/').length));
  const kept = [];
  let dupes = 0;
  for (const e of rest) {
    const dup = kept.some((k) =>
      Math.abs(k.center.x - e.center.x) <= 3 &&
      Math.abs(k.center.y - e.center.y) <= 3 &&
      Math.abs(k.bounds.width - e.bounds.width) <= Math.max(4, e.bounds.width * 0.15));
    if (dup) { dupes++; } else { kept.push(e); }
  }
  for (const e of kept) {
    e.id = e.name || (e.texture ? `tex:${e.texture.split('@')[0]}` : `path:${e.path}`);
  }
  const buttons = kept.filter((e) => e.tier === 'strong');
  const candidates = kept.filter((e) => e.tier === 'weak');
  const tappableUnnamed = candidates.length;

  return {
    scene: {
      path: url.pathname, href: report.probe.href, capturedAt: report.probe.generatedAt,
      rootChildren: (tree.children || []).length,
      // レイヤー名はシーンルートの子 (コンテンツ) の子にある (bg / uiLayer / 各種ポップ)
      layers: (() => {
        const sceneRoot = (tree.children || [])[0];
        if (!sceneRoot) return [];
        const content = (sceneRoot.children || [])
          .slice().sort((a, b) => (b.children || []).length - (a.children || []).length)[0];
        return content ? (content.children || []).map((c) => c.name).filter(Boolean) : [];
      })(),
    },
    coordinate: mainCanvas ? {
      // stage 論理座標 = canvas 内部ピクセル (1136x640)。CSS ピクセルへの変換係数
      logical: { width: mainCanvas.width, height: mainCanvas.height },
      cssRect: mainCanvas.rect,
      toClient: {
        scaleX: mainCanvas.rect.width / mainCanvas.width,
        scaleY: mainCanvas.rect.height / mainCanvas.height,
        offsetX: mainCanvas.rect.x, offsetY: mainCanvas.rect.y,
        formula: 'clientX = offsetX + logicalX * scaleX',
      },
    } : null,
    texts,
    images,
    buttons,
    candidates,
    backgrounds,
    dupes,
    excluded,
    tappableUnnamed,
    semanticEvents,
    textures: (report.q4_textures && report.q4_textures[0]) || null,
    counts: {
      nodes: stage.stats.nodes, texts: texts.length, images: images.length,
      buttons: buttons.length, candidates: candidates.length,
      backgrounds: backgrounds.length,
      semanticEventNodes: semanticEvents.length,
    },
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [, , input, output] = process.argv;
  if (!input) { console.error('usage: node normalize.mjs <report.json> [snapshot.json]'); process.exit(1); }
  const report = JSON.parse(readFileSync(input, 'utf8'));
  const snapshot = normalize(report);
  const dest = output || input.replace(/\.json$/, '') + '.snapshot.json';
  writeFileSync(dest, JSON.stringify(snapshot, null, 2));
  console.log('scene:', snapshot.scene.path, '| layers:', snapshot.scene.layers.join(', '));
  console.log('texts:', snapshot.counts.texts, '| buttons:', snapshot.counts.buttons,
    '| tappableUnnamed:', snapshot.tappableUnnamed, '| semanticEventNodes:', snapshot.counts.semanticEventNodes);
  console.log('buttons:', snapshot.buttons.map((b) => b.id).join(', '));
  console.log('written:', dest);
}
