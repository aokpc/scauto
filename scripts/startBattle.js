/// <reference path="../sc-probe.d.ts" />
/// <reference path="../sc-battle.d.ts" />
/// <reference path="../sc-tools.d.ts" />
/**
 * @param {ScToolContext} ctx
 * @returns {Promise<ScClaimAllResult>}
 */
function startBattle(ctx) {
    if (!ctx.args.start) {
        __scBattle.stop();
        return { stop: "start=false" };
    }
    __scBattle.config.gamemode = ctx.args.gamemode === "produce" ? 0 : 1;
    __scBattle.config.plan = ctx.args.plan;

    __scBattle.start();

    return __scBattle.config
}
startBattle.args = {
    start: "bool[true]",
    gamemode: "string[produce,select,produce,fes]",
    plan: "string[auto,select,auto,trend1]"
};