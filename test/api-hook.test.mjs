// shinycolors-api-hook.user.js のテスト。
// webpack ランタイム (チャンク配列 + require.m/e) と Emscripten 工場を模擬し、
// ・チャンク配列の自動発見と require 捕捉
// ・API モジュール特定と暗号モジュール参照の抽出
// ・require.m 上の工場差し替え → Module の encodeRequest/decodeResponse 記録
// ・XHR での HTTP ステータス記録
// を検証する。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SRC = fs.readFileSync(new URL('../shinycolors-api-hook.user.js', import.meta.url), 'utf8');

function makeWorld() {
	class FakeXHR {
		open(method, url) { this.openedWith = [method, url]; }
		send() {}
		addEventListener(name, fn) { (this._ls ||= {})[name] = fn; }
		fire(name) { if (this._ls && this._ls[name]) this._ls[name](); }
	}
	const fakeModule = {
		encodeRequest: (text) => ({ data: () => 0, size: () => String(text).length }),
		decodeResponse: () => '{"status":200,"ok":true}',
		HEAPU8: { buffer: new ArrayBuffer(8) },
	};
	function fakeCryptoModuleDef(module) {
		module.exports = function emscriptenFactory() { return fakeModule; };
	}
	// API モジュール工場のソースには _encryptRequest / x-sessionid と
	// dynamicLoad 形式のチャンク参照が含まれていなければならない
	function fakeApiFactory(e, t, n) {
		const marker = '_encryptRequest x-sessionid';
		const a = n.e(67477).then(n.t.bind(n,62511,23));
		const b = n.e(40570).then(n.t.bind(n,63556,23));
		return [marker, a, b];
	}
	const fakeReq = {
		m: {
			96525: fakeApiFactory,
			62511: fakeCryptoModuleDef,
			63556: fakeCryptoModuleDef,
			42: function unrelated() {},
		},
		e: () => Promise.resolve(),
		t: { bind: () => () => ({}) },
	};
	// webpack チャンク配列の模擬: runtime 要素があれば require を渡して実行する
	const chunkArr = [];
	const rawPush = chunkArr.push.bind(chunkArr);
	chunkArr.push = (...items) => {
		const r = rawPush(...items);
		for (const it of items) {
			if (Array.isArray(it) && typeof it[2] === 'function') it[2](fakeReq);
		}
		return r;
	};

	const sandbox = {
		console,
		setInterval,
		clearInterval,
		setTimeout,
		Promise,
		WeakSet,
		XMLHttpRequest: FakeXHR,
	};
	sandbox.window = sandbox;
	vm.createContext(sandbox);
	return { sandbox, chunkArr, fakeReq, fakeModule, FakeXHR };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('api-hook: チャンク発見→工場差し替え→平文/復号の記録', async () => {
	const { sandbox, chunkArr, fakeReq, fakeModule } = makeWorld();
	vm.runInContext(SRC, sandbox);
	assert.ok(sandbox.__scApi, '__scApi が公開される');
	assert.equal(sandbox.__scApi.state.installed, false);

	// ゲーム側ランタイムがチャンク配列を生やした状況を再現
	sandbox.ybndqvpnnyy3vp = chunkArr;
	await sleep(120);
	const st = sandbox.__scApi.state;
	assert.equal(st.installed, true, 'require 捕捉と API モジュール特定');
	assert.equal(st.apiModule, '96525');
	assert.equal(
		st.cryptoModules.map((p) => p.chunk + ':' + p.module).join(','),
		'67477:62511,40570:63556',
	);
	await sleep(30);
	assert.deepEqual([...st.wrappedFactories].sort(), ['62511', '63556'], '両工場が差し替わる');

	// ゲームが暗号モジュールを初回実行 → exports が Emscripten 工場 (ラップ済み) になる
	const moduleObj = { exports: {} };
	fakeReq.m['63556'](moduleObj, moduleObj.exports, fakeReq);
	assert.equal(typeof moduleObj.exports, 'function');
	const mod = moduleObj.exports({});
	assert.equal(mod, fakeModule);
	assert.equal(mod.__scApiWrapped, true, 'Module がラップされる');

	const before = sandbox.__scApi.entries().length;
	mod.encodeRequest('POST /login HTTP/1.1\r\nContent-Type: application/json\r\n\r\n{"a":1}');
	const out = mod.decodeResponse(0, 0, '');
	assert.equal(out, '{"status":200,"ok":true}', '復号結果は素通し');
	const added = sandbox.__scApi.entries().slice(before);
	assert.equal(added.length, 2);
	assert.equal(added[0].kind, 'request');
	assert.match(added[0].text, /POST \/login HTTP\/1\.1/);
	assert.equal(added[1].kind, 'response');
	assert.equal(added[1].text, '{"status":200,"ok":true}');
});

test('api-hook: XHR で API_ROOT への HTTP エラーを記録する', async () => {
	const { sandbox, FakeXHR } = makeWorld();
	vm.runInContext(SRC, sandbox);
	const xhr = new FakeXHR();
	xhr.open('POST', 'https://api.shinycolors.enza.fun/');
	xhr.send();
	xhr.status = 400;
	xhr.response = new ArrayBuffer(12);
	xhr.fire('loadend');
	const es = sandbox.__scApi.entries();
	assert.equal(es.length, 1);
	assert.equal(es[0].kind, 'http');
	assert.equal(es[0].status, 400);
	assert.equal(es[0].responseBytes, 12);
	assert.equal(sandbox.__scApi.errors().length, 1);

	// 対象外 URL は記録しない
	const xhr2 = new FakeXHR();
	xhr2.open('GET', 'https://example.com/x');
	xhr2.send();
	xhr2.status = 500;
	xhr2.fire('loadend');
	assert.equal(sandbox.__scApi.entries().length, 1);
});
