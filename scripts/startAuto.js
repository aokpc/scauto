/// <reference path="../sc-probe.d.ts" />
/// <reference path="../sc-auto.d.ts" />
/// <reference path="../sc-wing.d.ts" />
/// <reference path="../sc-tools.d.ts" />
/**
 * @param {ScToolContext} ctx
 * @returns {Promise<ScClaimAllResult>}
 */
function startAuto(ctx) {
	const args = (ctx && ctx.args) || {};
	const wing = (typeof __scWing !== 'undefined') ? __scWing : undefined;
	if (!args.start) {
		if (wing) wing.stop();
		__scAuto.stop();
		return { stop: "start=false" };
	}

	const vovida3 = ["vocal", "dance", "visual"]
	if (!vovida3.includes(args.produce_mode)) {
		return { err: "produce_mode <- wrong" }
	}

	// プロデュース実行本体は sc-wing 側 (config も分離)。
	// sc-auto 側はコミュ送り・バトル開始/終了のために mode と maxMinutes だけ合わせる
	__scAuto.config.maxMinutes = args.maxMinutes;
	__scAuto.config.mode = vovida3.indexOf(args.produce_mode) + 1;

	if (wing) {
		wing.config.maxMinutes = args.maxMinutes;
		wing.config.trueEnd = args.produce_trueEnd;
		wing.config.mode = vovida3.indexOf(args.produce_mode) + 1;
		if (args.produce_enable) wing.start(); else wing.stop();
	}

	__scAuto.start();

	return __scAuto.config
}
startAuto.args = {
	start: "bool[true]",
	maxMinutes: 'number[30,slider,10,10,300]',
	produce_enable: "bool[false]",
	produce_trueEnd: "bool[false]",
	produce_mode: 'string[vocal,select,vocal,dance,visual]',
};
