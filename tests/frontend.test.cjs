const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const { createRequire } = require("node:module");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const { createGameEngine } = require("../backend/src/gameEngine");
const frontendRequire = createRequire(path.resolve(__dirname, "../frontend/package.json"));
const React = frontendRequire("react");
const { renderToStaticMarkup } = frontendRequire("react-dom/server");
let vite;
async function loader() {
  if (!vite) {
    const { createServer } = await import(pathToFileURL(frontendRequire.resolve("vite")).href);
    const { default: react } = await import(pathToFileURL(frontendRequire.resolve("@vitejs/plugin-react")).href);
    vite = await createServer({ root: path.resolve(__dirname, "../frontend"), configFile: false, plugins: [react()], optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false }, appType: "custom" });
  }
  return vite;
}
after(async () => { await vite?.close(); });

test("room links and saved names/host keys stay separate without resetting a browser's identity", async () => {
  const original = { window: global.window, localStorage: global.localStorage, sessionStorage: global.sessionStorage };
  const storage = () => {
    const values = new Map();
    return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: key => values.delete(key) };
  };
  global.localStorage = storage();
  global.sessionStorage = storage();
  global.window = { location: new URL("http://localhost/player?room=ABC234"), history: { replaceState(_, __, url) { global.window.location = new URL(url, global.window.location); } } };
  try {
    const server = await loader();
    const rooms = await server.ssrLoadModule("/src/lib/rooms.js");
    const { playerIdentity } = await server.ssrLoadModule("/src/lib/connection.js");
    const identity = playerIdentity();
    rooms.rememberPlayerRoom("ABC234", "Alice");
    rooms.rememberPlayerRoom("DEF567", "Bob");
    rooms.clearPlayerRoom("ABC234");
    assert.equal(rooms.savedPlayerName("ABC234"), null);
    assert.equal(rooms.savedPlayerName("DEF567"), "Bob");
    assert.deepEqual(playerIdentity(), identity);
    rooms.rememberHostRoom({ roomCode: "ABC234", hostKey: "host-secret-a" });
    rooms.rememberHostRoom({ roomCode: "DEF567", hostKey: "host-secret-b" });
    assert.equal(rooms.savedHostKey("ABC234"), "host-secret-a");
    assert.equal(rooms.readHostRoom().roomCode, "DEF567");
    assert.ok(!window.location.href.includes("host-secret"));
    window.document = { querySelector: () => null };
    assert.equal(rooms.playerInviteHref("ABC234"), "/player?room=ABC234");
    window.document.querySelector = () => ({ content: "http://192.168.1.23:5173/" });
    assert.equal(rooms.playerInviteHref("ABC234"), "http://192.168.1.23:5173/player?room=ABC234");
    window.location = new URL("https://pame.example/admin?room=ABC234");
    assert.equal(rooms.playerInviteHref("ABC234"), "/player?room=ABC234");
    rooms.setRoomInUrl("ZZZ999");
    assert.equal(rooms.readHostRoom(), null);
    sessionStorage.setItem("pameHostRooms", "broken JSON");
    assert.equal(rooms.savedHostKey("ABC234"), "");
  } finally {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete global[key]; else global[key] = value;
    }
  }
});

test("rankings handle ties and zero without mutating game state", async () => {
  const server = await loader();
  const { leaderboard, rankBy } = await server.ssrLoadModule("/src/lib/ranking.js");
  const players = Object.freeze([Object.freeze({ id: "a", points: 0 }), Object.freeze({ id: "b", points: 3 }), Object.freeze({ id: "c", points: 3 })]);
  const ranked = leaderboard(players);
  assert.deepEqual(ranked.map(p => p.rank), [1, 1, 3]);
  assert.deepEqual(players.map(p => p.id), ["a", "b", "c"]);
  assert.deepEqual(rankBy([{ x: 2 }, { x: 0 }, { x: 0 }], item => item.x, 1).map(p => p.rank), [1, 1, 3]);
});

test("Montagsmaler compact messages and personal feedback show the actual 3/2/1 server scores", async t => {
  const server = await loader();
  const engine = createGameEngine();
  t.after(() => engine.disposeMode());
  const players = Array.from({ length: 4 }, (_, index) => ({ id: "compact-" + index, socketId: "compact-socket-" + index, name: "Spieler " + index, points: 0 }));
  engine.setPlayers(players);
  engine.selectMode("montagsmaler", { emit() {}, to() { return this; } }, { adminName: "Host" });
  const mode = engine.currentMode;
  const adminAction = (action, data = {}) => engine.handleAdminAction({ action, sessionId: mode.sessionId, drawingId: mode.drawingId, ...data });
  adminAction("start_montags");
  mode.order = [mode.host.id, ...players.map(player => player.id)];
  adminAction("choose_word", { wordId: mode.offers[0].id });
  for (const player of players.slice(0, 3)) engine.handlePlayerAction({ id: player.socketId }, { action: "guess_word", value: mode.word.word, sessionId: mode.sessionId, drawingId: mode.drawingId });
  assert.equal(mode.phase, "drawing");
  const { default: Player } = await server.ssrLoadModule("/src/pages/MontagsmalerPlayer.jsx");
  const { default: Admin } = await server.ssrLoadModule("/src/pages/MontagsmalerAdmin.jsx");
  const render = (Component, state) => renderToStaticMarkup(React.createElement(Component, { gameState: state, socket: { emit() {} } }));
  for (const [index, points] of [3, 2, 1].entries()) {
    const html = render(Player, engine.getState({ role: "player", playerId: players[index].id }));
    assert.ok(html.includes(`+${points} ${points === 1 ? "Punkt" : "Punkte"}`));
    assert.match(html, /class="montags-guess" hidden=""/);
    assert.ok(html.includes("--recent-count:3"));
  }
  const drawer = render(Admin, engine.getState({ role: "admin" }));
  assert.ok(drawer.includes("--recent-count:2"));
  assert.ok(!drawer.includes("Spieler 0"));
  assert.ok(drawer.includes("Spieler 1") && drawer.includes("Spieler 2"));
});

test("every admin/player game view renders real server states through complete phases", async () => {
  const server = await loader();
  const engine = createGameEngine();
  const players = ["Alice", "Bob"].map((name, i) => ({ name, id: `p${i}`, socketId: `s${i}`, points: 0 }));
  engine.setPlayers(players);
  const io = { emit() {}, to() { return this; } };
  const modes = { estimate: "Estimate", pixel: "Pixel", whois_emojis: "WhoIs", guessthebeer: "WhoIs", guesstheyear: "WhoIs", whatis: "WhatIs", slf: "SLF", test: "Test", imposter: "Imposter", drinking: "Drinking", montagsmaler: "Montagsmaler" };
  async function render(prefix, suffix, state) {
    const { default: Component } = await server.ssrLoadModule(`/src/pages/${prefix}${suffix}.jsx`);
    const html = renderToStaticMarkup(React.createElement(Component, { gameState: state, playerId: "p0", socket: { emit() {} }, timer: null, toggleLeaderboard() {} }));
    assert.ok(html.length > 10, prefix + suffix);
    assert.ok(!html.includes("NaN"), prefix + suffix);
    return html;
  }
  for (const [mode, prefix] of Object.entries(modes)) {
    engine.selectMode(mode, io, { adminName: "Host", rounds: 1 });
    const check = async () => {
      await render(prefix, "Admin", engine.getState({ role: "admin" }));
      await render(prefix, "Player", engine.getState({ role: "player", playerId: "p0" }));
    };
    await check();
    if (mode === "montagsmaler") {
      const current = engine.currentMode;
      const act = (id, action, data = {}) => {
        const payload = { action, sessionId: current.sessionId, drawingId: current.drawingId, ...data };
        if (id === current.host.id) engine.handleAdminAction(payload);
        else engine.handlePlayerAction({ id: players.find(player => player.id === id).socketId }, payload);
      };
      const intro = await render(prefix, "Admin", engine.getState({ role: "admin" }));
      assert.ok(intro.includes("1 Runde · 90 Sek. pro Zeichnung"));
      assert.ok(intro.includes("Buchstabenhinweis"));
      assert.ok(!intro.includes('type="range"'));
      assert.ok(!intro.includes('<select'));
      assert.ok(!intro.includes("So wird gespielt"));
      assert.ok(intro.includes('>Start</button>'));
      act(current.host.id, "start_montags");
      await check();
      act(current.drawerId(), "choose_word", { wordId: current.offers[0].id });
      await check();
      for (const id of current.order.filter(id => id !== current.drawerId())) act(id, "guess_word", { value: current.word.word });
      await check();
      const next = current.getState().nextDrawer;
      act(next.id, "continue_montags");
      await check();
    }
    if (mode === "pixel") {
      const host = await render(prefix, "Admin", engine.getState({ role: "admin" }));
      const player = await render(prefix, "Player", engine.getState({ role: "player", playerId: "p0" }));
      assert.ok(host.includes(">Start</button>"));
      assert.ok(player.includes("example-apple.svg"));
      assert.ok(player.includes("3 Punkte"));
      assert.ok(!player.includes(">Start</button>"));
      assert.ok(!player.includes(">BUZZ!</button>"));
      engine.handleAdminAction("start_pixel");
      await check();
    }
    if (mode === "estimate") {
      const host = await render(prefix, "Admin", engine.getState({ role: "admin" }));
      const player = await render(prefix, "Player", engine.getState({ role: "player", playerId: "p0" }));
      for (const html of [host, player]) {
        assert.ok(html.includes(`${engine.currentMode.questions.length} Fragen · Kein Zeitlimit`));
        assert.ok(html.includes("1.500 Minuten"));
        assert.ok(html.includes("1.440 Minuten"));
        assert.ok(html.includes("Abweichung · "));
        assert.ok(html.includes("60 Minuten"));
        assert.ok(html.includes("Gleiche Abweichung, gleicher Platz, gleiche Punkte."));
        assert.ok(html.includes("0 Punkte"));
      }
      assert.ok(host.includes(">Start</button>"));
      assert.ok(host.includes(">Zur Spielauswahl</button>"));
      assert.ok(!player.includes(">Start</button>"));
      assert.ok(!player.includes("<input"));
      engine.handleAdminAction("start_estimate");
      await check();
      engine.handlePlayerAction({ id: "s0" }, { action: "answer", value: 0 });
      engine.handleAdminAction({ action: "reveal" });
      await check();
    }
    if (prefix === "WhoIs") {
      const host = await render(prefix, "Admin", engine.getState({ role: "admin" }));
      const player = await render(prefix, "Player", engine.getState({ role: "player", playerId: "p0" }));
      for (const html of [host, player]) {
        assert.ok(html.includes("5 Runden"));
        assert.ok(html.includes("3 Punkte"));
        assert.ok(html.includes("Lösung · "));
      }
      assert.ok(host.includes(">Start</button>"));
      assert.ok(!player.includes("<button"));
      engine.handleAdminAction("start_whois");
      await check();
    }
    if (["pixel", "whois_emojis", "guessthebeer", "guesstheyear"].includes(mode)) {
      engine.handlePlayerAction({ id: "s0" }, { action: "buzz" });
      await check();
      engine.handleAdminAction("correct");
      await check();
    }
    if (mode === "whatis") {
      const host = await render(prefix, "Admin", engine.getState({ role: "admin" }));
      const player = await render(prefix, "Player", engine.getState({ role: "player", playerId: "p0" }));
      for (const html of [host, player]) {
        assert.ok(html.includes(`${engine.currentMode.questions.length} Fragen · Bluffen und abstimmen`));
        assert.ok(html.includes("Was ist ein Anemometer?"));
        assert.ok(html.includes("Wetterkalender"));
        assert.ok(html.includes("Windmesser"));
        assert.ok(html.includes("1 Punkt"));
        assert.ok(html.includes("Pro fremder Stimme für deinen Bluff"));
        assert.ok(html.includes("2 Punkte"));
      }
      assert.ok(host.includes(">Start</button>"));
      assert.ok(host.includes(">Zur Spielauswahl</button>"));
      assert.ok(player.includes("Der Spielleiter startet die Runde."));
      assert.ok(!player.includes(">Start</button>"));
      assert.ok(!player.includes("<input"));
      engine.handleAdminAction("start_whatis");
      await check();
      engine.handlePlayerAction({ id: "s0" }, { action: "submit_fake", value: "A fake answer" });
      engine.handleAdminAction({ action: "reveal" });
      await check();
      for (const p of players) engine.handlePlayerAction({ id: p.socketId }, { action: "select_answer", value: engine.currentMode.correctId });
      engine.handleAdminAction({ action: "select_answer", value: engine.currentMode.correctId });
      engine.handleAdminAction("close_voting");
      await check();
      engine.handleAdminAction({ action: "reveal_answer", answerId: engine.currentMode.nextRevealId });
      await check();
      engine.handleAdminAction({ action: "reveal_answer", answerId: engine.currentMode.correctId });
      await check();
      assert.equal(engine.currentMode.screen, "results");
    }
    if (mode === "slf") {
      const current = engine.currentMode;
      const adminAction = action => engine.handleAdminAction({ action, roundId: current.roundId, reviewIndex: current.reviewIndex });
      adminAction("start_slf");
      await check();
      current.screen = "input";
      await check();
      adminAction("slf_lock");
      await check();
      adminAction("slf_next_category");
      adminAction("slf_next_category");
      adminAction("slf_finalize_round");
      await check();
      assert.equal(current.screen, "results");
    }
    if (mode === "imposter") {
      const intro = await render(prefix, "Admin", engine.getState({ role: "admin" }));
      assert.ok(intro.includes(">Start</button>"));
      engine.handleAdminAction({ action: "start_imposter" });
      engine.currentMode.imposters = new Set(["Alice"]);
      const html = await render(prefix, "Player", engine.getState({ role: "player", playerId: "p0" }));
      assert.ok(html.includes('aria-expanded="false"'));
      assert.ok(html.includes("Rolle anzeigen"));
      engine.handleAdminAction({ action: "start_selection" });
      await check();
      engine.handleAdminAction({ action: "select_player", value: "Alice" });
      engine.handleAdminAction({ action: "vote_imposter" });
      await check();
    }
    if (mode === "drinking") {
      engine.currentMode.questions = [{ id: "schaetz", question: "Zero?", answer: 0 }, { id: "werwuerde", task: "Wer?" }];
      engine.currentMode.start();
      await check();
      engine.handleAdminAction({ action: "reveal_question", roundId: engine.currentMode.roundId });
      await check();
      engine.handleAdminAction({ action: "next_question", roundId: engine.currentMode.roundId });
      await check();
      engine.handleAdminAction({ action: "reveal_question", roundId: engine.currentMode.roundId });
      await check();
    }
  }
  engine.disposeMode();
  await render("End", "Admin", { screen: "end", players });
  await render("End", "Player", { screen: "end", players });
});
