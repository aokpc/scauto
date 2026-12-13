#!/bin/bash
cd ~/workspace/shinycolors-probe/tool/scheadless || exit 1
export no_proxy=127.0.0.1,localhost
unset http_proxy https_proxy HTTP_PROXY HTTPS_PROXY
sleep ${1:-50}
timeout 30 node client.mjs eval '(()=>({log:(window.__pokerLog||[]).slice(-14),result:window.__pokerResult,auto:__scAuto.status().running,texts:__scProbe.snapshot().texts.filter(t=>t.center.x<1136&&t.center.y<640).map(t=>t.text).join(" | ")}))()'
