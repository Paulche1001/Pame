// Optional real-browser regression run, using Chromium's built-in DevTools API.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const net = require("node:net");
const { createRequire } = require("node:module");
const { pathToFileURL } = require("node:url");
const { createGameServer } = require("../backend/src/server");
const frontendRequire = createRequire(path.resolve(__dirname, "../frontend/package.json"));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  const browserPath = [process.env.BROWSER_BIN,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/chromium", "/usr/bin/google-chrome",
  ].find(p => p && fs.existsSync(p));
  if (!browserPath) throw Error("Chrome/Edge nicht gefunden. BROWSER_BIN setzen.");
  const artifacts = path.resolve(__dirname, "../.test-artifacts");
  const profile = path.join(artifacts, `browser-profile-${Date.now()}`);
  fs.mkdirSync(profile, { recursive: true });
  const game = createGameServer();
  let vite, browser, ws;
  const errors = [];
  const guests = [];
  try {
    await new Promise(resolve => game.server.listen(0, "127.0.0.1", resolve));
    process.env.VITE_SERVER_URL = `http://127.0.0.1:${game.server.address().port}`;
    const { createServer } = await import(pathToFileURL(frontendRequire.resolve("vite")).href);
    const { default: react } = await import(pathToFileURL(frontendRequire.resolve("@vitejs/plugin-react")).href);
    // Vite interprets port 0 as its default port, which may already run the user's app.
    const probe = net.createServer();
    await new Promise((resolve, reject) => { probe.once("error", reject); probe.listen(0, "127.0.0.1", resolve); });
    const frontendPort = probe.address().port;
    await new Promise(resolve => probe.close(resolve));
    vite = await createServer({ root: path.resolve(__dirname, "../frontend"), configFile: false, plugins: [react()], server: { host: "127.0.0.1", port: frontendPort, strictPort: true, hmr: false, ws: false } });
    await vite.listen();
    const url = `http://127.0.0.1:${vite.httpServer.address().port}`;
    console.log("Browser smoke: starting isolated local browser.");
    browser = spawn(browserPath, ["--headless=new", "--no-sandbox", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { windowsHide: true, stdio: "ignore" });
    const activePort = path.join(profile, "DevToolsActivePort");
    for (let i = 0; !fs.existsSync(activePort) && i < 150; i++) await pause(100);
    if (!fs.existsSync(activePort)) throw Error("Browser konnte nicht gestartet werden.");
    const [port, endpoint] = fs.readFileSync(activePort, "utf8").trim().split(/\r?\n/);
    ws = new WebSocket(`ws://127.0.0.1:${port}${endpoint}`);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    let nextId = 0;
    const pending = new Map();
    function send(method, params = {}, sessionId) {
      return new Promise((resolve, reject) => {
        const id = ++nextId;
        const timer = setTimeout(() => { pending.delete(id); reject(Error(`CDP timeout: ${method}`)); }, 10000);
        pending.set(id, { resolve, reject, timer });
        ws.send(JSON.stringify({ id, method, params, sessionId }));
      });
    }
    ws.onmessage = event => {
      const message = JSON.parse(event.data);
      if (message.id) {
        const request = pending.get(message.id);
        if (!request) return;
        clearTimeout(request.timer);
        pending.delete(message.id);
        if (message.error) request.reject(Error(message.error.message));
        else request.resolve(message.result);
      }
      if (message.method === "Runtime.exceptionThrown") errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
      if (message.method === "Page.javascriptDialogOpening") send("Page.handleJavaScriptDialog", { accept: true }, message.sessionId).catch(error => errors.push(error.message));
    };
    async function page(route, { mobile = route.startsWith("/player") } = {}) {
      const { browserContextId } = await send("Target.createBrowserContext");
      const { targetId } = await send("Target.createTarget", { url: "about:blank", browserContextId });
      const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
      await send("Runtime.enable", {}, sessionId);
      await send("Page.enable", {}, sessionId);
      await send("Emulation.setDeviceMetricsOverride", { width: mobile ? 390 : 900, height: mobile ? 844 : 1000, deviceScaleFactor: 1, mobile }, sessionId);
      await send("Page.navigate", { url: url + route }, sessionId);
      const evaluate = async expression => {
        const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true }, sessionId);
        if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
        return result.result.value;
      };
      async function until(expression, timeoutMs = 7500) {
        for (let i = 0; i < Math.ceil(timeoutMs / 75); i++) {
          try { if (await evaluate(expression)) return; }
          catch (error) {
            if (!/Inspected target navigated or closed|Execution context was destroyed|Cannot find context with specified id/.test(error.message)) throw error;
          }
          await pause(75);
        }
        throw Error(`Browser assertion timed out: ${expression}\n${await evaluate("document.body.innerText")}`);
      }
      async function button(text) {
        await send("Page.bringToFront", {}, sessionId);
        const expression = `Array.from(document.querySelectorAll('button')).find(b=>b.getClientRects().length && (b.textContent.trim()===${JSON.stringify(text)} || b.getAttribute('aria-label')===${JSON.stringify(text)}))`;
        await until(`(${expression})?.matches(':enabled')`);
        await evaluate(`(${expression}).click()`);
      }
      async function input(selector, value) {
        await until(`!!document.querySelector(${JSON.stringify(selector)})`);
        await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(String(value))});e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
      }
      const text = async value => {
        await until(`document.body.innerText.includes(${JSON.stringify(value)})`);
        if (mobile) assert.equal(await evaluate("document.documentElement.scrollWidth <= window.innerWidth"), true, `Mobile overflow: ${value}`);
      };
      await until("document.querySelector('button, a') !== null");
      return { sessionId, evaluate, until, button, input, text };
    }
    async function viewport(p, width, height) {
      await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width <= 600 }, p.sessionId);
      await pause(80);
      assert.equal(await p.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), true, "Overflow at " + width + "px");
      const smallTargets = await p.evaluate(`Array.from(document.querySelectorAll('button,input,select,summary,a.btn')).filter(e=>e.getClientRects().length && getComputedStyle(e).visibility!=='hidden').filter(e=>{const r=e.getBoundingClientRect();return r.width<43.9||r.height<43.9}).map(e=>e.outerHTML.slice(0,180))`);
      assert.deepEqual(smallTargets, [], "Touch targets at " + width + "px");
    }
    async function roundLayout(p) {
      await p.until("!!document.querySelector('.game-surface')");
      for(const width of [360,390]) await viewport(p,width,800);
    }
    async function snapshot(p, name) {
      const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false }, p.sessionId);
      fs.writeFileSync(path.join(artifacts, name + ".png"), Buffer.from(shot.data, "base64"));
    }
    async function reload(p) {
      const previous = await p.evaluate("performance.timeOrigin");
      await send("Page.reload", {}, p.sessionId);
      await p.until(`performance.timeOrigin !== ${previous}`);
    }
    const admin = await page("/");
    const pixelPictures = require("../backend/src/questions/pixelPictures.json");
    const imageChecks = await admin.evaluate(`(async () => {
      const sources = ${JSON.stringify(pixelPictures.map(q => q.image))};
      const results = [];
      let index = 0;
      await Promise.all(Array.from({length:4}, async () => {
        while(index < sources.length) {
          const src = sources[index++];
          const image = new Image();
          image.src = src;
          await image.decode();
          results.push({src,width:image.naturalWidth,height:image.naturalHeight});
        }
      }));
      return results;
    })()`);
    assert.equal(imageChecks.length,pixelPictures.length);
    assert.ok(imageChecks.every(image => image.width > 0 && image.height > 0));
    assert.ok(imageChecks.filter(image => image.src.startsWith("/pixel/silvester/"))
      .every(image => image.width === 1024 && image.height === 1024));
    console.log("Browser smoke: all active pixel images load and decode.");
    await admin.text("Game Night mit Pame");
    assert.equal(await admin.evaluate("document.querySelector('.settings-button').textContent.trim()"), "");
    assert.equal(await admin.evaluate("document.querySelector('.settings-button').getAttribute('aria-label')"), "Einstellungen");
    assert.equal(await admin.evaluate("document.body.innerText.includes('Gute Freunde.') || document.body.innerText.includes('Zeit für einen Spieleabend')"),false);
    await admin.button("Einstellungen");
    await admin.text("Kein Raum aktiv.");
    await send("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27},admin.sessionId);
    await admin.until("!document.querySelector('#pame-settings').open");
    for (const [width,height] of [[360,800],[390,844],[768,1024],[1024,768],[1440,1000],[390,500]]) await viewport(admin,width,height);
    await viewport(admin,390,844);
    await snapshot(admin,"home-390");
    await viewport(admin,1440,1000);
    await admin.input('input[aria-label="Raumcode"]',"ABC123");
    await send("Input.dispatchKeyEvent",{type:"keyDown",key:"Tab",code:"Tab",windowsVirtualKeyCode:9},admin.sessionId);
    const focus = await admin.evaluate("(()=>{const e=document.activeElement;const s=getComputedStyle(e);return {tag:e.tagName,outline:s.outlineStyle,width:parseFloat(s.outlineWidth)};})()");
    assert.notEqual(focus.tag,"BODY"); assert.notEqual(focus.outline,"none"); assert.ok(focus.width>=2);

    await admin.text("Raum erstellen");
    assert.equal(await admin.evaluate("document.querySelector('a[aria-label=\"Raum erstellen\"]').getAttribute('href')"), "/admin");
    await admin.evaluate("document.querySelector('a[aria-label=\"Raum erstellen\"]').click()");
    await admin.text("Eigene Spielrunde starten");
    assert.equal(await admin.evaluate("document.querySelector('form button').disabled"), true);
    await admin.until("!!document.querySelector('.back-link')");
    await admin.evaluate("document.querySelector('.back-link').click()");
    await admin.text("Game Night mit Pame");
    assert.equal(await admin.evaluate("location.pathname"), "/");
    assert.equal(await admin.evaluate("sessionStorage.getItem('pameActiveHostRoom')"), null);
    await admin.evaluate("document.querySelector('a[aria-label=\"Raum erstellen\"]').click()");
    assert.equal(await admin.evaluate("document.querySelector('input[aria-label=\"Server-Schlüssel\"]')"),null,"Anyone can create a room without a server key");
    const hostName = "SpielleitungMitEinemSehrLangenNamen1234567".slice(0, 40);
    await admin.input('input[aria-label="Name der Spielleitung"]', hostName);
    await admin.button("Raum erstellen");
    await admin.until("!!document.querySelector('[data-room-code]')");
    const roomCode = await admin.evaluate("document.querySelector('[data-room-code]').textContent");
    const gameEngine = game.getRoom(roomCode).gameEngine;
    await admin.text("Was spielt ihr heute?");
    assert.equal(await admin.evaluate("document.querySelector('.lobby-leaderboard')"), null);
    await admin.evaluate("document.querySelector('.brand').click()");
    assert.equal(await admin.evaluate("location.pathname"),"/admin");
    await admin.text("Was spielt ihr heute?");
    assert.equal(await admin.evaluate("document.body.innerText.includes('Euer Spieleabend') || document.body.innerText.includes('Wähle ein Spiel.')"),false);
    await viewport(admin,390,844);
    await snapshot(admin,"room-created-390");
    await admin.button("QR-Code vergrößern");
    await admin.until("document.querySelector('.room-qr-dialog').open");
    await snapshot(admin,"room-qr-390");
    const qrPath = "document.querySelector('.room-qr-dialog svg path:last-of-type').getAttribute('d')";
    const qrPattern = await admin.evaluate(qrPath);
    assert.ok(qrPattern && qrPattern===await admin.evaluate("document.querySelector('.room-qr-preview svg path:last-of-type').getAttribute('d')"));
    assert.equal(await admin.evaluate("document.querySelectorAll('.room-qr-preview svg image, .room-qr-dialog svg image').length"),2);
    assert.equal(await admin.evaluate("document.querySelector('.room-qr-dialog [data-room-code]').textContent"),roomCode);
    await viewport(admin,320,640);
    await viewport(admin,1366,768);
    await snapshot(admin,"room-qr-desktop");
    await admin.button("QR-Code schließen");
    await admin.until("!document.querySelector('.room-qr-dialog').open");
    const joinPath = await admin.evaluate("document.querySelector('.settings-invite-link').getAttribute('href')");
    assert.equal(joinPath,"/player?room=" + roomCode);
    const alice = await page(joinPath);
    assert.equal(await alice.evaluate("document.querySelector('.code-input').value"),roomCode);
    const bob = await page("/", { mobile: true });
    await bob.input('input[placeholder="Dein Name"]', "Bob");
    let missing = "ABC123";
    if(game.getRoom(missing)) missing="XYZ789";
    await bob.input('input[aria-label="Raumcode"]', missing);
    await bob.button("Beitreten");
    await bob.until("!!document.querySelector('[role=alert]')");
    assert.equal(await bob.evaluate('document.querySelector(\'input[placeholder="Dein Name"]\').value'),"Bob");
    assert.equal(await bob.evaluate('document.querySelector(\'input[aria-label="Raumcode"]\').value'),missing);
    await bob.input('input[aria-label="Raumcode"]', roomCode);
    for (const [p, name] of [[alice, "Alice"], [bob, "Bob"]]) {
      await p.input('input[placeholder="Dein Name"]', name);
      await p.button("Beitreten");
      await p.text(`Du bist dabei, ${name}!`);
    }
    await admin.text("2 Spieler online");
    console.log("Browser smoke: two players joined.");
    await alice.text("2 Spieler online");
    await alice.until("document.querySelectorAll('.lobby-avatar').length === 2");
    assert.equal(await alice.evaluate("document.querySelector('.lobby-avatar[data-self=true] .lobby-avatar__name').textContent"), "Alice");
    for (const [width, height] of [[320,480], [390,844], [1024,768]]) {
      await viewport(alice, width, height);
      assert.ok(await alice.evaluate("document.documentElement.scrollHeight <= innerHeight"), "Player lobby fits " + width);
    }
    await viewport(alice,390,844);
    const starColor = "getComputedStyle(document.querySelector('.lobby-star')).color";
    const beforeTap = await alice.evaluate(starColor);
    await alice.button("Pame-Stern umfärben");
    await alice.until(starColor + " !== " + JSON.stringify(beforeTap));
    assert.equal(await bob.evaluate(starColor), beforeTap);
    await alice.button("🔥");
    await bob.button("😂");
    for (const p of [alice, bob, admin]) {
      await p.until("document.querySelectorAll('.lobby-floats span').length === 2");
      assert.equal(await p.evaluate("getComputedStyle(document.querySelector('.lobby-floats')).pointerEvents"), "none");
    }
    await snapshot(alice, "player-lobby-reactions");
    await alice.until("document.querySelectorAll('.lobby-floats span').length === 0");
    assert.equal(await alice.evaluate("document.querySelector('.app-content .room-banner')"),null);
    await alice.button("Einstellungen");
    await alice.until("document.querySelector('#pame-settings').open");
    assert.equal(await alice.evaluate("document.querySelector('.room-settings [data-room-code]').textContent"),roomCode);
    assert.equal(await alice.evaluate("document.querySelector('.settings-key')"),null);
    assert.equal(await alice.evaluate("document.querySelector('.room-qr-dialog')"),null);
    assert.equal(await alice.evaluate("document.querySelector('.settings-empty').getClientRects().length"),0);
    await viewport(alice,360,500);
    await snapshot(alice,"settings-player-360");
    const fullscreenOn = "document.fullscreenElement===document.documentElement && document.querySelector('.fullscreen-switch').getAttribute('aria-checked')==='true'";
    const fullscreenOff = "!document.fullscreenElement && document.querySelector('.fullscreen-switch').getAttribute('aria-checked')==='false'";
    await alice.button("Vollbild");
    await alice.until(fullscreenOn + " && !document.querySelector('#pame-settings').open");
    await alice.button("Einstellungen");
    await snapshot(alice,"settings-fullscreen-360");
    await alice.button("Vollbild");
    await alice.until(fullscreenOff + " && !document.querySelector('#pame-settings').open");
    await alice.text("Du bist dabei, Alice!");
    await admin.button("Einstellungen");
    await viewport(admin,390,500);
    await snapshot(admin,"settings-host-390");
    await admin.button("Vollbild");
    await admin.until(fullscreenOn + " && !document.querySelector('#pame-settings').open");
    await admin.evaluate("document.exitFullscreen()");
    await admin.until(fullscreenOff);
    await admin.text("2 Spieler online");
    console.log("Browser smoke: mobile fullscreen, settings toggle and external exit passed.");
    await viewport(admin,1440,1000);
    await admin.button("Einladen");
    await admin.text("Link kopiert");
    const inviteHref = await admin.evaluate("document.querySelector('.settings-invite-link').getAttribute('href')");
    assert.equal(inviteHref, "/player?room=" + roomCode);
    for (let i = 0; i < 18; i++) {
      const guest = frontendRequire("socket.io-client").io(process.env.VITE_SERVER_URL, { forceNew: true });
      guests.push(guest);
      await new Promise((resolve, reject) => { guest.once("connect", resolve); guest.once("connect_error", reject); });
      await new Promise((resolve, reject) => guest.emit("player_join", { roomCode, playerId: "layout-" + i, playerToken: "layout-token-for-responsive-test-" + i, name: i === 0 ? "SehrLangerSpielernameOhneLeerzeichen1234567".slice(0,40) : "Gast " + i }, response => response.success ? resolve() : reject(Error(response.message))));
    }
    await admin.text("20 Spieler online");
    await alice.text("20 Spieler online");
    await viewport(alice, 320, 480);
    assert.equal(await alice.evaluate("document.querySelectorAll('.lobby-avatar').length"), 20);
    assert.ok(await alice.evaluate("document.querySelector('.lobby-reactions').getBoundingClientRect().bottom <= innerHeight"));
    await viewport(alice, 390, 844);
    for (const [width, height] of [[360,800],[390,844],[768,1024],[1024,768],[1440,1000]]) {
      await viewport(admin,width,height);
      const layout = await admin.evaluate("(()=>{const a=document.querySelector('.player-panel').getBoundingClientRect(),b=document.querySelector('.game-grid').getBoundingClientRect(),c=document.querySelector('.player-chips').getBoundingClientRect();return {side:b.right<=a.left,height:c.height,columns:getComputedStyle(document.querySelector('.game-grid')).gridTemplateColumns.split(' ').length};})()");
      assert.equal(layout.side, width > 800, "Lobby columns at " + width);
      if(width <= 600) { assert.equal(layout.columns, 2); assert.ok(layout.height <= 127); }
      if(width===390||width===1440) await snapshot(admin,"lobby-"+width);
    }
    assert.ok(await admin.evaluate("!!document.querySelector('.player-panel .player-chips + .lobby-leaderboard + .player-management')"));
    const boardOpen = "!!document.querySelector('.scoreboard-overlay[open]')";
    const boardClosed = "!document.querySelector('.scoreboard-overlay')";
    const firstScores = "[...document.querySelectorAll('.scoreboard-overlay li')].slice(0,2).map(row=>[row.querySelector('.scoreboard__name').textContent,parseInt(row.querySelector('strong').textContent)])";
    await admin.button("Rangliste anzeigen");
    for (const p of [alice,bob]) {
      await p.until(boardOpen);
      await p.text("Warten auf die Spielleitung …");
      assert.equal(await p.evaluate("document.querySelectorAll('.scoreboard-overlay button, .lobby-leaderboard').length"),0);
    }
    await send("Page.bringToFront",{},alice.sessionId);
    await send("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27},alice.sessionId);
    await admin.button("Bob: einen Punkt hinzufügen");
    await admin.button("Bob: einen Punkt hinzufügen");
    await admin.button("Alice: einen Punkt hinzufügen");
    const verifyScores = async p => {
      await p.until(boardOpen);
      await p.until("document.querySelectorAll('.scoreboard-overlay li').length===20 && document.querySelectorAll('.scoreboard-overlay li strong')[1].textContent==='1 Punkt'");
      assert.deepEqual(await p.evaluate(firstScores), [["Bob",2],["Alice",1]]);
      assert.deepEqual(await p.evaluate("[...document.querySelectorAll('.scoreboard__rank')].slice(0,3).map(e=>e.textContent)"),["1","2","3"]);
    };
    for (const p of [admin,alice,bob]) await verifyScores(p);
    await snapshot(admin,"leaderboard-host-desktop");
    await viewport(alice,360,800);
    await snapshot(alice,"leaderboard-player-360");
    for(const width of [320,390,768]) {
      await viewport(admin,width,760);
      assert.ok(await admin.evaluate("document.querySelector('.scoreboard-overlay .btn-primary').getBoundingClientRect().bottom<=innerHeight"));
      assert.ok(await admin.evaluate("document.querySelector('.scoreboard__list').scrollWidth<=document.querySelector('.scoreboard__list').clientWidth"));
      if(width===390) await snapshot(admin,"leaderboard-host-390");
    }
    for(const p of [alice,admin]) {
      await reload(p);
      await verifyScores(p);
    }
    await admin.button("Schließen");
    for (const p of [admin,alice,bob]) await p.until(boardClosed);
    await alice.text("Du bist dabei, Alice!");
    await admin.text("20 Spieler online");
    await admin.button("Rangliste anzeigen");
    await verifyScores(bob);
    await admin.button("Bob: einen Punkt abziehen");
    await admin.button("Bob: einen Punkt abziehen");
    await bob.until("document.querySelector('.scoreboard-overlay .scoreboard__name').textContent==='Alice'");
    assert.deepEqual(await bob.evaluate(firstScores),[["Alice",1],["Bob",0]]);
    await admin.button("Alice: einen Punkt abziehen");
    await alice.until("document.querySelector('.scoreboard-overlay strong').textContent==='0 Punkte'");
    await admin.button("Schließen");
    for (const p of [admin,alice,bob]) await p.until(boardClosed);
    console.log("Browser smoke: lobby leaderboard, read-only players, changes, ranking and reconnect passed.");
    await admin.evaluate("document.querySelector('.player-management').open=true");
    await viewport(admin,390,844);
    await admin.evaluate("document.querySelector('.player-management').open=false");
    await viewport(admin,320,640);
    assert.equal(await admin.evaluate("getComputedStyle(document.querySelector('.game-grid')).gridTemplateColumns.split(' ').length"),1);
    await viewport(admin,390,500);
    for(const guest of guests) {
      await new Promise(resolve=>guest.emit("player_leave",{playerId:"layout-"+guests.indexOf(guest)},resolve));
      guest.disconnect();
    }
    await admin.text("2 Spieler online");
    const {games}=await vite.ssrLoadModule("/src/lib/games.js");
    const luminance = hex => {
      const rgb=hex.match(/[a-f0-9]{2}/gi).map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
      return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;
    };
    const contrast = (a,b) => { const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05); };
    for(const color of ["#FF3B9D",...games.map(game=>game.color)]) assert.ok(contrast(color,"#191022")>=4.5,"Button text contrast: "+color);
    assert.ok(contrast("#B9AEC9","#21192F")>=4.5,"Card text contrast");
    await viewport(admin,1440,1000);
    await viewport(alice,360,800);
    await snapshot(alice,"player-lobby-360");


    const adminB = await page("/admin");
    await adminB.input('input[aria-label="Name der Spielleitung"]', "Host B");
    await adminB.button("Raum erstellen");
    await adminB.until("!!document.querySelector('[data-room-code]')");
    const roomCodeB = await adminB.evaluate("document.querySelector('[data-room-code]').textContent");
    assert.notEqual(await adminB.evaluate(qrPath),qrPattern);
    assert.notEqual(roomCodeB, roomCode);
    const playerB = await page("/player?room=" + roomCodeB);
    await playerB.input('input[placeholder="Dein Name"]', "Alice");
    await playerB.button("Beitreten");
    await playerB.text("Du bist dabei, Alice!");
    await adminB.text("1 Spieler online");
    await adminB.evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Testmodus')).click()");
    await adminB.button("Spiel starten");
    await playerB.input("input", "Nur Raum B");
    await playerB.evaluate("document.querySelector('input').parentElement.querySelector('button').click()");
    await playerB.text("Nur Raum B");
    assert.equal(await alice.evaluate("document.body.innerText.includes('Nur Raum B')"), false);
    await admin.text("2 Spieler online");
    console.log("Browser smoke: second group is isolated.");
    async function lobby() { await admin.button("Verlassen"); await admin.text("Was spielt ihr heute?"); }
    async function mode(label) {
      const expression = `Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes(${JSON.stringify(label)}))`;
      // The lobby fieldset stays disabled until the host reconnects.
      await admin.until(`(${expression})?.matches(':enabled')`);
      const before = gameEngine.currentMode;
      await admin.evaluate(`(${expression}).click()`);
      await admin.until("!!document.querySelector('.setup-dialog[open]')");
      assert.equal(gameEngine.currentMode,before,"Selecting a card must not start the game");
      for(const [width,height] of [[360,800],[390,500],[768,1024],[1024,768]]) {
        await viewport(admin,width,height);
        assert.equal(await admin.evaluate("document.querySelector('.setup-dialog').contains(document.activeElement)"),true,"Modal keeps keyboard focus");
        const bounds=await admin.evaluate("(()=>{const a=document.querySelector('.setup-dialog__actions').getBoundingClientRect();return a.top>=0&&a.bottom<=window.innerHeight;})()");
        assert.equal(bounds,true,"Dialog actions fit the available height");
      }
      await snapshot(admin,"selection-"+label.replace(/[^a-zA-Z]/g,""));
      await viewport(admin,1440,1000);
    }

    for (const playing of [true, false]) {
      await mode("Guess the Color");
      assert.equal(await admin.evaluate("document.querySelector('.setup-dialog input').value"), "10");
      await admin.input('.setup-dialog input', 1);
      if (!playing) await admin.button("Spielleiter spielt mit");
      await admin.button("Zur Vorbereitung");
      await alice.text("So wird gespielt");
      await admin.text("So wird gespielt");
      for (const p of [admin, alice]) {
        for (const [width, height] of [[320,480], [320,568], [390,844]]) {
          await viewport(p, width, height);
          assert.ok(await p.evaluate("document.documentElement.scrollHeight <= innerHeight"), "Color intro fits " + width);
          assert.ok(await p.evaluate("document.querySelector('.gc-intro').getBoundingClientRect().bottom <= innerHeight"));
          const cards = await p.evaluate("[...document.querySelectorAll('.gc-intro .pixel-intro__points div')].map(card => card.offsetTop)");
          assert.equal(cards.length, 3);
          assert.equal(new Set(cards).size, 1);
        }
      }
      await viewport(admin, 1440, 1000);
      const pool = require("../backend/src/questions/guessColor.json");
      gameEngine.currentMode.deck[0] = pool.find(m => m.id === (playing ? "spotify" : "maggie"));
      await admin.button("Start");
      await alice.text("Farbe abgeben");
      await admin.until("!!document.querySelector('.gc-play')");
      const sliders = ".gc-mixer input";
      assert.equal(await admin.evaluate("document.querySelectorAll('.gc-mixer input').length"), playing ? 3 : 0);
      await viewport(admin, 1920, 1080);
      if (playing) {
        await alice.until("document.querySelector('.gc-picture use').getBBox().width > 0");
      } else {
        await alice.text("Schlafanzug und Schleife");
        await alice.until("document.querySelector('.gc-layers img')?.naturalWidth > 0");
        await alice.until("getComputedStyle(document.querySelector('.gc-layers'), '::before').maskImage.includes('maggie-mask.png')");
      }
      for (const [width, height] of [[320,568],[360,740],[390,844]]) {
        await viewport(alice, width, height);
        assert.ok(await alice.evaluate("document.querySelector('.gc-play button').getBoundingClientRect().bottom <= innerHeight"), "Color submit fits " + width);
      }
      await snapshot(alice, "color-gray");
      await alice.input(sliders, 186);
      await alice.input('.gc-mixer label:nth-child(2) input', 85);
      if (!playing) {
        assert.equal(await alice.evaluate("getComputedStyle(document.querySelector('.gc-layers'), '::before').backgroundColor"), "rgb(19, 214, 236)");
      }
      await alice.evaluate("window.dispatchEvent(new Event('pagehide'))");
      await snapshot(alice, "color-preview");
      await reload(alice);
      await alice.until("document.querySelector('.gc-mixer input')?.value==='186'");
      await alice.button("Farbe abgeben");
      await alice.text("Farbe abgegeben");
      assert.equal(await alice.evaluate("document.querySelectorAll('.gc-mixer input').length"), 0);
      if (playing) {
        await alice.text("1 von 3 abgegeben");
        await admin.button("Farbe abgeben");
        await bob.text("Farbe abgeben");
        await admin.text("2 von 3 abgegeben");
      }
      else {
        await admin.text("1 von 2 abgegeben");
        await admin.text("Alice");
        await snapshot(admin, "color-tv");
      }
      await bob.button("Farbe abgeben");
      await admin.text("Original");
      await admin.button("Rangliste");
      await alice.until(boardOpen);
      await admin.button("Schließen");
      await alice.until(boardClosed);
      await alice.until("document.querySelectorAll('.gc-grid li').length===" + (playing ? 3 : 2));
      if (!playing) assert.equal(await alice.evaluate("document.querySelectorAll('.gc-results .gc-layers img').length"), 3);
      await pause(450);
      await snapshot(alice, "color-results");
      await admin.button("Zum Endstand");
      await admin.text("Punktestand");
      await admin.button("Lobby");
      await admin.text("2 Spieler online");
      await admin.button("Rangliste anzeigen");
      await alice.until("document.querySelectorAll('.scoreboard-overlay li').length===3");
      await admin.button("Schließen");
      await alice.until(boardClosed);
    }
    console.log("Browser smoke: Guess the Color, participating host, TV view, drafts, reveal and scores passed.");

    await mode("Quizpoker");
    await admin.button("Zur Vorbereitung");
    await admin.text("So wird gespielt");
    const poker = gameEngine.currentMode;
    const pokerPages = [admin, alice, bob];
    const pokerSizes = [[360,800],[390,844],[430,932],[768,1024],[1024,768],[1366,768],[1920,1080],[2560,1440]];
    await alice.text("Warten auf die Spielleitung");
    assert.doesNotMatch(await alice.evaluate("document.querySelector('.qp').innerText"),/Spielleitung spielt mit|Fragenanzahl|Spielende|spielen mit|virtuelles|Fragenmodus/);
    await snapshot(alice,"quizpoker-player-intro");
    for (const width of [320,360,390,430,1024,1440]) await viewport(admin,width,820);
    assert.ok(await admin.evaluate("document.querySelector('.qp-intro header').getBoundingClientRect().right < document.querySelector('.qp-settings').getBoundingClientRect().left"));
    await snapshot(admin,"quizpoker-admin-intro");
    await admin.input("#qp-count",1);
    await admin.button("Start");
    await admin.button("Frage veröffentlichen");
    await admin.text("Entscheidet gerade");
    const pokerActors = new Map(poker.order.map(p=>[p.id,p.name === hostName ? admin : p.name === "Alice" ? alice : bob]));
    async function decidePoker(label) {
      const current = poker.hand.turn;
      const page = pokerActors.get(current);
      await page.button(label);
      for (let i=0;i<60 && poker.hand.turn===current;i++) await pause(25);
      assert.notEqual(poker.hand.turn,current);
    }
    for (const [i,row] of poker.hand.rows.entries()) {
      const actor = pokerActors.get(row.id);
      await actor.text("Guthaben:");
      assert.equal(await actor.evaluate("document.querySelector('.qp-guess')"),null);
      if(i===0) {
        await viewport(actor,320,680);
        await snapshot(actor,"quizpoker-decision");
      }
      await decidePoker("Mitspielen · 1,00 €");
      assert.equal(poker.getState().pot,(i+1)*100);
    }
    await admin.text("Überlegt …");
    const estimateView = gameEngine.getState({role:"admin"});
    const longUnit = {
      ...estimateView,
      question: { ...estimateView.question, question: "Wie viele Liegestütze schaffte der Weltrekordhalter innerhalb einer Stunde?", unit:"Liegestütze" },
      seats: estimateView.seats.map(p=>({...p,estimated:p.name==="Alice"})),
    };
    game.getRoom(roomCode).transport.to("admins").emit("admin_state",longUnit);
    await admin.text("Liegestütze");
    await admin.text("Geschätzt");
    assert.equal(await admin.evaluate("document.querySelectorAll('.qp-status .qp-plus').length"),1);
    assert.equal(await admin.evaluate("document.querySelector('.qp-guess input').placeholder"),"Deine Schätzung");
    for (const [width,height] of pokerSizes) {
      await viewport(admin,width,height);
      const box = await admin.evaluate(`(()=>{
        const bounds = selector => document.querySelector(selector).getBoundingClientRect();
        const input = bounds('.qp-guess input'), unit = bounds('.qp-number span'), field = bounds('.qp-number');
        const submit = bounds('.qp-guess button'), stage = bounds('.qp-stage'), seats = bounds('.qp-seats');
        return {
          aligned: Math.abs(field.width-submit.width)<1 && input.right<=unit.left && unit.right<=field.right,
          gap: submit.top-field.bottom, height: field.height, buttonHeight: submit.height,
          stageWidth: stage.width, width: field.width, content: bounds('.qp-layout').width,
          columns: Math.abs(stage.top-seats.top)<1 && Math.abs(seats.left-stage.right-32)<1,
          bottom: bounds('.qp-bar').bottom
        };
      })()`);
      assert.ok(box.aligned && box.gap===12 && box.buttonHeight>=50);
      if(width>=1024) {
        assert.ok(box.columns && box.height>=52 && box.height<=56);
        assert.ok(box.width>=box.stageWidth-67 && box.content<=1200);
        if(width>=1366) assert.equal(box.content,1200);
      } else assert.ok(Math.abs(box.bottom-height)<1);
      await snapshot(admin,"quizpoker-estimate-"+width);
    }
    gameEngine.broadcastState();
    await admin.until("document.querySelectorAll('.qp-status .qp-plus').length===0");
    for (const [i,p] of pokerPages.entries()) {
      await viewport(p,[360,320,430][i],700);
      await p.input('.qp-guess input',["-2,5","1.5","1,5"][i]);
      if(i===1) {
        await viewport(p,390,480);
        await p.evaluate("document.querySelector('.qp-guess input').focus()");
        assert.ok(await p.evaluate("document.querySelector('.qp-guess button').getBoundingClientRect().bottom<=visualViewport.height"));
        await snapshot(p,"quizpoker-input");
      }
      await p.button("Schätzung abgeben");
      await p.text("Deine Schätzung:");
    }
    await admin.until("document.querySelector('.qp-line').textContent.includes('Setzrunde 1')");
    await admin.button("Einstellungen");
    await admin.button("Spiel pausieren");
    await alice.text("Spiel pausiert");
    await admin.button("Spiel fortsetzen");
    await admin.until("!document.body.innerText.includes('Spiel pausiert')");
    // Exercise long lists using a display-only snapshot; keep the live hand intact.
    const table = gameEngine.getState({role:"admin"});
    const preview = {
      ...table, roundNumber:4, high:250, pot:123450, ownGuess:"43534.125",
      turn:table.viewer, moves:{call:250,min:251,max:9900},
      question:{ question:"Wie viele Tipps sind bei einer Ziehung von sechs aus 49 Zahlen möglich?", unit:"Tipps",
        hints:["Die Reihenfolge zählt nicht.","Es sind mehr als zehn Millionen.","Bei einem Tipp pro Sekunde bräuchtest du mehr als 150 Tage."] },
      seats:[...table.seats,...Array.from({length:7},(_,i)=>({...table.seats[0],id:"preview-"+i,name:"Gast "+(i+1)}))]
        .map((seat,i) => ({...seat,total:i===9?12570:12320,balance:i===9?0:9900,allIn:i===9})),
    };
    game.getRoom(roomCode).transport.to("admins").emit("admin_state",preview);
    await admin.until("document.querySelectorAll('.qp-seats li').length===10");
    await admin.text("Deine Schätzung: 43.534,125 Tipps");
    assert.equal(await admin.evaluate("document.querySelector('.round-heading .qp-pot').textContent"),"Pot: 1.234,50 €");
    assert.equal(await admin.evaluate("document.querySelector('.qp-seats').textContent.includes('Geschätzt')"),false);
    assert.ok(await admin.evaluate("document.querySelector('.qp-seats li').textContent.includes('Gesetzt: 123,20 €')"));
    for (const width of [320,360,390,430]) {
      await viewport(admin,width,730);
      await admin.evaluate("window.scrollTo(0,0)");
      await admin.until("Math.abs(document.querySelector('.qp-bar').getBoundingClientRect().bottom-innerHeight)<1");
      assert.ok(await admin.evaluate("new Set([...document.querySelectorAll('.qp-bar button')].map(b=>b.offsetHeight)).size===1"));
      assert.ok(await admin.evaluate("[...document.querySelectorAll('.qp-bar button')].every(b=>b.offsetHeight>=56 && b.offsetTop===document.querySelector('.qp-bar button').offsetTop)"));
      if(width===320 || width===390) await snapshot(admin,"quizpoker-group-"+width);
      await admin.evaluate("document.querySelector('.qp-hint details').open=true;window.scrollTo(0,document.body.scrollHeight)");
      await admin.until("document.querySelector('.qp-seats li:last-child').getBoundingClientRect().bottom<=document.querySelector('.qp-bar').getBoundingClientRect().top");
      assert.ok(await admin.evaluate("document.querySelector('.qp-current').getBoundingClientRect().bottom<=document.querySelector('.qp-bar button').getBoundingClientRect().top"));
      await admin.evaluate("document.querySelector('.qp-hint details').open=false");
    }
    for(const [width,height] of pokerSizes.filter(([width])=>width>=1024)) {
      await viewport(admin,width,height);
      await admin.evaluate("window.scrollTo(0,0)");
      assert.ok(await admin.evaluate("document.querySelector('.qp-stage').getBoundingClientRect().right < document.querySelector('.qp-seats').getBoundingClientRect().left"));
      assert.equal(await admin.evaluate("getComputedStyle(document.querySelector('.qp-bar')).position"),"static");
      const widths = await admin.evaluate("[...document.querySelectorAll('.qp-bar button')].map(b=>b.getBoundingClientRect().width)");
      assert.equal(widths.length,3);
      assert.ok(Math.max(...widths)-Math.min(...widths)<1,"Buttons share the available width");
      await snapshot(admin,"quizpoker-desktop-"+width);
    }
    const previewSeats = [...preview.seats].sort((a,b)=>Number(b.id===preview.viewer)-Number(a.id===preview.viewer));
    for (let size=2;size<=9;size++) {
      game.getRoom(roomCode).transport.to("admins").emit("admin_state",{...preview,seats:previewSeats.slice(0,size)});
      await admin.until("document.querySelectorAll('.qp-seats li').length==="+size);
      for (const [width,height] of pokerSizes) {
        await viewport(admin,width,height);
        assert.ok(await admin.evaluate("[...document.querySelectorAll('.qp-name,.qp-money')].every(e=>e.scrollWidth<=e.clientWidth && e.scrollHeight<=e.clientHeight+1)"));
        if(size===5 && width===1366) await snapshot(admin,"quizpoker-table-1366");
      }
    }
    gameEngine.broadcastState();
    await admin.until("document.querySelectorAll('.qp-seats li').length===3");
    await viewport(admin,360,700);
    await admin.evaluate("window.scrollTo(0,0)");
    for(let round=1;round<=4;round++) {
      for(let index=0;index<3;index++) {
        const actor = pokerActors.get(poker.hand.turn);
        const before = poker.version;
        if(round===3 && !index) {
          await viewport(actor,438,956);
          await snapshot(actor,"quizpoker-turn-mobile");
        }
        if(round===1 && !index) {
          await viewport(actor,320,640);
          await actor.button("Setzen");
          await actor.input(".qp-dialog input","0,01");
          await viewport(actor,320,420);
          assert.ok(await actor.evaluate("document.querySelector('.qp-dialog button[type=button]').getBoundingClientRect().bottom<=visualViewport.height"));
          await snapshot(actor,"quizpoker-bet");
          await actor.button("Bestätigen");
          await viewport(actor,360,760);
        } else await actor.button(round===1 ? "Mitgehen 0,01 €" : "Schieben");
        for(let i=0;i<60 && poker.version===before;i++) await pause(25);
        assert.ok(poker.version>before);
      }
      if(round<4) {
        await admin.button("Hinweis "+round+" aufdecken");
        await alice.text(poker.question.hints[round-1]);
        if(round===2) {
          await reload(alice);
          await alice.text(poker.question.hints[1]);
          await alice.text("Deine Schätzung: 1,5");
          await snapshot(alice,"quizpoker-mobile");
        }
      }
    }
    for(let i=1;i<=3;i++) {
      await admin.button("Nächste Schätzung aufdecken");
      await admin.until("document.querySelectorAll('.qp-axis span').length==="+i);
      for(const [id,p] of pokerActors) {
        await p.until("document.querySelectorAll('.qp-axis span').length==="+i);
        assert.equal(await p.evaluate("document.querySelectorAll('.qp-axis b').length"),Number(poker.shown.has(id)));
      }
    }
    await admin.button("Lösung aufdecken");
    for(const p of pokerPages) {
      await p.text("Richtige Antwort");
      await viewport(p,320,740);
      assert.equal(await p.evaluate("document.querySelector('.qp-axis b').textContent"),"Du");
      assert.ok(await p.evaluate("document.querySelector('.qp-axis b').offsetHeight<26"));
      assert.ok(await p.evaluate("document.querySelector('.qp-results li[data-mine=true]').textContent.includes('(du)')"));
      assert.ok(await p.evaluate("(()=>{const boxes=[...document.querySelectorAll('.qp-axis span,.qp-axis b')].map(e=>e.getBoundingClientRect());return boxes.every((a,i)=>boxes.slice(i+1).every(b=>a.right<=b.left||b.right<=a.left||a.bottom<=b.top||b.bottom<=a.top))})()"));
    }
    await alice.evaluate("document.querySelector('.qp-answer').scrollIntoView()");
    await snapshot(alice,"quizpoker-result");
    await viewport(alice,1250,900);
    await alice.evaluate("window.scrollTo(0,0)");
    await snapshot(alice,"quizpoker-result-desktop");
    await admin.button("Zur Siegerehrung");
    await bob.text("Quizpoker · Endstand");
    await admin.button("Weitere Partie");
    await admin.until("document.querySelectorAll('.qp select').length===3");
    async function pokerSelect(index,value) {
      await admin.evaluate(`(()=>{const e=document.querySelectorAll('.qp select')[${index}];e.value='${value}';e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    }
    await pokerSelect(1,"own");
    await pokerSelect(3,"2");
    await admin.button("Fragen erstellen");
    for (const [i,p] of pokerPages.entries()) {
      await p.text("Frage 1 von 2");
      await viewport(p,320,700);
      await p.input(".qp label input","   ");
      await p.input(".qp input[aria-label]","--3");
      await p.button("Weiter");
      await p.until("document.querySelectorAll('.qp [aria-invalid=true]').length===6 && document.activeElement===document.querySelector('.qp textarea')");
      if (p===admin) {
        await viewport(p,1250,900);
        await snapshot(p,"quizpoker-validation");
      }
      for(let n=0;n<2;n++) {
        if(n===1) {
          await p.button("Fragen verbindlich abgeben");
          await p.text("Bitte gib eine Frage ein.");
          await p.button("Zurück");
          await p.text("Frage 1 von 2");
          await p.button("Weiter");
          await p.text("Frage 2 von 2");
        }
        await p.input(".qp input[aria-label]",n===0?"0":"-3,5");
        await p.input(".qp label input","km");
        for (let j=0;j<4;j++) {
          await p.evaluate(`(()=>{const e=document.querySelectorAll('.qp textarea')[${j}];Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e,'Privat ${i} Teil ${j}');e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
        }
        await p.until("document.querySelectorAll('.qp [aria-invalid=true]').length===0");
        if (!n) await p.button("Weiter");
      }
      if (p === alice) {
        await reload(p);
        await p.until("document.querySelector('.qp textarea')?.value==='Privat 1 Teil 0'");
        assert.equal(await p.evaluate("document.querySelector('.qp input[aria-label]').value"),"-3,5");
      }
      await p.button("Fragen verbindlich abgeben");
      await p.text("Deine Fragen sind gespeichert");
    }
    await admin.button("Partie starten");
    await admin.until("!!document.querySelector('.qp-pot')");
    const author = pokerActors.get(poker.question.author);
    await author.text("Nur für dich");
    for (const p of pokerPages.filter(p=>p!==author)) {
      await p.text("Die nächste Frage wird vorbereitet");
      assert.equal(await p.evaluate("document.body.innerText.includes('Privat')"),false);
    }
    await author.button("Frage veröffentlichen");
    await author.text("Entscheidet gerade");
    await decidePoker("Mitspielen · 1,00 €");
    await decidePoker("Mitspielen · 1,00 €");
    for (const p of pokerPages.filter(p=>p!==author)) {
      await p.input(".qp-guess input","-3.5");
      await p.button("Schätzung abgeben");
    }
    await author.until("document.querySelector('.qp-line').textContent.includes('Setzrunde 1')");
    await pokerActors.get(poker.hand.turn).button("Aussteigen");
    await author.text("entscheidet, ob die Schätzung sichtbar wird");
    await pokerActors.get(poker.hand.live()[0].id).button("Schätzung geheim halten");
    await author.button("Nächste Schätzung aufdecken");
    await author.button("Lösung aufdecken");
    await admin.text("Richtige Antwort");
    assert.equal(await author.evaluate("document.querySelector('.qp-axis b')"),null);
    await admin.button("Weiter");
    await admin.text("Frage 2/6");
    const nextAuthor = pokerActors.get(poker.question.author);
    await nextAuthor.button("Frage veröffentlichen");
    await nextAuthor.text("Entscheidet gerade");
    await decidePoker("Aussetzen");
    await decidePoker("Mitspielen · 1,00 €");
    await nextAuthor.text("übersprungen");
    await nextAuthor.button("Lösung aufdecken");
    await admin.text("Richtige Antwort");
    assert.equal(poker.getState().pot,0);
    await admin.button("Einstellungen");
    await admin.input(".qp-menu input","0,00");
    await admin.button("Grundeinsatz ändern");
    await admin.text("Der Grundeinsatz beträgt ab der nächsten Frage 0,00 €");
    await admin.button("Weiter");
    await admin.text("Frage 3/6");
    const freeAuthor = pokerActors.get(poker.question.author);
    await freeAuthor.button("Frage veröffentlichen");
    await freeAuthor.text("Entscheidet gerade");
    await decidePoker("Mitspielen");
    await decidePoker("Mitspielen");
    assert.equal(poker.phase,"estimate");
    assert.equal(poker.getState().pot,0);
    await admin.button("Einstellungen");
    await admin.button("Spiel vorzeitig beenden");
    await admin.button("Lobby");
    await admin.text("Was spielt ihr heute?");
    console.log("Browser smoke: Quizpoker, four rounds, private estimates, pause, reconnect and final ranking passed.");

    await mode("Montagsmaler");
    await admin.text("6 Zeichnungen");
    await admin.text("Maximal 9:00 Min. reine Zeichenzeit");
    assert.equal(await admin.evaluate("document.querySelector('#montags-rounds').value"), "2");
    assert.equal(await admin.evaluate("document.querySelector('#montags-time').value"), "90");
    await viewport(admin,320,480);
    assert.ok(await admin.evaluate("document.querySelector('.setup-dialog__body').scrollHeight <= document.querySelector('.setup-dialog__body').clientHeight"));
    await admin.evaluate("(()=>{const e=document.querySelector('#montags-rounds');e.value='1';e.dispatchEvent(new Event('change',{bubbles:true}));})()");
    for (const [seconds, total] of [[20,"1:00"],[90,"4:30"],[300,"15:00"]]) {
      await admin.input('#montags-time',seconds);
      await admin.text("3 Zeichnungen");
      await admin.text("Maximal " + total + " Min. reine Zeichenzeit");
    }
    assert.equal(gameEngine.currentMode, null);
    await admin.button("Zur Vorbereitung");
    await admin.text("1 Runde · 300 Sek. pro Zeichnung");
    const drawingMode = gameEngine.currentMode;
    assert.equal(drawingMode.rounds,1);
    assert.equal(drawingMode.drawSeconds,300);
    assert.equal(drawingMode.phase,"intro");
    for (const p of [admin,alice]) {
      await p.text("1 Runde · 300 Sek. pro Zeichnung");
      await p.text("H _ _ _");
      await p.until("document.querySelector('.montags-example canvas')?.dataset.strokeCount === '5'");
      assert.equal(await p.evaluate("!!document.querySelector('.montags-intro input, .montags-intro select, .montags-intro h3')"),false);
      for (const [width, height] of [[320,480], [360,640], [390,844], [430,900], [768,900], [1440,900]]) {
        await viewport(p,width,height);
        assert.ok(await p.evaluate("document.documentElement.scrollHeight <= innerHeight"), "Montagsmaler intro fits " + width);
      }
      await p.evaluate("document.querySelector('.montags-scoring summary').click()");
      await p.text("Schwer");
      await p.evaluate("document.querySelector('.montags-scoring summary').click()");
      await snapshot(p,p===admin ? 'montags-intro-host' : 'montags-intro-player');
    }
    await admin.button('Start');
    await admin.until("!!document.querySelector('.montags-selection')");
    const drawingActors = new Map([[drawingMode.host.id,admin], ...[...game.getRoom(roomCode).players.values()].map(player=>[player.id,player.name==='Alice' ? alice : bob])]);
    const drawingOrder = [...drawingMode.order];
    assert.equal(drawingOrder.length,3,'Wait for the server to create the full drawing order');
    async function canvasPoint(p,x=.5,y=.5) {
      return p.evaluate(`(()=>{const c=document.querySelector('.drawing-canvas');return [...c.getContext('2d').getImageData(Math.floor(c.width*${x}),Math.floor(c.height*${y}),1,1).data];})()`);
    }
    async function tapSend(p) {
      await send('Page.bringToFront',{},p.sessionId);
      const point=await p.evaluate("(()=>{const r=document.querySelector('.montags-guess button').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()");
      await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...point,id:1,radiusX:2,radiusY:2}]},p.sessionId);
      await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]},p.sessionId);
      await p.until("document.querySelector('#montags-guess').value===''");
    }
    const usableDrawing = "(()=>{const c=document.querySelector('.drawing-canvas').getBoundingClientRect(),i=document.querySelector('#montags-guess').getBoundingClientRect(),v=visualViewport;return c.top>=v.offsetTop-1&&c.bottom<=v.offsetTop+v.height+1&&i.top>=v.offsetTop-1&&i.bottom<=v.offsetTop+v.height+1&&Math.abs(c.width-c.height)<1;})()";
    async function gesture(p,points,touch=false) {
      await send('Page.bringToFront',{},p.sessionId);
      await p.evaluate("document.querySelector('.drawing-canvas').scrollIntoView({block:'center'})");
      const box=await p.evaluate("(()=>{const r=document.querySelector('.drawing-canvas').getBoundingClientRect();return {x:r.x,y:r.y,width:r.width};})()");
      const position=([x,y])=>({x:box.x+x*box.width,y:box.y+y*box.width});
      if(touch) {
        await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...position(points[0]),id:1,radiusX:2,radiusY:2}]},p.sessionId);
        for(const point of points.slice(1)) await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{...position(point),id:1,radiusX:2,radiusY:2}]},p.sessionId);
        await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]},p.sessionId);
      } else {
        await send('Input.dispatchMouseEvent',{type:'mousePressed',...position(points[0]),button:'left',buttons:1,clickCount:1},p.sessionId);
        for(const point of points.slice(1)) await send('Input.dispatchMouseEvent',{type:'mouseMoved',...position(point),button:'left',buttons:1},p.sessionId);
        await send('Input.dispatchMouseEvent',{type:'mouseReleased',...position(points.at(-1)),button:'left',buttons:0,clickCount:1},p.sessionId);
      }
    }
    for(let turn=0;turn<drawingOrder.length;turn++) {
      const drawerId=drawingOrder[turn],drawer=drawingActors.get(drawerId);
      await drawer.until("document.querySelectorAll('.montags-choices button').length===3");
      assert.deepEqual(drawingMode.offers.map(choice=>choice.difficulty),['easy','medium','hard']);
      const choiceIndex=turn%3;
      const {word,difficulty}=drawingMode.offers[choiceIndex];
      assert.deepEqual(await drawer.evaluate("Array.from(document.querySelectorAll('.montags-choices button')).map(b=>b.dataset.difficulty)"),['easy','medium','hard']);
      assert.equal(await drawer.evaluate(`document.querySelectorAll('.montags-choices button')[${choiceIndex}].textContent.includes('bis zu ${3+choiceIndex} Punkte')`),true);
      for(const [id,p] of drawingActors) if(id!==drawerId) assert.equal(await p.evaluate("document.querySelectorAll('.montags-choices button').length"),0);
      for(const width of [320,390,900]) await viewport(drawer,width,850);
      await snapshot(drawer,'montags-choices-'+difficulty);
      await drawer.evaluate(`document.querySelectorAll('.montags-choices button')[${choiceIndex}].click()`);
      for(const p of drawingActors.values()) await p.until("!!document.querySelector('.drawing-canvas')");
      assert.equal(await drawer.evaluate("document.querySelector('.montags-difficulty')?.dataset.difficulty"),difficulty);
      for(const [id,p] of drawingActors) if(id!==drawerId) assert.equal(await p.evaluate("document.querySelector('.montags-difficulty')"),null,'Guessers cannot see the difficulty');
      assert.equal(drawingMode.drawerId(),drawerId);
      const guessers=[...drawingActors].filter(([id])=>id!==drawerId);
      if(turn===0) {
        const reader=guessers[0][1];
        for(const width of [320,360,430,768]) await viewport(drawer,width,900);
        await viewport(drawer,360,850); await viewport(reader,390,850);
        assert.equal(await drawer.evaluate("document.querySelector('[aria-label=Schwarz]').getAttribute('aria-pressed')"),'true');
        // Local HTTP / older browsers can expose getRandomValues without randomUUID.
        await drawer.evaluate("Object.defineProperty(crypto,'randomUUID',{value:undefined,configurable:true})");
        await gesture(drawer,[[.1,.2],[.4,.4],[.8,.7]]);
        await reader.until("document.querySelector('.drawing-canvas').dataset.strokeCount==='1'");
        assert.deepEqual(await canvasPoint(reader,.1,.2),[24,24,24,255]);
        await drawer.button('Rückgängig');
        await reader.until("document.querySelector('.drawing-canvas').dataset.strokeCount==='0'");
        await drawer.button('Rot');
        await gesture(drawer,[[.5,.5]],true);
        await reader.until("document.querySelector('.drawing-canvas').dataset.strokeCount==='1'");
        assert.deepEqual(await canvasPoint(reader),[229,57,53,255]);
        await viewport(reader,768,1024); await viewport(reader,1024,768);
        assert.deepEqual(await canvasPoint(reader),[229,57,53,255]);
        await drawer.button('Radiergummi');
        await gesture(drawer,[[.5,.5]],true);
        await reader.until("document.querySelector('.drawing-canvas').dataset.strokeCount==='2'");
        assert.deepEqual(await canvasPoint(reader),[255,255,255,255]);
        await drawer.button('Rückgängig');
        await reader.until("document.querySelector('.drawing-canvas').dataset.strokeCount==='1'");
        assert.deepEqual(await canvasPoint(reader),[229,57,53,255]);
        await drawer.button('Zeichenfläche löschen');
        await reader.until("document.querySelector('.drawing-canvas').dataset.strokeCount==='0'");
        await drawer.button('Schwarz');
        await gesture(drawer,[[.1,.2],[.4,.4],[.8,.7]],true);
        await reader.until("document.querySelector('.drawing-canvas').dataset.strokeCount==='1'");
        await reload(reader);
        await reader.until("document.querySelector('.drawing-canvas')?.dataset.strokeCount==='1'");
        assert.deepEqual(await canvasPoint(reader,.1,.2),[24,24,24,255]);
        await reload(drawer);
        await drawer.until("document.querySelector('.drawing-canvas')?.dataset.strokeCount==='1'");
        await drawer.text(word);
        for(const width of [320,360,430,390]) {
          await viewport(reader,width,850);
          assert.equal(await reader.evaluate(usableDrawing),true,'Full drawing and input fit '+width+'px smartphone');
          assert.deepEqual(await canvasPoint(reader,.1,.2),[24,24,24,255]);
        }
        await send("Page.bringToFront", {}, reader.sessionId);
        await reader.input('#montags-guess','Testtipp');
        await reader.evaluate("window.__montagsInput=document.querySelector('#montags-guess');window.__montagsInput.focus()");
        await viewport(reader,390,500);
        await reader.until("document.querySelector('.montags-play').dataset.keyboard==='true'");
        assert.equal(await reader.evaluate(usableDrawing),true,'Canvas and input remain fully visible above the keyboard');
        const openSize = await reader.evaluate("document.querySelector('.drawing-canvas').getBoundingClientRect().width");
        const submitted=[];
        const checkGuess=drawingMode.guess.bind(drawingMode);
        drawingMode.guess=(id,value)=>{submitted.push({id,value});return checkGuess(id,value);};
        await snapshot(reader,'montags-keyboard-390');
        await tapSend(reader);
        await drawer.text('Testtipp');
        assert.equal(submitted.length,1,'One native touch tap sends immediately and once');
        assert.equal(await reader.evaluate("document.activeElement===window.__montagsInput && document.querySelector('#montags-guess')===window.__montagsInput"),true,'Input keeps focus and DOM identity');
        assert.equal(await reader.evaluate("document.querySelector('.montags-play').dataset.keyboard"),'true');
        assert.equal(await reader.evaluate("document.querySelector('.drawing-canvas').getBoundingClientRect().width"),openSize,'A message does not resize the drawing');
        await reader.input('#montags-guess','Falscher Tipp eins');
        await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13},reader.sessionId);
        await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13},reader.sessionId);
        await reader.until("document.querySelector('#montags-guess').value===''");
        await reader.input('#montags-guess','Falscher Tipp zwei');
        await reader.evaluate("document.querySelector('.montags-guess').requestSubmit();document.querySelector('.montags-guess').requestSubmit()");
        await pause(100);
        assert.equal(submitted.length,3,'Enter and repeated submit events send each draft once');
        await pause(400);
        await reader.input('#montags-guess','Touch ohne Klick');
        await reader.evaluate("document.querySelector('.montags-guess button').addEventListener('click',e=>{e.preventDefault();e.stopImmediatePropagation()},{capture:true,once:true})");
        await tapSend(reader);
        await drawer.text('Touch ohne Klick');
        assert.equal(submitted.length,4,'Pointer release sends even if the mobile browser omits the click');
        await reader.input('#montags-guess','Noch nicht senden');
        await reader.evaluate("document.querySelector('.montags-guess button').dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}))");
        assert.equal(await reader.evaluate("window.__montagsInput.value"),'Noch nicht senden','A delayed compatibility click cannot send a newer draft');
        await reader.evaluate("(()=>{const b=document.querySelector('.montags-guess button'),r=b.getBoundingClientRect(),data={bubbles:true,cancelable:true,pointerId:10,isPrimary:true,button:0,clientX:r.x+8,clientY:r.y+8};b.dispatchEvent(new PointerEvent('pointerdown',data));b.dispatchEvent(new PointerEvent('pointerup',{...data,clientX:r.x-20}));b.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));})()");
        assert.equal(await reader.evaluate("window.__montagsInput.value"),'Noch nicht senden','Releasing outside the button never sends');
        await reader.evaluate("(()=>{const b=document.querySelector('.montags-guess button'),r=b.getBoundingClientRect(),data={bubbles:true,cancelable:true,pointerId:11,isPrimary:true,button:0,clientX:r.x+8,clientY:r.y+8};b.dispatchEvent(new PointerEvent('pointerdown',data));b.dispatchEvent(new PointerEvent('pointercancel',data));b.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));})()");
        assert.equal(await reader.evaluate("window.__montagsInput.value"),'Noch nicht senden','A canceled touch does not submit');
        await pause(400);
        await reader.input('#montags-guess','Mobiler Kompositionstipp');
        await reader.evaluate("window.__montagsInput.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:'Mobiler Kompositionstipp'}))");
        await tapSend(reader);
        await drawer.text('Mobiler Kompositionstipp');
        assert.equal(submitted.length,5,'Explicit send works while the mobile keyboard is composing');
        assert.equal(await reader.evaluate("document.activeElement===window.__montagsInput"),true,'Composing touch send retains input focus');
        await reader.evaluate("window.__montagsInput.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:''}))");
        await pause(400);
        await reader.input('#montags-guess','IME Eingabe');
        await reader.evaluate("window.__montagsInput.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:'IME Eingabe'}));window.__montagsInput.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'Enter',isComposing:true,keyCode:229}))");
        await reader.evaluate("document.querySelector('.montags-guess').requestSubmit()");
        assert.equal(await reader.evaluate("window.__montagsInput.value"),'IME Eingabe','Enter during IME composition does not submit');
        assert.equal(submitted.length,5);
        await reader.evaluate("window.__montagsInput.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'IME Eingabe'}))");
        await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13},reader.sessionId);
        await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13},reader.sessionId);
        await reader.until("document.querySelector('#montags-guess').value===''");
        await drawer.text('IME Eingabe');
        assert.equal(submitted.length,6,'Enter sends once after composition ends');
        await reader.input('#montags-guess','Dieser Entwurf bleibt stehen');
        for(let index=0;index<5;index++) drawingMode.chat.push({id:'layout-message-'+index,type:'guess',name:'EinSehrLangerSpielernameMitVierzigZeichen',text:'Ein sehr langer Rateversuch '.repeat(5)});
        drawingMode.sendState();
        await reader.until("document.querySelector('.montags-recent').textContent.includes('EinSehrLangerSpielername')");
        assert.equal(await reader.evaluate("document.querySelectorAll('.montags-recent > p').length"),1,'Open keyboard shows just the latest message');
        assert.equal(await drawer.evaluate("document.querySelectorAll('.montags-recent > p').length"),2,'Drawer sees two recent messages');
        assert.equal(await reader.evaluate("document.activeElement===window.__montagsInput && window.__montagsInput.value==='Dieser Entwurf bleibt stehen'"),true,'Incoming messages preserve the draft and focus');
        assert.equal(await reader.evaluate("document.querySelector('.drawing-canvas').getBoundingClientRect().width"),openSize);
        assert.equal(await reader.evaluate("(()=>{const p=document.querySelector('.montags-recent > p'),s=getComputedStyle(p);return s.whiteSpace==='nowrap'&&s.textOverflow==='ellipsis'&&p.scrollWidth>p.clientWidth&&p.getBoundingClientRect().height<24;})()"),true,'Long guesses and names are ellipsized on one line');
        await viewport(reader,390,850);
        await reader.until("document.querySelector('.montags-play').dataset.keyboard==='false'");
        assert.equal(await reader.evaluate("document.querySelectorAll('.montags-recent > p').length"),3,'Manual keyboard close restores three messages');
        assert.equal(await reader.evaluate("document.activeElement===window.__montagsInput"),true,'Keyboard may close without forcing blur or reopening');
        assert.ok(await reader.evaluate("document.querySelector('.drawing-canvas').getBoundingClientRect().width")>openSize);
        await viewport(reader,390,500);
        await reader.until("document.querySelector('.montags-play').dataset.keyboard==='true'");
        await reader.evaluate("Object.defineProperties(visualViewport,{height:{value:460,configurable:true},offsetTop:{value:40,configurable:true}});visualViewport.dispatchEvent(new Event('scroll'))");
        await reader.until("document.querySelector('.montags-play').getBoundingClientRect().top===40");
        assert.equal(await reader.evaluate(usableDrawing),true,'iOS-style visual viewport offsets keep board and input inside the visible area');
        await reader.evaluate("delete visualViewport.height;delete visualViewport.offsetTop;visualViewport.dispatchEvent(new Event('resize'))");
        await reader.input('#montags-guess','Die Lösung ist '+word);
        await tapSend(reader);
        await reader.text('Bitte gib nur deinen Tipp ein.');
        assert.ok(!drawingMode.chat.some(message=>message.text?.includes(word)));
        await snapshot(drawer,'montags-drawing-mobile');
      }
      for(const [index,[,p]] of guessers.entries()) {
        await p.input('#montags-guess',word);
        if(turn===0 && index===0) await tapSend(p); else await p.button('Senden');
        if(index===0) {
          await p.until("document.querySelector('#montags-guess')?.disabled===true");
          await p.text('✓ Du hast den Begriff erraten! +3 Punkte');
          assert.equal(await p.evaluate("document.activeElement===document.querySelector('#montags-guess')"),false,'Correct answer releases keyboard focus');
          if(turn===0) {
            await viewport(p,390,850);
            await p.until("document.querySelector('.montags-play').dataset.keyboard==='false'");
            assert.equal(await p.evaluate("document.querySelectorAll('.montags-recent > p').length"),3);
            assert.equal(await p.evaluate("document.querySelector('.montags-guess').getClientRects().length"),0);
            assert.equal(await p.evaluate("document.querySelector('.drawing-canvas').getBoundingClientRect().width"),350);
            await snapshot(p,'montags-correct-mobile');
          }
        }
      }
      await admin.until("!!document.querySelector('.montags-results')");
      assert.equal(drawingMode.drawerPoints,3+choiceIndex);
      for(const p of drawingActors.values()) {
        await p.until("!!document.querySelector('.montags-results')");
        assert.equal(await p.evaluate("document.querySelector('.montags-difficulty')?.dataset.difficulty"),difficulty);
        await p.text('2 von 2 Spielern haben richtig geraten.');
      }
      assert.equal(drawingMode.correct.size,2);
      assert.equal(drawingMode.phase,'results');
      const next=drawingMode.getState().nextDrawer;
      if(next) {
        for(const [id,p] of drawingActors) assert.equal(await p.evaluate("Array.from(document.querySelectorAll('.montags-results button')).some(b=>b.textContent==='Weiter')"),id===next.id);
        await drawingActors.get(next.id).button('Weiter');
      }
    }
    assert.deepEqual(drawingMode.order,drawingOrder);
    assert.equal(drawingMode.getState().finalDrawing,true);
    await snapshot(admin,'montags-final-result');
    await admin.button('Zur Siegerehrung');
    await admin.text('Punktestand');
    await admin.text(hostName);
    await admin.button('Weitere Partie');
    await admin.input('#montags-time',20);
    await admin.button("Zur Vorbereitung");
    await alice.text('1 Runde · 20 Sek. pro Zeichnung');
    assert.equal(drawingMode.phase,'intro');
    assert.deepEqual(drawingMode.order,[]);
    await admin.button('Start');
    await admin.until("!!document.querySelector('.montags-selection')");
    const timedDrawer=drawingActors.get(drawingMode.drawerId());
    await timedDrawer.until("document.querySelectorAll('.montags-choices button').length===3");
    await timedDrawer.evaluate("document.querySelector('.montags-choices button').click()");
    const timedReader=[...drawingActors].find(([id])=>id!==drawingMode.drawerId())[1];
    await timedReader.until("!!document.querySelector('#montags-guess')");
    await viewport(timedReader,390,850);
    await timedReader.evaluate("document.querySelector('#montags-guess').focus()");
    await viewport(timedReader,390,500);
    await timedReader.until("document.querySelector('.montags-play').dataset.keyboard==='true'");
    drawingMode.elapsedMs=19990;drawingMode.startedAt=null;drawingMode.schedule();drawingMode.sendState();
    await timedReader.until("!!document.querySelector('.montags-results')");
    assert.equal(await timedReader.evaluate("document.activeElement?.id==='montags-guess'"),false,'Timer expiry closes the keyboard');
    assert.equal(await timedReader.evaluate("document.querySelector('.montags-play')"),null,'No fixed keyboard panel remains after timeout');
    await lobby();
    await admin.text('Was spielt ihr heute?');
    await playerB.text('Nur Raum B');
    console.log('Browser smoke: Montagsmaler settings, mouse/touch strokes, eraser, undo/clear, rotation, reconnect, keyboard layout, scoring, all drawers and restart passed.');

    async function estimatePreparation(count) {
      await mode("Schätzfragen");
      await admin.input('input[type="number"]', count);
      await admin.button("Zur Vorbereitung");
      for (const p of [admin,alice,bob]) await p.text(`${count} ${count === 1 ? "Frage" : "Fragen"} · Kein Zeitlimit`);
      assert.equal(gameEngine.getState().screen,"intro");
      assert.equal(gameEngine.currentMode.questions.length,count);
      assert.equal(gameEngine.getState().question,null);
      assert.deepEqual(gameEngine.currentMode.answers,{});
      assert.equal(await alice.evaluate("!!document.querySelector('.estimate-intro input, .estimate-intro button')"),false);
    }
    await estimatePreparation(2);
    await admin.button("Zur Spielauswahl");
    await admin.text("Was spielt ihr heute?");
    await alice.text("Du bist dabei, Alice!");
    assert.equal(gameEngine.currentMode,null,"Desktop back button returns everyone to the lobby");
    await estimatePreparation(3);
    for (const p of [admin,alice]) {
      await p.text("So wird gespielt");
      await p.text("Abweichung · 60 Minuten");
      await p.text("Gleiche Abweichung, gleicher Platz, gleiche Punkte.");
      await p.text(p === admin ? "Start" : "Der Spielleiter startet die Runde.");
      assert.equal(await p.evaluate("!!document.querySelector('.game-symbol--estimate') && document.querySelector('.round-progress').textContent === 'Vorbereitung'"),true);
      assert.equal(await p.evaluate("document.querySelector('.game-surface').style.getPropertyValue('--game-accent')"),"#6BE4D7");
      for (const [width,height] of [[1440,1000],[768,1024],[390,844],[360,800],[390,500],[320,480]]) {
        await viewport(p,width,height);
        assert.equal(await p.evaluate("document.querySelectorAll('.estimate-intro .answer-panel').length"), 1);
        const values = await p.evaluate("[...document.querySelectorAll('.estimate-intro__example div')].map(e => e.offsetTop)");
        assert.equal(values.length, 2);
        assert.equal(values[0], values[1], "Guess and answer share a row");
        const cards = await p.evaluate("[...document.querySelectorAll('.estimate-intro__points div')].map(e => e.offsetTop)");
        assert.equal(cards.length, 4);
        assert.equal(new Set(cards).size, 1, "Points share a row");
        assert.ok(await p.evaluate("document.documentElement.scrollHeight <= innerHeight"), "Estimate intro fits " + width + "x" + height);
        assert.ok(await p.evaluate("document.querySelector('.estimate-intro').getBoundingClientRect().bottom <= innerHeight"));
        if(width===1440 || width===360) await snapshot(p,`estimate-intro-${p===admin ? 'host' : 'player'}-${width}`);
      }
    }
    await reload(alice);
    await alice.text("3 Fragen · Kein Zeitlimit");
    await reload(admin);
    await admin.text("3 Fragen · Kein Zeitlimit");
    await viewport(admin,360,800);
    await admin.button("Zur Spielauswahl");
    await admin.text("Was spielt ihr heute?");
    assert.equal(gameEngine.currentMode,null,"Mobile back button returns to the lobby without starting");
    await estimatePreparation(2);
    const preparedEstimate = gameEngine.currentMode;
    await admin.button("Start");
    await alice.until("!!document.querySelector('input[type=number]')");
    assert.equal(gameEngine.currentMode,preparedEstimate,"Desktop start uses the prepared game");
    assert.equal(preparedEstimate.currentIndex,0);
    for(let i=0;i<2;i++) {
      assert.equal(preparedEstimate.currentIndex,i);
      await admin.button("Antworten aufdecken");
      await admin.button("Nächste Frage");
    }
    await admin.text("Punktestand");
    await admin.button("Lobby");
    await estimatePreparation(1);
    await viewport(admin,360,800);
    gameEngine.currentMode.questions[0] = { question: "Wie lang ist die Pfrimm? (in Km)", answer: 42.7, unit: "km" };
    await admin.button("Start");
    await alice.until("!!document.querySelector('input[type=number]')");
    assert.equal(await admin.evaluate("document.querySelector('.app-content .room-banner')"),null);
    const runningMode=gameEngine.currentMode;
    await admin.evaluate("document.querySelector('.brand').click()");
    assert.equal(await admin.evaluate("location.pathname"),"/admin");
    assert.equal(gameEngine.currentMode,runningMode);
    await admin.button("Einstellungen");
    await admin.text("Raum verlassen");
    assert.equal(await admin.evaluate("document.querySelector('.room-settings [data-room-code]').textContent"),roomCode);
    await admin.button("QR-Code anzeigen");
    await admin.until("document.querySelector('.room-qr-dialog').open");
    assert.equal(await admin.evaluate(qrPath),qrPattern);
    await admin.button("QR-Code schließen");
    assert.equal(await admin.evaluate("document.querySelector('#pame-settings').open"),true);
    await admin.evaluate("Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })");
    await admin.button("Einladen");
    await admin.text("Link kopiert");
    await admin.evaluate("document.querySelector('[aria-label=\"Einstellungen schließen\"]').click()");
    await admin.evaluate("delete navigator.clipboard");
    assert.equal(gameEngine.currentMode,runningMode);
    const savedQuestion=gameEngine.currentMode.questions[0];
    gameEngine.currentMode.questions[0]={...savedQuestion,question:"Wie viele gemeinsame Spielmomente passen in einen Abend mit euren Freunden? ".repeat(5)};
    gameEngine.currentMode.sendState();
    await alice.text("Wie viele gemeinsame Spielmomente");
    for (const [width,height] of [[360,800],[390,500],[768,1024],[1024,768],[1440,1000]]) {
      await viewport(alice,width,height);
      await viewport(admin,width,height);
    }
    await viewport(alice,390,844);
    await snapshot(alice,"estimate-player-390");
    await viewport(admin,1440,1000);
    await snapshot(admin,"estimate-host-1440");
    gameEngine.currentMode.questions[0]=savedQuestion;
    gameEngine.currentMode.sendState();
    await alice.text("0 von 2 abgegeben");
    assert.equal(await alice.evaluate("document.querySelector('#estimate-unit').textContent"), "km");
    assert.equal(await alice.evaluate("document.querySelector('.estimate-progress').value"), 1);
    await bob.input('input[type="number"]', 42.7);
    await bob.button("Antwort abgeben");
    await alice.text("1 von 2 abgegeben");
    await alice.input('input[type="number"]', 0);
    await alice.button("Antwort abgeben");
    await alice.until("document.querySelector('button') && Array.from(document.querySelectorAll('button')).some(b=>b.textContent.trim()==='Antwort gesendet' && b.disabled)");
    await reload(alice);
    await alice.until("document.querySelector('input[type=number]')?.value === '0'");
    await admin.button("Antworten aufdecken");
    for (const p of [alice, admin, bob]) {
      await p.until("document.querySelector('.estimate-round')?.dataset.phase==='guesses'");
      assert.equal(await p.evaluate("document.querySelectorAll('.estimate-dots i').length"), 2);
      assert.equal(await p.evaluate("!!document.querySelector('.estimate-marker, .estimate-rows')"), false);
    }
    await snapshot(alice, "estimate-guesses");
    await reload(bob);
    for (const p of [alice, admin, bob]) {
      await p.until("!!document.querySelector('.estimate-marker')");
      await p.text("42,7 km");
      assert.equal(await p.evaluate("!!document.querySelector('.estimate-rows')"), false);
    }
    await snapshot(alice, "estimate-solution");
    for (const p of [alice, admin, bob]) await p.until("document.querySelectorAll('.estimate-rows li').length===2");
    await alice.text("Alice (du)");
    await bob.text("Bob (du)");
    for (const p of [alice, admin, bob]) {
      assert.deepEqual(await p.evaluate("[...document.querySelectorAll('.estimate-person span')].map(e => e.textContent)"), ["42,7", "0"]);
    }
    await snapshot(admin, "estimate-results-host");
    await snapshot(alice, "estimate-results-player");
    await admin.button("Rangliste");
    await alice.text("Rangliste");
    await admin.button("Schließen");
    await alice.text("Richtige Antwort:");
    await admin.button("Nächste Frage");
    await admin.text("Punktestand");
    await admin.button("Lobby");

    const savedScores = gameEngine.getPublicPlayers();
    await admin.button("Rangliste anzeigen");
    await alice.until(boardOpen);
    await admin.button("Schließen");
    await alice.until(boardClosed);
    assert.deepEqual(gameEngine.getPublicPlayers(),savedScores);
    console.log("Browser smoke: estimate and reload passed.");

    await mode("Pixelraten");
    assert.equal(await admin.evaluate("document.querySelector('.setup-dialog input').max"), String(pixelPictures.length));
    await admin.input('input[type="number"]', "");
    assert.equal(await admin.evaluate("Array.from(document.querySelectorAll('.setup-dialog button')).find(b=>b.textContent==='Zur Vorbereitung').disabled"),true);
    await admin.input('input[type="number"]', 3);
    await admin.button("Zur Vorbereitung");
    for (const p of [admin,alice,bob]) await p.text("3 Bilder · 30 Sekunden pro Bild");
    for (const p of [admin,alice]) {
      await p.until("document.querySelector('.pixel-intro .pixel-canvas')?.dataset.revealRunning === 'false'");
      await p.text("Pausen zählen nicht. Keine Minuspunkte.");
      assert.deepEqual(await p.evaluate("[...document.querySelectorAll('.pixel-intro__example figcaption')].map(e => e.textContent)"), ["Verpixelt", "Aufgelöst"]);
      assert.equal(await p.evaluate("document.querySelectorAll('.pixel-intro__rules li').length"), 3);
      assert.equal(await p.evaluate("document.querySelector('.pixel-intro h3')"), null);
      for (const [width, height] of [[320,480], [360,640], [390,844]]) {
        await viewport(p, width, height);
        assert.ok(await p.evaluate("document.documentElement.scrollHeight <= innerHeight"), "Pixel intro fits " + width + "x" + height);
        const footer = p === admin ? ".pixel-intro__actions .btn-game" : ".pixel-intro__waiting";
        assert.ok(await p.evaluate(`document.querySelector('${footer}').getBoundingClientRect().bottom <= innerHeight`));
      }
      await snapshot(p,p===admin ? "pixel-intro-host-mobile" : "pixel-intro-player-mobile");
      await viewport(p,768,1000);
    }
    await viewport(admin,1440,1000);
    await snapshot(admin,"pixel-intro-host-desktop");
    await viewport(alice,390,844);
    assert.equal(gameEngine.getState().screen,"intro");
    assert.equal(gameEngine.currentMode.revealTimeout,null);
    assert.equal(gameEngine.getState().image,null);
    assert.equal(await alice.evaluate("Array.from(document.querySelectorAll('button')).some(b=>['Start','BUZZ!'].includes(b.textContent.trim()))"),false);
    await reload(alice);
    await alice.text("Der Spielleiter startet die Runde.");
    assert.equal(gameEngine.getState().pixelReveal.elapsedMs,0,"Preparation and reload do not consume playing time");
    const pixelMode = gameEngine.currentMode;
    const credited = pixelPictures.filter(q => q.image.startsWith("/pixel/commons/"));
    if (credited.length >= 3) pixelMode.questions = credited.slice(0, 3);
    await admin.button("Start");
    const checkCredit = async (page, question) => {
      if (!question.credit) {
        assert.equal(await page.evaluate("document.querySelector('.pixel-credit')"), null);
        return;
      }
      const creditId = path.basename(question.image, path.extname(question.image));
      const href = "/pixel/commons/sources.html#" + encodeURIComponent(creditId);
      await page.until(`document.querySelector('.pixel-credit a')?.getAttribute('href') === ${JSON.stringify(href)}`);
      assert.equal(await page.evaluate("document.querySelector('.pixel-credit').textContent"),"Bildnachweis");
    };
    const pixelSignature = `(() => {
      const canvas = document.querySelector('.pixel-canvas');
      const context = canvas.getContext('2d');
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let hash = 2166136261;
      for (const value of data) hash = Math.imul(hash ^ value, 16777619);
      return { width: canvas.width, height: canvas.height, hash: hash >>> 0, progress: Number(canvas.dataset.revealProgress) };
    })()`;
    for (const p of [admin,alice]) await p.until("document.querySelector('.pixel-canvas')?.dataset.revealRunning === 'true'");
    await checkCredit(admin, pixelMode.questions[0]);
    await admin.text(pixelMode.questions[0].title);
    assert.equal(await alice.evaluate("document.body.innerText.includes(" + JSON.stringify(pixelMode.questions[0].title) + ")"), false);
    assert.equal(await alice.evaluate("document.querySelector('.pixel-credit')"),null,"Player credit stays hidden while guessing");
    const source = gameEngine.currentMode.getState().image;
    const first = await alice.evaluate(pixelSignature);
    await pause(600);
    const advancing = await alice.evaluate(pixelSignature);
    assert.ok(advancing.progress > first.progress);
    assert.notEqual(advancing.hash,first.hash,"The image changes between animation frames");
    await alice.button("BUZZ!");
    await admin.text("Alice hat gebuzzert!");
    for(const p of [admin,alice]) await p.until("document.querySelector('.pixel-canvas')?.dataset.revealRunning === 'false'");
    const paused = await alice.evaluate(pixelSignature);
    assert.deepEqual(await admin.evaluate(pixelSignature),paused,"Both roles pause at the same pixels");
    await pause(800);
    assert.deepEqual(await alice.evaluate(pixelSignature),paused,"Paused image does not keep changing");
    await snapshot(alice,"pixel-paused");
    await reload(alice);
    await alice.until("document.querySelector('.pixel-canvas')?.dataset.revealRunning === 'false'");
    assert.deepEqual(await alice.evaluate(pixelSignature),paused,"Reload restores the paused image exactly");
    assert.equal(await alice.evaluate("document.querySelector('.pixel-credit')"),null,"Buzzing and reloading do not reveal the player credit");
    await admin.button("✘ Falsch");
    await alice.text("gesperrt");
    await alice.until("document.querySelector('.pixel-canvas')?.dataset.revealRunning === 'true'");
    await pause(500);
    assert.ok((await alice.evaluate(pixelSignature)).progress > paused.progress,"Wrong answer resumes the remaining time");
    await bob.button("BUZZ!");
    await admin.text("Bob hat gebuzzert!");
    await admin.button("✔ Richtig");
    await alice.until("document.querySelector('.pixel-canvas')?.dataset.revealProgress === '1'");
    await checkCredit(alice, pixelMode.questions[0]);
    assert.deepEqual(await admin.evaluate(pixelSignature),await alice.evaluate(pixelSignature));
    const originalHash = await alice.evaluate(`(async () => {
      const image = new Image();
      await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = ${JSON.stringify(source)}; });
      const current = document.querySelector('.pixel-canvas');
      const reference = document.createElement('canvas');
      reference.width = current.width; reference.height = current.height;
      const context = reference.getContext('2d'); context.imageSmoothingQuality = 'high';
      context.drawImage(image,0,0,reference.width,reference.height);
      let hash = 2166136261;
      for (const value of context.getImageData(0,0,reference.width,reference.height).data) hash = Math.imul(hash ^ value,16777619);
      return hash >>> 0;
    })()`);
    assert.equal((await alice.evaluate(pixelSignature)).hash,originalHash,"Correct answer shows the clear original");
    await admin.button("Nächstes Bild");
    await alice.until("document.querySelector('.pixel-canvas')?.dataset.revealRunning === 'true'");
    const activePixelMode = gameEngine.currentMode;
    const imageIndex = activePixelMode.currentIndex;
    assert.equal(activePixelMode.getState().pixelReveal.durationMs,30000);
    for(const p of [admin,alice]) await roundLayout(p);
    const newImage = await alice.evaluate(pixelSignature);
    assert.equal(await alice.evaluate("document.querySelector('.pixel-credit')"),null,"Next image hides the player credit again");
    assert.ok(newImage.progress < .2,"A new image starts pixelated again");
    await snapshot(alice,"pixel-animation-start");
    console.log("Browser smoke: checking the full 30-second reveal.");
    await send("Page.bringToFront", {}, alice.sessionId);
    await alice.until("Number(document.querySelector('.pixel-canvas')?.dataset.revealProgress) >= .5",20000);
    await snapshot(alice,"pixel-animation-15-seconds");
    await alice.until("Number(document.querySelector('.pixel-canvas')?.dataset.revealProgress) >= .8",12000);
    await snapshot(alice,"pixel-animation-24-seconds");
    await alice.until("Number(document.querySelector('.pixel-canvas')?.dataset.revealProgress) >= .9",6000);
    await snapshot(alice,"pixel-animation-27-seconds");
    await alice.until("Number(document.querySelector('.pixel-canvas')?.dataset.revealProgress) >= 29/30",4000);
    await snapshot(alice,"pixel-animation-29-seconds");
    await alice.until("document.querySelector('.pixel-canvas')?.dataset.revealProgress === '1'",35000);
    await admin.text("Aufgelöst");
    await checkCredit(alice, pixelMode.questions[1]);
    assert.equal(activePixelMode.currentIndex,imageIndex,"The clear image stays until the host continues");
    assert.equal(activePixelMode.step,3);
    assert.equal(await alice.evaluate("Array.from(document.querySelectorAll('button')).some(b=>b.textContent.trim()==='BUZZ!')"),false);
    await snapshot(alice,"pixel-animation-finished");
    await admin.button("Nächstes Bild");
    await alice.until("document.querySelector('.pixel-canvas')?.dataset.revealRunning === 'true'");
    await lobby();
    assert.equal(activePixelMode.revealTimeout,null,"Leaving the game stops its animation timer");

    console.log("Browser smoke: pixel animation, pause/resume, reconnect and 30-second reveal passed.");

    async function startWhoIs(variant, rounds) {
      await mode("Who Is?");
      await admin.evaluate(`(() => {
        const select = document.querySelector('.setup-dialog select');
        select.value = ${JSON.stringify(variant)};
        select.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
      if (variant === "guesstheyear") {
        await admin.text("Es gibt kein Zeitlimit.");
        assert.equal(await admin.evaluate("document.querySelector('.setup-dialog input').max"), "36");
      }
      const title = await admin.evaluate("document.querySelector('.setup-dialog select').selectedOptions[0].textContent");
      await admin.input('input[type="number"]', rounds);
      await admin.button("Zur Vorbereitung");
      for (const p of [admin, alice, bob]) {
        await p.text(title);
        await p.text(rounds === 1 ? "1 Runde" : rounds + " Runden");
        await p.text("3 Punkte");
        await p.text(p === admin ? "Start" : "Die Spielleitung startet die Runde.");
        assert.equal(await p.evaluate("document.querySelector('.round-progress').textContent"), "Vorbereitung");
        assert.equal(await p.evaluate("document.querySelectorAll('.whois-example li').length"), 4);
        assert.equal(await p.evaluate("document.querySelectorAll('.whois-intro .pixel-intro__rules li').length"), 3);
        assert.equal(await p.evaluate("!!document.querySelector('.whois-intro button')"), p === admin);
        for (const [width, height] of [[320,480], [360,640], [390,844], [1440,900]]) {
          await viewport(p, width, height);
          assert.ok(await p.evaluate("document.documentElement.scrollHeight <= innerHeight"), title + " intro fits " + width);
        }
        await viewport(p, 390, 844);
      }
      await reload(alice);
      await alice.text("Die Spielleitung startet die Runde.");
      assert.equal(gameEngine.getState().screen, "intro");
      assert.equal(gameEngine.currentMode.variant, variant);
      await admin.button("Start");
      await alice.text("BUZZ!");
    }
    for (const variant of ["whois_emojis", "guessthebeer"]) {
      await startWhoIs(variant, 1);
      await reload(admin);
      await admin.text("Alle Hinweise:");
      const question = gameEngine.currentMode.questions[0];
      await alice.text(question.hints[0]);
      await bob.button("BUZZ!");
      await admin.button("✘ Falsch");
      await bob.text("gesperrt");
      await alice.button("BUZZ!");
      await admin.button("✔ Richtig");
      await alice.text(question.title);
      await admin.button("Nächste Person");
      await admin.text("Punktestand");
      await admin.button("Lobby");
    }

    await startWhoIs("guesstheyear", 2);
    const [firstYear, secondYear] = gameEngine.currentMode.questions;
    for (const p of [alice, admin]) {
      await p.text("Welches Jahr wird gesucht?");
      await p.text("Runde 1 von 2");
      await p.text(firstYear.hints[0]);
      assert.equal(await p.evaluate("document.querySelectorAll('.year-locked').length"), 3);
      for (const [width, height] of [[320,568],[390,844],[1440,900]]) {
        await viewport(p,width,height);
        assert.ok(await p.evaluate("document.querySelector('.year-round').getBoundingClientRect().bottom <= innerHeight"));
      }
      await viewport(p,390,844);
    }
    assert.equal(await alice.evaluate("document.body.innerText.includes(" + JSON.stringify(firstYear.title) + ")"), false);
    await admin.button("Nächster Hinweis");
    await alice.text(firstYear.hints[1]);
    await reload(alice);
    await alice.text(firstYear.hints[1]);
    await snapshot(alice,"year-player-390");
    await bob.button("BUZZ!");
    await admin.button("✘ Falsch");
    await bob.text("Du bist für diese Runde gesperrt.");
    await alice.button("BUZZ!");
    await admin.text("Alice hat gebuzzert!");
    await admin.button("✔ Richtig");
    await alice.text(firstYear.title);
    await admin.text(firstYear.hints[3]);
    await snapshot(admin,"year-host-390");
    await admin.button("Nächste Runde");
    await bob.text("Runde 2 von 2");
    await bob.text("BUZZ!");
    await admin.button("Auflösen");
    await alice.text(secondYear.title);
    await admin.button("Zum Endstand");
    await admin.text("Punktestand");
    await admin.button("Lobby");
    console.log("Browser smoke: all three Who Is variants passed.");

    async function whatIsPreparation() {
      await mode("What Is?");
      await admin.button("Zur Vorbereitung");
      const prepared = gameEngine.currentMode;
      const count = prepared.questions.length;
      for (const p of [admin,alice,bob]) await p.text(`${count} ${count===1 ? 'Frage' : 'Fragen'} · Bluffen und abstimmen`);
      assert.equal(prepared.getState().screen,"intro");
      assert.equal(prepared.getState().question,null);
      assert.deepEqual(prepared.answers,{});
      assert.equal(await alice.evaluate("!!document.querySelector('.whatis-intro input, .whatis-intro button')"),false);
      return prepared;
    }
    for (const width of [1440,360]) {
      await whatIsPreparation();
      for (const p of [admin,alice]) {
        await viewport(p,width,width===360 ? 800 : 1000);
        await p.text("Was ist ein Anemometer?");
        await p.text("Pro fremder Stimme für deinen Bluff");
        assert.equal(await p.evaluate("document.querySelector('.round-progress').textContent"),"Vorbereitung");
        assert.equal(await p.evaluate("document.querySelector('.game-surface').style.getPropertyValue('--game-accent')"),"#8AC8FF");
        assert.equal(await p.evaluate("document.querySelectorAll('.whatis-intro .answer-panel').length"),1);
        assert.equal(await p.evaluate("document.querySelectorAll('.whatis-intro .pixel-intro__rules li').length"),3);
        assert.equal(await p.evaluate("document.querySelectorAll('.whatis-intro__points div').length"),2);
        assert.equal(await p.evaluate("!!document.querySelector('.whatis-intro h3, .whatis-intro .pixel-intro__note')"),false);
        for (const [w, h] of [[320,480], [360,640], [390,844]]) {
          await viewport(p, w, h);
          assert.ok(await p.evaluate("document.documentElement.scrollHeight <= innerHeight"), "What Is intro fits " + w);
          const footer = p === admin ? ".whatis-intro .btn-game" : ".whatis-intro .pixel-intro__waiting";
          assert.ok(await p.evaluate(`document.querySelector('${footer}').getBoundingClientRect().bottom <= innerHeight`));
        }
        await viewport(p,width,width===360 ? 800 : 1000);
        await snapshot(p,`whatis-intro-${p===admin ? 'host' : 'player'}-${width}`);
      }
      if(width===360) {
        await reload(alice);
        await alice.text("Der Spielleiter startet die Runde.");
        await reload(admin);
        await admin.until("!!document.querySelector('.whatis-intro')");
      }
      await admin.button("Zur Spielauswahl");
      await admin.text("Was spielt ihr heute?");
      await alice.text("Du bist dabei, Alice!");
      assert.equal(gameEngine.currentMode,null,"Back returns to the lobby at "+width+"px");
      const prepared = await whatIsPreparation();
      await viewport(admin,width,width===360 ? 800 : 1000);
      await admin.button("Start");
      await alice.until("!!document.querySelector('input[aria-label=\"Deine Antwort\"]')");
      assert.equal(gameEngine.currentMode,prepared,"Start reuses the prepared game at "+width+"px");
      assert.equal(prepared.currentIndex,0);
      if(width===1440) await lobby();
    }
    const whatIsAlice = [...game.getRoom(roomCode).players.values()].find(player=>player.name==='Alice');
    const whatIsPointsBefore = whatIsAlice.points;
    const whatIsHost = game.getRoom(roomCode).hostParticipant;
    const hostPointsBefore = whatIsHost.points;
    for (const p of [alice, admin]) {
      await p.text("Frage 1/5");
      await p.text("Erfinde eine überzeugende Antwort");
      assert.equal(await p.evaluate("document.querySelector('.whatis-form input').placeholder"), "Dein Bluff …");
      await viewport(p,320,480);
    }
    await admin.button("Timer starten");
    await alice.until("!!document.querySelector('.whatis-toolbar [role=timer]')");
    await admin.button("Timer stoppen");
    await alice.until("!document.querySelector('.whatis-toolbar [role=timer]')");
    for (const [p, value] of [[alice, "Fake Alice"], [bob, "Fake Bob"], [admin, "Fake Host"]]) {
      await p.input('input[aria-label="Deine Antwort"]', value);
      await p.button("Bluff abgeben");
      await p.text("Dein Bluff ist abgegeben.");
    }
    await admin.text("3/3 abgegeben");
    assert.equal(await admin.evaluate("document.body.innerText.includes('Fake Alice')"), false);
    await roundLayout(admin);
    await roundLayout(alice);
    await admin.button("Abstimmung starten");
    const correct = gameEngine.currentMode.questions[0].answer;
    await alice.text("Dein Bluff");
    await alice.button(correct);
    await bob.button("Fake Alice");
    await admin.text("2/3 abgestimmt");
    assert.equal(await admin.evaluate("document.querySelector('.whatis-footer .btn-game').disabled"), true);
    await admin.button(correct);
    await admin.text("3/3 abgestimmt");
    assert.equal(await admin.evaluate("!!document.querySelector('.answer-option--correct, .whatis-revealed, .answer-option[aria-label]')"), false);
    await reload(admin);
    await admin.until("!!document.querySelector('.answer-option[aria-pressed=true]')");
    await admin.button("Abstimmung beenden");
    await alice.text("Auflösung");
    const whatIsMode = gameEngine.currentMode;
    for (let i = 0; i < 3; i++) {
      const answer = whatIsMode.answers[whatIsMode.nextRevealId].answer;
      assert.notEqual(answer, correct);
      await admin.button("Aufdecken: " + answer);
      await alice.text((i + 1) + "/4 aufgedeckt");
      assert.equal(await alice.evaluate("!!document.querySelector('.answer-option--correct, .whatis-score')"), false);
      if (i === 0) {
        await reload(alice);
        await alice.text("1/4 aufgedeckt");
      }
    }
    await alice.text("von " + hostName);
    await alice.text("Gewählt von Bob");
    await admin.button("Aufdecken: " + correct);
    await alice.text("✓ Richtige Antwort");
    await alice.text("2 für die richtige Antwort · 1 für deinen Bluff");
    await admin.text("2 für die richtige Antwort · 0 für deinen Bluff");
    await bob.text("0 für die richtige Antwort · 0 für deinen Bluff");
    for (const p of [admin,alice]) {
      await viewport(p,390,844);
      assert.equal(await p.evaluate("document.querySelectorAll('.whatis-revealed').length"),4);
      assert.ok(await p.evaluate("document.querySelector('.whatis-scroll').scrollHeight <= document.querySelector('.whatis-scroll').clientHeight"));
      await snapshot(p,p === admin ? "whatis-result-admin" : "whatis-result-player");
    }
    await admin.button("Rangliste");
    await alice.until("!!document.querySelector('.scoreboard-overlay[open]')");
    await admin.button("Schließen");
    await admin.button("Nächste Frage");
    await alice.text("Frage 2/5");
    await alice.until("document.querySelector('input')?.value === ''");
    await admin.until("document.querySelector('input[aria-label=\"Deine Antwort\"]')?.value === ''");
    assert.equal(whatIsHost.points, hostPointsBefore + 2);
    assert.equal(game.getRoom(roomCode).players.get(whatIsAlice.id).points,whatIsPointsBefore+3,"Correct answer and one other player's vote award 2+1 points");
    await lobby();

    console.log("Browser smoke: WhatIs passed.");

    await mode("Stadt–Land–Fluss");
    await admin.input('input[placeholder="Zum Beispiel Beruf"]', "Beruf");
    await admin.button("Kategorie hinzufügen");
    await admin.button("Beruf entfernen");
    await admin.input('input[type="number"]', 2);
    await admin.button("Zur Vorbereitung");
    for (const p of [admin, alice]) {
      await p.text("2 Runden · 3 Kategorien");
      await p.text("Brahmaputra");
      for (const [width, height] of [[320,480], [360,640], [390,844]]) {
        await viewport(p,width,height);
        assert.ok(await p.evaluate("document.documentElement.scrollHeight <= innerHeight"), "SLF preparation fits " + width);
      }
    }
    await admin.button("Start");
    const slf = gameEngine.currentMode;
    for (const p of [admin, alice, bob]) await p.text("Buchstabe wird ausgelost");
    await admin.text("Fertig");
    const firstLetter = slf.letter;
    await admin.button("Neu auslosen");
    await alice.text("Buchstabe wird ausgelost");
    await alice.text("Fertig");
    assert.notEqual(slf.letter, firstLetter);
    for (const p of [admin, alice]) {
      await p.text("Runde 1 von 2");
      await p.text("0/3 fertig");
      await viewport(p,320,480);
      assert.equal(await p.evaluate("document.querySelector('.slf-letter').textContent"),slf.letter);
      assert.ok(await p.evaluate("document.querySelector('.slf-scroll').scrollHeight <= document.querySelector('.slf-scroll').clientHeight"));
    }
    await alice.input('input[placeholder^="Stadt"]', "Berlin");
    await admin.input('input[aria-label="Stadt"]', " berlin ");
    await admin.input('input[aria-label="Land"]', "Belgien");
    await admin.button("Fertig");
    await alice.text("1/3 fertig");
    await alice.until("!!document.querySelector('.slf-countdown')");
    assert.equal(await admin.evaluate("document.body.innerText.includes('Berlin')"),false);
    await bob.input('input[aria-label="Fluss"]', "Brahmaputra");
    await alice.until("document.querySelector('.slf-countdown')?.dataset.urgent==='true'");
    await admin.text("Kategorie 1/3");
    await admin.text("Berlin");
    await alice.text("1 P.");
    await admin.button("Alice · 2 Punkte");
    await alice.text("2 P.");
    await admin.button("Nächste Kategorie");
    await alice.text("Belgien");
    await admin.button("Nächste Kategorie");
    await alice.text("Brahmaputra");
    await admin.button("Rundenergebnis");
    await alice.text("Rundenergebnis");
    await admin.text("Rundenergebnis");
    assert.equal(await alice.evaluate("document.querySelector('.slf-results [data-self=true] .slf-earned').textContent"),"+2");
    assert.equal(await admin.evaluate("document.querySelector('.slf-results [data-top=true] .slf-earned').textContent"),"+3");
    await admin.button("Rangliste");
    await alice.until("!!document.querySelector('.scoreboard-overlay[open]')");
    await admin.button("Schließen");
    await admin.button("Nächste Runde");
    await alice.text("Runde 2 von 2");
    await admin.text("Fertig");
    await admin.button("Eingabe stoppen");
    await admin.button("Nächste Kategorie");
    await admin.button("Nächste Kategorie");
    await admin.button("Rundenergebnis");
    await admin.button("Zum Endstand");
    await admin.text("Punktestand");
    await admin.text(hostName);
    await admin.button("Lobby");

    console.log("Browser smoke: SLF passed.");

    await mode("Imposter");
    await admin.text(hostName);
    assert.equal(await admin.evaluate("document.querySelector('.setup-dialog input[type=text]')"), null);
    await admin.button("Hilfswörter für Imposter");
    await admin.button("Zur Vorbereitung");
    await alice.text("Der Spielleiter startet die Runde.");
    await admin.text("Ohne Hilfswort");
    for (const p of [alice, admin]) {
      await viewport(p, 320, 480);
      assert.ok(await p.evaluate("document.documentElement.scrollHeight <= innerHeight"));
    }
    await admin.button("Start");
    const imposter = gameEngine.currentMode;
    for (const [p, name] of [[alice, "Alice"], [admin, hostName]]) {
      await p.until('document.querySelector(".imposter-card")?.getAttribute("aria-expanded") === "false"');
      assert.equal(await p.evaluate("document.body.innerText.includes('Du bist ')"), false);
      await p.button("Rolle anzeigen");
      await p.text(imposter.imposters.has(name) ? "Du bist Imposter" : "Du bist Crewmate");
      await p.text(imposter.imposters.has(name) ? "Kein Hilfswort" : imposter.questions[imposter.currentIndex].word);
      await roundLayout(p);
      await p.button("Rolle verbergen");
      await p.until("!document.body.innerText.includes('Du bist ')");
    }
    await admin.button("Abstimmung");
    await alice.text("0/3 haben abgestimmt");
    await roundLayout(admin);
    await roundLayout(alice);
    const target = [...imposter.imposters][0];
    for (const [p, name] of [[alice, "Alice"], [bob, "Bob"]]) {
      await p.until("!!document.querySelector('.imposter-row')");
      await p.evaluate(`Array.from(document.querySelectorAll('.imposter-row')).find(row=>row.querySelector('.imposter-name').textContent===${JSON.stringify(target === name ? target + " (Du)" : target)}).click()`);
      await p.text("Stimme abgegeben");
    }
    await admin.text("2/3 haben abgestimmt");
    assert.equal(await admin.evaluate("document.querySelectorAll('.imposter-row[aria-pressed=true], .imposter-track').length"), 0);
    await admin.button("Abstimmung auswerten");
    await alice.text("Crewmates gewinnen!");
    await alice.text(imposter.questions[imposter.currentIndex].word);
    await alice.text(target);
    await alice.until("document.querySelectorAll('.imposter-track').length === 3");
    await admin.button("Nächste Runde");
    await alice.until('document.querySelector(".imposter-card")?.getAttribute("aria-expanded") === "false"');
    await admin.button("Verlassen");
    await admin.text("Was spielt ihr heute?");

    await reload(admin);
    await admin.text("Was spielt ihr heute?");
    await mode("DrinkGame");
    await admin.text(hostName);
    assert.equal(await admin.evaluate("document.querySelector('.setup-dialog input[type=text]')"), null);
    await admin.button("Spiel starten");
    await admin.until("!!document.querySelector('.drink-round, .montags-play')");
    assert.equal(gameEngine.currentMode.adminName, hostName);
    const drinkMode = gameEngine.currentMode;
    const voteQuestion = drinkMode.questions.find(question => question.id === "werwuerde");
    const estimateQuestion = drinkMode.questions.find(question => question.id === "schaetz");
    assert.ok(voteQuestion && estimateQuestion);
    const timerQuestion = drinkMode.questions.find(q => q.id === "live" && q.type === "timer");
    const numberQuestion = drinkMode.questions.find(q => q.id === "live" && q.type === "number");
    const drawingQuestion = drinkMode.questions.find(q => q.id === "drawing");
    const statement = drinkMode.questions.find(q => q.id === "neverEver");
    const dice = drinkMode.questions.find(q => q.id === "dice");
    const race = drinkMode.questions.find(q => q.id === "rocketRace");
    const whoSaidIt = drinkMode.questions.find(q => q.id === "whoSaidIt");
    const pantomime = drinkMode.questions.find(q => q.id === "pantomime");
    const task = drinkMode.questions.find(q => q.id === "names" && q.task.includes("[name2]") && !q.task.includes("[name3]"));
    const pairQuestions = drinkMode.questions.filter(q => q.id === "2d1g").slice(0, 2);
    drinkMode.questions = [voteQuestion, estimateQuestion, timerQuestion, numberQuestion, drawingQuestion, ...pairQuestions, task, dice, statement, race, whoSaidIt, pantomime, task];
    drinkMode.rules.nextStart = 2;
    drinkMode.picker.counts.clear();
    drinkMode.picker.last = null;
    drinkMode.currentIndex = 0;
    drinkMode.selectedPlayers.clear();
    drinkMode.playerEstimates.clear();
    drinkMode.reveal = false;
    drinkMode.prepareQuestion();
    drinkMode.sendState();
    for (const p of [admin, alice]) {
      await p.until("!!document.querySelector('.drink-choice')");
      await roundLayout(p);
      assert.equal(await p.evaluate("document.querySelector('.drink-choice__dot').getBoundingClientRect().width"), 20);
      const rows = await p.evaluate("Array.from(document.querySelectorAll('.drink-choice')).map(e=>{const r=e.getBoundingClientRect();return {top:r.top,bottom:r.bottom,height:r.height};})");
      assert.ok(rows.every((row, index) => row.height >= 44 && (index === 0 || row.top >= rows[index - 1].bottom)), "Voting rows stay separate with long names");
    }
    await snapshot(admin, "drinking-vote-host-390");
    await snapshot(alice, "drinking-vote-player-390");
    for (const p of [alice, bob, admin]) {
      await p.until("!!document.querySelector('.drink-choice')");
      await p.evaluate("Array.from(document.querySelectorAll('.drink-choice')).find(e=>e.querySelector('.drink-choice__name').textContent==='Bob').click()");
    }
    await admin.text("Bob muss");
    await alice.text("Bob muss");
    await roundLayout(admin);
    await roundLayout(alice);
    await snapshot(admin, "drinking-result-host-390");
    await snapshot(alice, "drinking-result-player-390");
    await admin.button("Nächste Aufgabe");
    await admin.text(estimateQuestion.question);
    for (const [p, value] of [[alice, 0], [bob, 2], [admin, 1]]) {
      await p.input('input[type="number"]', value);
      await p.button("Absenden");
    }
    await alice.until("document.querySelector('.drink-result')?.textContent.includes('Richtige Antwort:')");
    await roundLayout(admin);
    await roundLayout(alice);
    const screenshot = await send("Page.captureScreenshot", { format: "png" }, admin.sessionId);
    fs.writeFileSync(path.join(artifacts, "admin-smoke.png"), Buffer.from(screenshot.data, "base64"));
    await admin.button("Nächste Aufgabe");
    const drinkPages = new Map([[drinkMode.host.id, admin], ...drinkMode.players.map(p => [p.id, p.name === "Alice" ? alice : bob])]);
    for (const p of drinkPages.values()) {
      await p.text("Neue Regel");
      await p.text(drinkMode.rules.active.description);
      await viewport(p, 320, 568);
    }
    await snapshot(admin, "drink-rule-start");
    assert.equal(await alice.evaluate("!!document.querySelector('.drink-notice button')"), false);
    drinkMode.rules.endAt = 6;
    await admin.button("Weiter");
    await alice.until("!!document.querySelector('.drink-rule summary')");
    assert.equal(await alice.evaluate("document.querySelector('.drink-rule').open"), false);
    await alice.evaluate("document.querySelector('.drink-rule summary').click()");
    await alice.text(drinkMode.rules.active.description);
    await alice.evaluate("document.querySelector('.drink-rule summary').click()");
    assert.equal(await alice.evaluate("document.querySelector('.drink-rule').open"), false);
    for (const q of [timerQuestion, numberQuestion]) {
      await admin.text("Live-Schätzfragen");
      const actor = drinkPages.get(drinkMode.mini.actor.id);
      const estimators = [...drinkMode.mini.estimators.keys()].map(id => drinkPages.get(id));
      await actor.text("Mach dich bereit!");
      assert.equal(await actor.evaluate("!!document.querySelector('.drink-number, .drink-stopwatch')"), false);
      for (const p of drinkPages.values()) {
        await p.until("!!document.querySelector('.drink-rule')");
        await viewport(p, 390, 844);
      }
      for (const p of estimators) {
        await p.text(q.question.replace("[player]", drinkMode.mini.actor.name));
        await p.input('.drink-number input', 3);
        await p.button("Absenden");
      }
      await actor.text(q.task);
      await snapshot(actor,"drink-live-" + q.type);
      if (q.type === "timer") {
        await actor.until("!!document.querySelector('.drink-stopwatch')");
        await actor.button("Fertig");
      } else {
        await actor.input('.drink-number input', 2);
        await actor.button("Absenden");
      }
      await actor.text("dürfen gemeinsam 2 Schlücke verteilen.");
      assert.equal(await actor.evaluate("!!document.querySelector('.drink-award button')"), false);
      await admin.button("Nächste Aufgabe");
    }
    await admin.until("!!document.querySelector('.montags-play')");
    const painter = drinkPages.get(drinkMode.mini.drawerId());
    const guesser = drinkPages.get(drinkMode.mini.turnGuessers[0]);
    await painter.text("Du bist der Maler!");
    await painter.text(drinkMode.mini.word.word);
    const { word, isPerson, drawer } = drinkMode.mini.view(drinkMode.mini.drawerId());
    const prompt = isPerson ? (word === drawer.name ? "Zeichne dich selbst" : "Zeichne diese Person aus eurer Runde") : "Zeichne diesen Begriff";
    await painter.text(prompt);
    await guesser.text(drinkMode.mini.roster.get(drinkMode.mini.drawerId()).name + " malt");
    await guesser.until("!!document.querySelector('#montags-guess')");
    assert.equal(await guesser.evaluate("!!document.querySelector('.drink-prompt, .drink-word')"), false);
    for (const p of [painter, guesser]) {
      await viewport(p, 390, 844);
      assert.equal(await p.evaluate("!!document.querySelector('.drink-rule')"), true);
    }
    await viewport(painter, 320, 568);
    assert.ok(await painter.evaluate("document.querySelector('.drink-word').getBoundingClientRect().bottom < document.querySelector('.drawing-canvas').getBoundingClientRect().top"));
    assert.ok(await painter.evaluate("document.querySelector('.drawing-canvas').getBoundingClientRect().width >= 160"));
    await snapshot(painter, "drink-drawing-small");
    await viewport(painter, 390, 844);
    await snapshot(painter, "drink-drawing");
    await snapshot(guesser, "drink-guess");
    await gesture(painter, [[.2,.3],[.6,.7]], true);
    await guesser.until("document.querySelector('.drawing-canvas')?.dataset.strokeCount === '1'");
    await guesser.input("#montags-guess", drinkMode.mini.word.word);
    await guesser.button("Senden");
    await admin.text("Richtig geraten!");
    await guesser.text("darf 2 Schlücke verteilen.");
    await admin.button("Nächste Aufgabe");
    for (const [index, question] of pairQuestions.entries()) {
      if (index === 1) {
        for (const p of drinkPages.values()) {
          await p.text("Regel aufgehoben");
          await p.text(drinkMode.rules.notice.title);
        }
        await snapshot(admin, "drink-rule-end");
        await admin.button("Weiter");
      }
      await admin.text(question.was);
      const { pair, deadline } = drinkMode.mini;
      assert.equal(new Set(pair.map(p => p.id)).size, 2);
      for (const p of drinkPages.values()) {
        await p.text(question.was);
        assert.deepEqual(await p.evaluate("[...document.querySelectorAll('.thoughts-players strong')].map(e=>e.textContent)"), pair.map(member => member.name));
        assert.equal(await p.evaluate("!!document.querySelector('.thoughts input')"), false);
        await viewport(p, 320, 568);
      }
      assert.equal(await admin.evaluate("!!document.querySelector('.thoughts-actions')"), false);
      await alice.until("document.querySelector('.thoughts-count')?.textContent === '7'");
      await snapshot(alice, "drink-pair-countdown");
      await reload(bob);
      await bob.text(question.was);
      assert.equal(drinkMode.mini.deadline, deadline);
      for (const p of drinkPages.values()) await p.text("Jetzt antworten!");
      assert.equal(await alice.evaluate("!!document.querySelector('.thoughts-actions')"), false);
      assert.ok(await admin.evaluate("document.querySelector('.thoughts-actions').getBoundingClientRect().bottom <= innerHeight"));
      await snapshot(admin, "drink-pair-admin");
      if (index === 0) {
        await admin.button("Gleiche Antwort");
        await admin.text("dürfen gemeinsam 2 Schlücke verteilen.");
        assert.equal(await admin.evaluate("!!document.querySelector('.drink-award button')"), false);
      } else {
        await admin.button("Unterschiedliche Antworten");
        for (const p of drinkPages.values()) await p.text("Beide trinken jeweils 2 Schlücke.");
      }
      await admin.button("Nächste Aufgabe");
    }
    await admin.until("!!document.querySelector('.drink-heading strong')");
    for (const p of [admin, alice]) {
      await p.text(drinkMode.renderedTask);
      assert.deepEqual(await p.evaluate("[...document.querySelectorAll('.drink-heading strong')].map(e=>e.textContent)"),
        drinkMode.taskParts.filter(part => part.name).map(part => part.name));
      for (const [width, height] of [[320, 568], [390, 844]]) {
        await viewport(p, width, height);
        const layout = await p.evaluate(`(() => {
          const box = selector => document.querySelector(selector)?.getBoundingClientRect();
          const body = box(".drink-body"), next = box(".drink-actions"), exit = box(".drink-leave");
          const heading = getComputedStyle(document.querySelector(".drink-heading"));
          return {
            centered: Math.abs(body.top + body.bottom - box(".round-heading").bottom - (exit?.top ?? innerHeight)) < 36,
            large: parseFloat(heading.fontSize) >= 26 && heading.textAlign === "center",
            highlighted: getComputedStyle(document.querySelector(".drink-heading strong")).color !== heading.color,
            next: !next || next.top - box(".drink-heading").bottom < 36,
            bottom: !exit || innerHeight - exit.bottom < 20,
            fits: document.querySelector(".app-content").scrollHeight <= document.querySelector(".app-content").clientHeight + 1,
          };
        })()`);
        assert.deepEqual(layout, { centered: true, large: true, highlighted: true, next: true, bottom: true, fits: true });
        await snapshot(p, "drink-task-" + (p === admin ? "host-" : "player-") + width);
      }
    }
    await admin.button("Nächste Aufgabe");
    await admin.until("!!document.querySelector('.dice-stage')");
    const roller = drinkPages.get(drinkMode.mini.actor.id);
    for (const p of drinkPages.values()) {
      await p.text(drinkMode.mini.actor.name + " würfelt!");
      assert.equal(await p.evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent === 'Würfeln')"), p === roller);
      assert.deepEqual(await p.evaluate("[...document.querySelectorAll('.dice-controls button')].map(b=>b.textContent).filter(t=>t!=='Würfeln')"),
        p === admin ? ["Überspringen"] : []);
      assert.equal(await p.evaluate("!!document.querySelector('.drink-actions')"), false);
    }
    await snapshot(roller, "drink-dice-ready");
    await roller.button("Würfeln");
    for (const p of drinkPages.values()) await p.until("!!document.querySelector('.dice-cube')");
    const value = drinkMode.mini.value;
    for (const p of drinkPages.values()) {
      await p.text(value === 6 ? "Eine Sechs!" : "Gewürfelt: " + value);
      assert.equal(await p.evaluate("document.querySelectorAll('.dice-face span').length"), value);
      await p.text(value === 6 ? "trinken jeweils 2 Schlücke." : "trinkt " + value + (value === 1 ? " Schluck." : " Schlücke."));
    }
    await snapshot(admin, "drink-dice-result");
    await admin.button("Nächste Aufgabe");
    for (const p of drinkPages.values()) {
      await p.text("Ich hab noch nie …");
      await p.text(statement.was);
      await p.text("Wer das schon gemacht hat, trinkt 2 Schlücke.");
      await viewport(p, 320, 568);
      assert.equal(await p.evaluate("!!document.querySelector('.drink-body input, .drink-voting')"), false);
      assert.equal(await p.evaluate("!!document.querySelector('.drink-actions')"), p === admin);
    }
    await snapshot(admin, "drink-never-ever");
    drinkMode.rules.nextStart = 10;
    drinkMode.rules.pool = [require("../backend/src/questions/drinkingRules.json").find(rule => rule.title === "Linkshänder")];
    await admin.button("Nächste Aufgabe");
    await admin.text("Neue Regel");
    await admin.button("Weiter");
    for (const p of drinkPages.values()) {
      await p.text("Rocket Race");
      await p.text("0 von 3 bereit");
      await viewport(p, 320, 568);
      assert.equal(await p.evaluate("document.querySelectorAll('.race-betting .btn').length"), 1);
      assert.ok(await p.evaluate("document.querySelector('.race-betting .btn-game').getBoundingClientRect().bottom <= innerHeight"));
    }
    await alice.button("Nova");
    await alice.input(".race-stake input", 10);
    await alice.text("20 Schlücke");
    await snapshot(alice, "rocket-bet");
    await alice.button("Wette abgeben");
    await bob.text("1 von 3 bereit");
    assert.equal(await bob.evaluate("!!document.querySelector('.race-choices [aria-pressed=true]')"), false);
    await bob.button("Nova");
    await bob.button("Wette abgeben");
    await admin.button("Blitz");
    await admin.button("Wette abgeben");
    for (const p of drinkPages.values()) {
      await p.until("!!document.querySelector('.race-count')");
      assert.equal(await p.evaluate("document.querySelectorAll('.race-lane').length"), 4);
      assert.deepEqual(await p.evaluate("[...document.querySelectorAll('.race-total')].map(e=>e.textContent)"),
        ["11 Schlücke", "0 Schlücke", "0 Schlücke", "1 Schluck"]);
      assert.ok(await p.evaluate("document.querySelector('.race-track').getBoundingClientRect().bottom <= innerHeight"));
    }
    const startAt = drinkMode.mini.startAt;
    await snapshot(admin, "rocket-countdown");
    await alice.until("!!document.querySelector('.race-track[data-flying=true]')");
    await reload(bob);
    await bob.until("!!document.querySelector('.race-track[data-flying=true]')");
    assert.equal(drinkMode.mini.startAt, startAt);
    await snapshot(alice, "rocket-flight");
    await admin.until("!!document.querySelector('.race-results')", 16000);
    for (const [id, p] of drinkPages) {
      await p.text(drinkMode.mini.winner + " gewinnt!");
      const bet = drinkMode.mini.bets.get(id);
      await p.text(bet.name + " (du)");
      const rows = await p.evaluate("[...document.querySelectorAll('.race-results li')].map(e=>[e.dataset.won,e.dataset.own])");
      assert.equal(rows.filter(row => row[1] === "true").length, 1);
      assert.deepEqual(rows.map(row => row[0]), rows.map(row => row[0]).sort().reverse());
      assert.ok(await p.evaluate("document.querySelector('.race-winner .rocket').offsetHeight > 60"));
    }
    await snapshot(admin, "rocket-results");
    assert.equal(await admin.evaluate("!!document.querySelector('.drink-body button:not(.drink-actions button)')"), false);
    drinkMode.picker.select = players => players.find(player => player.name === "Bob");
    await admin.button("Nächste Aufgabe");
    for (const p of drinkPages.values()) {
      await p.text(whoSaidIt.question);
      await p.text("0 von 3 abgegeben");
      await viewport(p, 320, 568);
    }
    await snapshot(admin, "said-answer");
    for (const [p, text] of [[admin, "Pizza"], [alice, "  pIzZa  "], [bob, "Kuchen"]]) {
      await p.input(".said-form input", text);
      await p.button("Abgeben");
      if (p === admin) {
        await alice.text("1 von 3 abgegeben");
        assert.equal(await alice.evaluate("document.body.innerText.includes('Pizza')"), false);
      }
    }
    await bob.text("Die anderen raten");
    assert.equal(await bob.evaluate("!!document.querySelector('.said-choices')"), false);
    await admin.text("Was hat Bob geantwortet?");
    await alice.text("Was hat Bob geantwortet?");
    assert.equal(await admin.evaluate("document.querySelectorAll('.said-choices button').length"), 2);
    await snapshot(admin, "said-vote");
    await admin.evaluate("[...document.querySelectorAll('.said-choices button')].find(e=>e.textContent.toLowerCase()==='pizza').click()");
    await alice.text("1 von 2 abgegeben");
    await alice.button("Kuchen");
    for (const p of drinkPages.values()) {
      await p.text("Richtig geraten");
      await p.text("2 Schlücke trinken");
      assert.equal(await p.evaluate("document.querySelectorAll('.said-results li').length"), 2);
      assert.equal(await p.evaluate("document.querySelector('.said-tip')?.parentElement.querySelector('strong').textContent.toLowerCase()"),
        p === bob ? undefined : p === admin ? "pizza" : "kuchen");
      assert.equal(await p.evaluate("document.querySelector('.said-choices [data-correct=true] strong').textContent"), "Kuchen");
      assert.equal(await p.evaluate("document.querySelectorAll('.said-choices li').length"), 2);
    }
    assert.ok(await admin.evaluate("document.querySelector('.drink-actions .btn').offsetWidth === document.querySelector('.said-results').offsetWidth"));
    await snapshot(admin, "said-result");
    drinkMode.picker.select = players => players.find(player => player.name === "Alice");
    await admin.button("Nächste Aufgabe");
    for (const p of drinkPages.values()) {
      await p.text("Alice spielt vor");
      await p.text("Linkshänder");
      await viewport(p, 320, 568);
      assert.equal(await p.evaluate("!!document.querySelector('.pantomime h2')"), p === alice);
      assert.equal(await p.evaluate("!!document.querySelector('.pantomime button')"), p === alice);
    }
    await alice.text(pantomime.was);
    await snapshot(alice, "pantomime-ready");
    await alice.button("Start");
    for (const p of drinkPages.values()) await p.until("!!document.querySelector('.pantomime-clock')");
    const deadline = drinkMode.mini.deadline;
    await reload(alice);
    await alice.text(pantomime.was);
    await alice.text("Erraten");
    assert.equal(drinkMode.mini.deadline, deadline);
    await snapshot(alice, "pantomime-playing");
    await alice.button("Erraten");
    for (const p of drinkPages.values()) {
      await p.text(pantomime.was);
      await p.text("Der Sieger verteilt 2 Schlücke.");
      assert.equal(await p.evaluate("!!document.querySelector('.pantomime button, .pantomime-clock')"), false);
    }
    await snapshot(admin, "pantomime-result");
    await admin.button("Nächste Aufgabe");
    await admin.until("!!document.querySelector('.drink-heading strong')");
    await admin.button("Verlassen");
    await admin.text("Was spielt ihr heute?");

    const playerIdentity = await alice.evaluate("localStorage.getItem('playerId')");
    await alice.button("Einstellungen");
    await alice.button("Raum verlassen");
    await alice.input('input[aria-label="Raumcode"]', roomCodeB);
    await alice.input('input[placeholder="Dein Name"]', "Dana");
    await alice.button("Beitreten");
    await alice.text("Nur Raum B");
    assert.equal(await alice.evaluate("localStorage.getItem('playerId')"), playerIdentity);
    assert.equal(game.getRoom(roomCodeB).players.size, 2);
    assert.equal(game.getRoom(roomCode).players.size, 1);
    await admin.button("Einstellungen");
    await admin.button("Raum verlassen");
    await admin.text("Eigene Spielrunde starten");
    await admin.evaluate("Array.from(document.querySelectorAll('summary')).find(s=>s.textContent.includes('Bestehenden Raum')).click()");
    await admin.input('input[aria-label="Raumcode"]', roomCode);
    await admin.button("Raum öffnen");
    await admin.text("Was spielt ihr heute?");
    assert.equal(await admin.evaluate("document.querySelector('[data-room-code]').textContent"), roomCode);
    assert.deepEqual(errors, [], "Uncaught browser errors");
    console.log("Browser smoke passed: all ten games, two isolated groups, manual room code, room switch, host resume, reconnect, no uncaught errors.");
  } finally {
    guests.forEach(guest=>guest.disconnect());
    if (ws?.readyState === WebSocket.OPEN) ws.close();
    browser?.kill();
    await vite?.close();
    await game.close();
    await pause(500);
    // The resolved target is confined to this test's own artifact directory.
    if (profile.startsWith(artifacts + path.sep)) fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
