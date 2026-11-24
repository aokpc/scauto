/// <reference path="../sc-probe.d.ts" />
/// <reference path="../sc-db.d.ts" />
/// <reference path="../sc-auto.d.ts" />
/// <reference path="../sc-step.d.ts" />
/// <reference path="../sc-fes.d.ts" />
/// <reference path="../sc-halo.d.ts" />
// sc-probe.d.ts の利用サンプル兼型検証 (tsc --noEmit で確認する)

__scProbe.contexts = [
  { name: 'home', conditions: [{ button: 'produceButton' }], priority: 10 },
  {
    name: 'idolSelect',
    conditions: [
      { textUnder: ['(render-hook root)/2', 'アイドル'] },
      { textUnder: ['(render-hook root)/2'] },
      { image: 'full_screen_button.png' },
      { text: 'アイドルを選択' },
    ],
    priority: 20,
  },
  { name: 'any', conditions: [], priority: -1 },
];

const ctx: string | null = __scProbe.getContext();
const condOk: boolean = __scProbe.evalConditions([
  { hasContext: 'home' },
  { button: 'pfLoginButton' },
]);
const myConsole: Console = __scProbe.getConsole();
void condOk; void myConsole;
const matched: ScContextDef[] = __scProbe.matchContexts();

__scProbe.tools = {
  hello: (c) => {
    const a = c.args as { who?: string } | undefined;
    c.log('hello ' + (a?.who || ''));
    return Promise.resolve();
  },
};

const flow: ScFlow = [
  { waitContext: 'home' },
  { tap: 'myPageButton path:(render-hook root)/0/0/0/0/1/0/1/0' },
  { tapText: '決定' },
  { tapAt: [568, 320] },
  { tapPath: '(render-hook root)/0/0/9/7/1' },
  { tapImage: 'full_screen_button.png' },
  { waitTextUnder: ['(render-hook root)/2'] },
  { tool: 'hello', args: { who: 'world' } },
  { waitTextUnder: ['(render-hook root)/0/0/12', 'あと1回'] },
  { waitImageUnder: ['(render-hook root)', 'speed_button_3.png'] },
  { waitGone: 'loadingIcon', timeout: 15000 },
  {
    if: { context: 'idolSelect' },
    then: [{ tap: 'decisionButton' }],
    else: [{ log: 'not idolSelect' }],
  },
  { repeat: 3, do: [{ sleep: 500 }, { tap: 'nextButton' }] },
];

async function main(): Promise<void> {
  const dry = await __scProbe.run(flow, { dryRun: true });
  if (dry.status === 'done') {
    const res = await __scProbe.run('noticeDemo', { maxSteps: 50 });
    console.log(res.executed, res.elapsedMs, res.log[0]?.msg);
  }
  const snap = __scProbe.snapshot();
  if (snap) {
    const btn = snap.buttons[0];
    console.log(btn.id, btn.center.x, snap.counts.buttons, snap.scene.path);
  }
  const snapT = __scProbe.snapshotWithTree();
  if (snapT) {
    const rootCtor: string = snapT.tree.ctor;
    const firstChild: ScTreeNode | undefined = snapT.tree.children?.[0];
    console.log(rootCtor, firstChild?.path, firstChild?.texture?.textureCacheIds);
  }
  const texts: string[] = __scProbe.textsUnder('(render-hook root)/0/0/12');
  const imgs = __scProbe.imagesUnderDetailed('(render-hook root)');
  console.log(texts.length, imgs[0]?.file, ctx, matched.length);
  const rep = await __scProbe.tap('okButton', { seq: 'pointer', wait: 300 });
  console.log(rep.changed, rep.client);
  const tree = await __scProbe.watchTree('(render-hook root)/0/0/12', 3);
  console.log(tree.moved[0]?.rangeX);
  __scProbe.flows.myFlow = flow;
  __scTime.freeze();
  __scTime.setSpeed(0.1);
  const fs = __scTime.state();
  console.log(fs.frozen, fs.virtualTimeMs);
}

// 型が効いていることの確認 (以下はコンパイルエラーになるのが正しい)
// @ts-expect-error 未知のステップキーは弾かれる
const badStep: ScStep = { fly: 'x' };
// @ts-expect-error tap は文字列でなければならない
const badTap: ScStep = { tap: 123 };
// @ts-expect-error conditions は ScCondition の配列
__scProbe.setContexts([{ name: 'x', conditions: [{ unknown: 1 }] }]);

void main;

// ---- sc-auto.d.ts の利用サンプル ----
const autoStatus: ScAutoStatus = __scAuto.status();
const pst: ScProduceState = __scWing.produceState();
const fansLeft: number | null = pst.fansToQuota;
const panelState: 'acquired' | 'ready' | 'blocked' | undefined =
  pst.skillBoard?.panels[0]?.state;
__scWing.config.auditionPlan = [{ season: 3, week: 1 }];
const tree: ScSkillTree | null = __scWing.produce.skillTree;
const snapForPromise = __scProbe.snapshot();
const weeks: number | null = snapForPromise
  ? __scWing.produce.promiseWeeksAhead(snapForPromise)
  : null;
const forgetRows: ScForgetRow[] | null = snapForPromise
  ? __scWing.produce.forgetSkillRows(snapForPromise)
  : null;
// ---- sc-step.d.ts の利用サンプル ----
const stepStatus: ScStepStatus = __scStep.status();
const sst: ScStepSnapshotState = __scStep.stepState();
const stepRate: number | null = sst.audition ? sst.audition.successRate : null;
__scStep.config.mode = 2;
void stepStatus; void stepRate;

// ---- sc-fes.d.ts の利用サンプル ----
const fesStatus: ScFesStatus = __scFes.status();
const fst: ScFesSnapshotState = __scFes.fesState();
const fesTickets: number | null = fst.tickets;
__scFes.config.difficulty = 'hard';
__scFes.start({ difficulty: 'hard', maxLoops: 5 });
void fesStatus; void fesTickets;

// ---- sc-halo.d.ts の利用サンプル ----
const haloStatus: ScHaloStatus = __scHalo.status();
const hst: ScHaloSnapshotState = __scHalo.haloState();
const haloAdvice: number[] | null = hst.advice;
const haloRate: number | null = hst.audition ? hst.audition.successRate : null;
__scHalo.config.mode = 2;
__scHalo.start({ mode: 2, maxMinutes: 240 });
void haloStatus; void haloAdvice; void haloRate;

void autoStatus; void fansLeft; void panelState; void tree; void weeks;
void forgetRows;
// @ts-expect-error finals は 'semifinal' | 'final' | null
const badFinals: ScProduceState['finals'] = 'quarterfinal';
void badFinals;
