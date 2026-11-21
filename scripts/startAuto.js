/// <reference path="../sc-probe.d.ts" />
/// <reference path="../sc-auto.d.ts" />
/// <reference path="../sc-tools.d.ts" />
/**
 * @param {ScToolContext} ctx
 * @returns {Promise<ScClaimAllResult>}
 */
function startAuto(ctx) {
	if (!ctx.args.start) {
		__scAuto.stop();
		return { stop: "start=false" };
	}

	const vovida3 = ["vocal", "dance", "visual"]
	if (!vovida3.includes(ctx.args.produce_mode)) {
		return { err: "produce_mode <- wrong" }
	}

	__scAuto.config.maxMinutes = ctx.args.maxMinutes;
	__scAuto.config.produce = ctx.args.produce_enable;
	__scAuto.config.trueEnd = ctx.args.produce_trueEnd;
	__scAuto.config.mode = vovida3.indexOf(ctx.args.produce_mode) + 1;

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