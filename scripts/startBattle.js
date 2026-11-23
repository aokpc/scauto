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
    // 特化 (mode) は battleUtil 側の値で、通常は sc-auto がバトル開始時に
    // 設定する。ツールから直接開始すると既定値 2 (Da) のままになり、
    // plan 'auto' の planTarget が Da 前提で組まれてしまう (流行1位が
    // Vi でも Da 審査員を狙う) ため、ここで必ず設定する
    const modes = { vocal: 1, dance: 2, visual: 3 };
    if (__scBattle.battleUtil && modes[ctx.args.mode]) __scBattle.battleUtil.mode = modes[ctx.args.mode];

    __scBattle.start();

    return __scBattle.config
}
startBattle.args = {
    start: "bool[true]",
    gamemode: "string[produce,select,produce,fes]",
    plan: "string[auto,select,auto,trend1]",
    mode: "string[vocal,select,vocal,dance,visual]"
};