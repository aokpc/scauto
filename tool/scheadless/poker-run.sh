#!/bin/bash
cd ~/workspace/shinycolors-probe/tool/scheadless || exit 1
export no_proxy=127.0.0.1,localhost
unset http_proxy https_proxy HTTP_PROXY HTTPS_PROXY
node client.mjs stop >/dev/null; sleep 2
node client.mjs start >/dev/null; sleep 5
timeout 20 node client.mjs tap 51 589 >/dev/null; sleep 1
timeout 20 node client.mjs tap 905 26 >/dev/null
timeout 20 node client.mjs eval "location.href='https://shinycolors.enza.fun/283StageProduce'" >/dev/null; sleep 8
timeout 20 node client.mjs cmd '{"cmd":"drawoff"}' >/dev/null; sleep 5
timeout 30 node client.mjs eval '(()=>{__scAuto.config.maxMinutes=300;__scAuto.start();window.__pokerLog=[];window.__pokerResult=null;window.__pokerRun=__scProbe.tools.pokerProduce({args:{mode:1,maxMinutes:240},log:m=>{window.__pokerLog.push(m);console.log(m)}}).then(r=>{window.__pokerResult=r}).catch(e=>{window.__pokerResult={error:String(e&&e.stack||e)}});return __scProbe.snapshot().texts.filter(t=>t.center.x<1136&&t.center.y<640).map(t=>t.text).join(" | ")})()'
