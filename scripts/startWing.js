/// <reference path="../sc-probe.d.ts" />
/// <reference path="../sc-wing.d.ts" />
/// <reference path="../sc-tools.d.ts" />
/**
 * W.I.N.G. プロデュース実行本体 (sc-wing) を起動する。startAuto から分離した。
 * config (mode / trueEnd / maxMinutes) は sc-wing 側で持つ。
 * wing.start() は ensureAuto で sc-auto も連動起動する (制限時間は wing 側に追随)。
 * @param {ScToolContext} ctx
 * @returns {Promise<ScClaimAllResult>}
 */
function startWing(ctx) {
	const args = (ctx && ctx.args) || {};
	const wing = (typeof __scWing !== 'undefined') ? __scWing : undefined;
	if (!wing) return { err: "__scWing がありません" };
	if (!args.start) {
		wing.stop();
		return { stop: "start=false" };
	}

	const vovida3 = ["vocal", "dance", "visual"]
	if (!vovida3.includes(args.produce_mode)) {
		return { err: "produce_mode <- wrong" }
	}

	wing.config.maxMinutes = args.maxMinutes;
	wing.config.trueEnd = args.produce_trueEnd;
	wing.config.mode = vovida3.indexOf(args.produce_mode) + 1;
	wing.start();

	return wing.config
}
startWing.args = {
	start: "bool[true]",
	maxMinutes: 'number[30,slider,10,10,300]',
	produce_trueEnd: "bool[false]",
	produce_mode: 'string[vocal,select,vocal,dance,visual]',
};
