import fs from 'node:fs';
const jsonPath = new URL('./events.json', import.meta.url);
const jsPath = new URL('../../shinycolors-db.user.js', import.meta.url);
/**
 * @type {{ type: string, choices: any }[]}
 */
const _data = JSON.parse(fs.readFileSync(jsonPath, 'utf8')).cards.map(e => Object.values(e.events)).flat(2).map((e) => {
    return { type: e.type, choices: e.choices }
});
/**
 * @type {{ type: string, choices: any }[]}
 */
const data = [];
_data.forEach(e =>
    data.find(f => {
        f.choices[0].text === e.choices[0].text &&
        f.choices[1].text === e.choices[1].text &&
        f.choices[2].text === e.choices[2].text
    }) || data.push(e)
);


fs.writeFileSync(
    jsPath,
    `// ==UserScript==
// @name         sc-auto (ShinyColors auto battle via __scProbe,__scBattle) [template]
// @namespace    local.sc-auto
// @version      0.1.0
// @description  __scProbe を使ってシャニマスをauto操作
// @match        https://shinycolors.enza.fun/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function () {
  'use strict';
  window.__scDB = {};
  window.__scDB.events = ${JSON.stringify(data)};
})();`
    , "utf8")