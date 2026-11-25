/// <reference path="../sc-probe.d.ts" />
/// <reference path="../sc-auto.d.ts" />
/// <reference path="../sc-tools.d.ts" />
/**
 * sc-auto (コミュ送り・バトル開始/終了) だけを起動する。
 * プロデュース実行本体 (sc-wing) の起動は startWing に分離した。
 * @param {ScToolContext} ctx
 * @returns {Promise<ScClaimAllResult>}
 */
function startAuto(ctx) {
	const args = (ctx && ctx.args) || {};
	if (!args.start) {
		__scAuto.stop();
		return { stop: "start=false" };
	}

	__scAuto.config.maxMinutes = args.maxMinutes;
	__scAuto.start();

	return __scAuto.config
}
startAuto.args = {
	start: "bool[true]",
	maxMinutes: 'number[30,slider,10,10,300]',
};
