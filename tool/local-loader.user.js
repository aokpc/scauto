// ==UserScript==
// @name         local loader
// @match        https://shinycolors.enza.fun/*
// @connect 127.0.0.1
// @grant        GM_xmlhttpRequest
// ==/UserScript==
(function () {
    const JSFILES = [
        "shinycolors-tools.user.js", "shinycolors-battle.user.js", "shinycolors-auto.user.js",
        "shinycolors-wing.user.js", "shinycolors-step.user.js", "shinycolors-hlui.user.js", "shinycolors-halo.user.js", "shinycolors-fes.user.js"
    ];
    const LOCAL = 'http://127.0.0.1:8123/';
    const T = '?t=' + Date.now();
    const GMXHRPGT = (url) => { // GM_xmlhttpRequest,Promise,GET,text
        return new Promise((resolve, reject) => {
            GM_xmlhttpRequest({
                method: 'GET',
                url,
                onload: (res) => { resolve(res.responseText); },
            });
        })
    }
    const i = setInterval(() => {
        if (typeof __scProbe === "undefined") return;
        var window = unsafeWindow;
        (async () => {
            for (const JSFILE of JSFILES) {
                eval(await GMXHRPGT(LOCAL + JSFILE + T));
            }
        })();
        clearInterval(i);
    }, 1000)
})()