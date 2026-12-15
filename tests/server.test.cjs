const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createRequire } = require("node:module");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const frontendRequire = createRequire(path.resolve(__dirname, "../frontend/package.json"));
const { io } = frontendRequire("socket.io-client");
const { createGameServer } = require("../backend/src/server");

function waitFor(socket, event, predicate = () => true, timeout = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { socket.off(event, handler); reject(new Error(`Timed out: ${event}`)); }, timeout);
    function handler(value) {
      if (!predicate(value)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(value);
    }
    socket.on(event, handler);
  });
}
async function fixture(t, options) {
  const game = createGameServer(options);
  await new Promise(resolve => game.server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${game.server.address().port}`;
  const sockets = [];
  t.after(async () => { for (const socket of sockets) socket.disconnect(); await game.close(); });
  async function connect() {
    const socket = io(url, { autoConnect: false, reconnection: false, transports: ["websocket"] });
    sockets.push(socket);
    const ready = waitFor(socket, "connect");
    socket.connect();
    await ready;
    return socket;
  }
  const admin = await connect();
  const created = await admin.timeout(2000).emitWithAck("room_create", { hostName: options?.hostName || "Host" });
  assert.equal(created.success, true);
  const { roomCode, hostKey } = created;
  const gameEngine = game.getRoom(roomCode).gameEngine;
  function join(socket, id, name, token = `${id}-private-player-token`, code = roomCode) {
    return socket.timeout(2000).emitWithAck("player_join", { playerId: id, playerToken: token, name, roomCode: code });
  }
  async function select(modeName, options = {}) {
    const state = waitFor(admin, "admin_state", s => s.mode === (modeName.startsWith("whois") || modeName === "guessthebeer" ? "whois" : modeName));
    admin.emit("admin_select_mode", { modeName, options: { adminName: "Host", ...options } });
    const selected = await state;
    const startAction = { pixel: "start_pixel", estimate: "start_estimate", whatis: "start_whatis" }[modeName];
    if (!startAction) return selected;
    const started = waitFor(admin, "admin_state", s => s.mode === modeName && s.screen === (modeName === "whatis" ? "fake" : "question"));
    admin.emit("admin_action", startAction);
    return started;
  }
  return { ...game, gameEngine, roomCode, hostKey, url, connect, join, select, admin };
}

for (const legacyToken of [undefined, "obsolete-value"]) {
  test(`production entry point: room creation is public ${legacyToken ? "with an unused legacy token" : "without a server token"}`, { timeout: 10000 }, async t => {
    const env = { ...process.env, NODE_ENV: "production", PORT: "0" };
    if (legacyToken === undefined) delete env.ADMIN_TOKEN;
    else env.ADMIN_TOKEN = legacyToken;
    const child = spawn(process.execPath, [path.resolve(__dirname, "../backend/src/server.js")], {
      env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
    });
    const exited = once(child, "exit");
    t.after(async () => { if (child.exitCode === null) child.kill(); await exited; });
    let output = "";
    let errors = "";
    child.stderr.on("data", chunk => { errors += chunk; });
    let timer;
    const port = await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("Production server did not start: " + errors)), 5000);
      child.once("error", reject);
      child.once("exit", code => reject(new Error(`Production server exited (${code}): ${errors}`)));
      child.stdout.on("data", chunk => {
        output += chunk;
        const match = output.match(/http:\/\/0\.0\.0\.0:(\d+)/);
        if (match) resolve(Number(match[1]));
      });
    }).finally(() => clearTimeout(timer));
    const socket = io(`http://127.0.0.1:${port}`, { autoConnect: false, reconnection: false, transports: ["websocket"] });
    t.after(() => socket.disconnect());
    const ready = waitFor(socket, "connect");
    socket.connect();
    await ready;
    const created = await socket.timeout(2000).emitWithAck("room_create", { hostName: "Public host" });
    assert.equal(created.success, true);
    assert.match(created.roomCode, /^[A-Z2-9]{6}$/);
    assert.match(created.hostKey, /^[a-f0-9]{64}$/);
  });
}

test("estimate: preparation survives late joins and host reconnect, only the host can start or cancel", async t => {
  const f = await fixture(t);
  const alice = await f.connect();
  await f.join(alice, "alice", "Alice");
  let changed = waitFor(alice, "game_state", state => state.mode === "estimate" && state.screen === "intro");
  f.admin.emit("admin_select_mode", { modeName: "estimate", options: { questionCount: 3, setKey: "traben_trabach" } });
  const intro = await changed;
  assert.equal(intro.totalQuestions, 3);
  assert.equal(intro.question, null);
  const bob = await f.connect();
  changed = waitFor(bob, "game_state", state => state.screen === "intro");
  await f.join(bob, "bob", "Bob");
  assert.equal((await changed).totalQuestions, 3);
  const resumedHost = await f.connect();
  changed = waitFor(resumedHost, "admin_state", state => state.screen === "intro");
  await resumedHost.timeout(2000).emitWithAck("admin_join", { roomCode: f.roomCode, hostKey: f.hostKey });
  assert.equal((await changed).correctAnswer, null);
  alice.emit("admin_action", "start_estimate");
  alice.emit("player_action", { action: "start_estimate" });
  alice.emit("player_action", { action: "answer", value: 1500 });
  alice.emit("admin_action", "lobby");
  await f.join(alice, "alice", "Alice");
  assert.equal(f.gameEngine.getState().screen, "intro");
  assert.deepEqual(f.gameEngine.currentMode.answers, {});
  changed = waitFor(bob, "game_state", state => state.screen === "lobby");
  resumedHost.emit("admin_action", "lobby");
  await changed;
  changed = waitFor(alice, "game_state", state => state.screen === "intro");
  resumedHost.emit("admin_select_mode", { modeName: "estimate", options: { questionCount: 1 } });
  assert.equal((await changed).totalQuestions, 1);
  changed = waitFor(alice, "game_state", state => state.screen === "question");
  resumedHost.emit("admin_action", "start_estimate");
  const started = await changed;
  assert.equal(started.totalQuestions, 1);
  assert.ok(started.question);
  assert.equal(started.correctAnswer, null);
});

test("WhatIs: preparation is restored for joining players and hosts; only the host can start or cancel", async t => {
  const f = await fixture(t);
  const alice = await f.connect();
  await f.join(alice, "alice", "Alice");
  let changed = waitFor(alice, "game_state", state => state.mode === "whatis" && state.screen === "intro");
  f.admin.emit("admin_select_mode", "whatis");
  const intro = await changed;
  assert.equal(intro.question, null);
  assert.equal(intro.totalQuestions, f.gameEngine.currentMode.questions.length);
  const bob = await f.connect();
  changed = waitFor(bob, "game_state", state => state.mode === "whatis" && state.screen === "intro");
  await f.join(bob, "bob", "Bob");
  assert.equal((await changed).totalQuestions, intro.totalQuestions);
  const resumedHost = await f.connect();
  changed = waitFor(resumedHost, "admin_state", state => state.screen === "intro");
  await resumedHost.timeout(2000).emitWithAck("admin_join", { roomCode: f.roomCode, hostKey: f.hostKey });
  assert.equal((await changed).question, null);
  alice.emit("admin_action", "start_whatis");
  alice.emit("player_action", { action: "start_whatis" });
  alice.emit("player_action", { action: "submit_fake", value: "Too early" });
  alice.emit("admin_action", "reveal");
  await f.join(alice, "alice", "Alice");
  assert.equal(f.gameEngine.getState().screen, "intro");
  assert.deepEqual(f.gameEngine.currentMode.answers, {});
  changed = waitFor(bob, "game_state", state => state.screen === "lobby");
  resumedHost.emit("admin_action", "lobby");
  await changed;
  assert.equal(f.gameEngine.currentMode, null);
  changed = waitFor(alice, "game_state", state => state.screen === "intro");
  resumedHost.emit("admin_select_mode", "whatis");
  await changed;
  changed = waitFor(alice, "game_state", state => state.screen === "fake");
  resumedHost.emit("admin_action", "start_whatis");
  const started = await changed;
  assert.ok(started.question);
  assert.equal(started.correctAnswerId, null);
  assert.deepEqual(started.answers, {});
});

test("pixel: real sockets restore preparation for late joiners and only the host can start", async t => {
  const f = await fixture(t);
  const alice = await f.connect();
  await f.join(alice, "alice", "Alice");
  let changed = waitFor(f.admin, "admin_state", s => s.mode === "pixel" && s.screen === "intro");
  f.admin.emit("admin_select_mode", { modeName: "pixel", options: { questionCount: 2 } });
  const intro = await changed;
  assert.equal(intro.totalImages, 2);
  assert.equal(intro.image, null);
  const bob = await f.connect();
  changed = waitFor(bob, "game_state", s => s.screen === "intro");
  await f.join(bob, "bob", "Bob");
  assert.equal((await changed).image, null);
  const resumedHost = await f.connect();
  changed = waitFor(resumedHost, "admin_state", s => s.screen === "intro");
  await resumedHost.timeout(2000).emitWithAck("admin_join", { roomCode: f.roomCode, hostKey: f.hostKey });
  assert.equal((await changed).totalImages, 2);
  alice.emit("admin_action", "start_pixel");
  alice.emit("player_action", { action: "start_pixel" });
  alice.emit("player_action", { action: "buzz" });
  alice.emit("admin_action", "reveal_image");
  // An acknowledged event on the same socket confirms the preceding actions were processed.
  assert.equal((await f.join(alice, "alice", "Alice")).success, true);
  assert.equal(f.gameEngine.getState().screen, "intro");
  assert.equal(f.gameEngine.currentMode.revealTimeout, null);
  changed = waitFor(bob, "game_state", s => s.screen === "question");
  resumedHost.emit("admin_action", "start_pixel");
  const started = await changed;
  assert.equal(started.currentImage, 1);
  assert.equal(started.totalImages, 2);
  assert.equal(started.pixelReveal.running, true);
  assert.equal(started.title, null);
});

test("host names are validated, reserved per room, restored and reused by participating modes", async t => {
  const f = await fixture(t, { hostName: "  Host  " });
  assert.equal(f.getRoom(f.roomCode).hostName, "Host");
  for (const hostName of [undefined, null, 123, "", "   ", "x".repeat(41)]) {
    const result = await f.admin.timeout(2000).emitWithAck("room_create", { hostName });
    assert.equal(result.success, false);
    assert.equal(f.io.sockets.sockets.get(f.admin.id).data.roomCode, f.roomCode);
  }
  const resumed = await f.connect();
  const reply = await resumed.timeout(2000).emitWithAck("admin_join", { roomCode: f.roomCode, hostKey: f.hostKey });
  assert.equal(reply.hostName, "Host");
  const alice = await f.connect();
  const bob = await f.connect();
  assert.equal((await f.join(alice, "alice", " hOsT ")).success, false);
  assert.equal((await f.join(alice, "alice", "Alice")).success, true);
  assert.equal((await f.join(bob, "bob", "Bob")).success, true);
  for (const mode of ["imposter", "drinking"]) {
    const state = await f.select(mode, { adminName: "Different name" });
    assert.equal(state.adminName, "Host");
    assert.ok(state.allPlayer.includes("Host"));
    assert.ok(!state.allPlayer.includes("Different name"));
  }
  const adminB = await f.connect();
  const roomB = await adminB.timeout(2000).emitWithAck("room_create", { hostName: "Other host" });
  assert.equal((await f.join(alice, "alice", "Host", undefined, roomB.roomCode)).success, true);
  assert.equal(f.getRoom(f.roomCode).hostName, "Host");
  assert.equal(f.getRoom(roomB.roomCode).hostName, "Other host");
});

test("real sockets: player admission, unique names, role isolation and safe malformed messages", async t => {
  const f = await fixture(t);
  const alice = await f.connect();
  const bob = await f.connect();
  assert.equal((await f.join(alice, "alice", "  Alice  ")).success, true);
  assert.equal((await f.join(bob, "bob", "alice")).success, false);
  assert.equal((await f.join(bob, "bob", " ")).success, false);
  assert.equal((await f.join(bob, "bob", "Bob")).success, true);
  const leakedAdmin = [];
  alice.on("admin_state", s => leakedAdmin.push(s));
  await f.select("estimate", { questionCount: 1 });
  const correct = f.gameEngine.currentMode.questions[0].answer;
  const state = waitFor(alice, "game_state", s => s.answers.alice);
  alice.emit("admin_change_points", { playerId: "bob", amount: 100 });
  alice.emit("admin_action", { action: "lobby" });
  alice.emit("player_action", { action: "answer", playerId: "bob", value: correct });
  const playerState = await state;
  assert.equal(playerState.correctAnswer, null);
  assert.equal(playerState.answers.alice.answer, correct);
  assert.equal(playerState.answers.bob, undefined);
  assert.equal(f.gameEngine.getState().mode, "estimate");
  assert.equal(f.gameEngine.getState().players.find(p => p.id === "bob").points, 0);
  assert.equal(JSON.stringify(playerState).includes("playerToken"), false);
  assert.equal(JSON.stringify(playerState).includes("socketId"), false);
  assert.equal(leakedAdmin.length, 0);
  for (const payload of [null, true, [], {}, { action: "answer", value: { toString: null } }]) alice.emit("player_action", payload);
  const result = waitFor(alice, "game_state", s => s.screen === "results");
  f.admin.emit("admin_action", { action: "reveal" });
  assert.equal((await result).players.find(p => p.id === "alice").points, 3);
  assert.deepEqual(await (await fetch(f.url + "/health")).json(), { ok: true });
});

test("public host key: anonymous and incorrect admin requests cannot read or control a game", async t => {
  const f = await fixture(t);
  const guest = await f.connect();
  const receivedAdminStates = [];
  guest.on("admin_state", state => receivedAdminStates.push(state));
  const missing = await guest.timeout(2000).emitWithAck("admin_join", { roomCode: f.roomCode });
  assert.equal(missing.success, false);
  const invalid = await guest.timeout(2000).emitWithAck("admin_join", { roomCode: f.roomCode, hostKey: "wrong" });
  assert.equal(invalid.success, false);
  guest.emit("admin_select_mode", "pixel");
  const state = await f.select("whois_emojis");
  assert.equal(state.variant, "whois_emojis");
  assert.equal(receivedAdminStates.length, 0);
  assert.equal(JSON.stringify(state).includes(f.hostKey), false);
  const accepted = await guest.timeout(2000).emitWithAck("admin_join", { roomCode: f.roomCode, hostKey: f.hostKey });
  assert.equal(accepted.success, true);
  const changed = waitFor(guest, "admin_state", s => s.mode === "pixel");
  guest.emit("admin_select_mode", "pixel");
  assert.equal((await changed).mode, "pixel");
});

test("real sockets: reconnect keeps score, late join can answer, stolen ID and stale tab cannot act", async t => {
  const f = await fixture(t, { reconnectMs: 1000 });
  const alice = await f.connect();
  await f.join(alice, "alice", "Alice");
  await f.select("estimate");
  let state = waitFor(f.admin, "admin_state", s => s.players[0]?.points === 5);
  f.admin.emit("admin_change_points", { playerId: "alice", amount: 5 });
  await state;
  const bob = await f.connect();
  await f.join(bob, "bob", "Bob");
  state = waitFor(f.admin, "admin_state", s => s.answers.bob);
  bob.emit("player_action", { action: "answer", value: 123 });
  await state;
  const intruder = await f.connect();
  assert.equal((await f.join(intruder, "alice", "Alice", "incorrect-private-token")).success, false);
  const replacement = await f.connect();
  const replaced = waitFor(alice, "session_replaced");
  assert.equal((await f.join(replacement, "alice", "Alice")).success, true);
  await replaced;
  alice.emit("player_action", { action: "answer", value: 999 });
  state = waitFor(f.admin, "admin_state", s => s.answers.alice?.answer === 42);
  replacement.emit("player_action", { action: "answer", value: 42 });
  await state;
  replacement.disconnect();
  const reconnected = await f.connect();
  assert.equal((await f.join(reconnected, "alice", "Alice")).success, true);
  assert.equal(f.gameEngine.getState().players.find(p => p.id === "alice").points, 5);
  const answerState = f.gameEngine.getState({ role: "player", playerId: "alice" });
  assert.equal(answerState.answers.alice.answer, 42);
  alice.disconnect();
});

test("real sockets: leave, kick, expiry and late admin sync", async t => {
  const f = await fixture(t, { reconnectMs: 100 });
  const alice = await f.connect();
  const bob = await f.connect();
  await f.join(alice, "alice", "Alice");
  await f.join(bob, "bob", "Bob");
  assert.equal((await alice.timeout(2000).emitWithAck("player_leave", { playerId: "bob" })).success, false);
  assert.equal((await bob.timeout(2000).emitWithAck("player_leave", { playerId: "bob" })).success, true);
  await f.join(bob, "bob", "Bob");
  const kicked = waitFor(bob, "kicked");
  f.admin.emit("admin_delete_player", "bob");
  await kicked;
  assert.equal((await f.join(bob, "bob", "Bob")).success, false);
  await f.select("whois_emojis");
  const toggled = waitFor(alice, "leaderboard_toggle", Boolean);
  f.admin.emit("admin_toggle_leaderboard", true);
  await toggled;
  const secondAdmin = await f.connect();
  const lateState = waitFor(secondAdmin, "admin_state");
  const lateLeaderboard = waitFor(secondAdmin, "leaderboard_toggle");
  secondAdmin.emit("admin_join", { roomCode: f.roomCode, hostKey: f.hostKey });
  const snapshot = await lateState;
  assert.equal(snapshot.hints.length, 4);
  assert.ok(snapshot.title);
  assert.equal(await lateLeaderboard, true);
  const removed = waitFor(f.admin, "players_update", players => players.length === 0);
  alice.disconnect();
  await removed;
  assert.equal(f.gameEngine.currentMode.players.length, 0);
});

test("real sockets: pixel reveal pauses for everyone, restores on reconnect and resumes after wrong answers", async t => {
  const f = await fixture(t);
  const alice = await f.connect();
  await f.join(alice, "alice", "Alice");
  await f.select("pixel");
  await new Promise(resolve => setTimeout(resolve, 100));
  let state = waitFor(f.admin, "admin_state", s => s.buzzedPlayer?.id === "alice");
  alice.emit("player_action", { action: "buzz" });
  const paused = (await state).pixelReveal;
  assert.equal(paused.running, false);
  assert.ok(paused.elapsedMs >= 100);
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.deepEqual(f.gameEngine.getState().pixelReveal, paused);
  const otherAdmin = await f.connect();
  state = waitFor(otherAdmin, "admin_state", s => s.mode === "pixel");
  await otherAdmin.timeout(2000).emitWithAck("admin_join", { roomCode: f.roomCode, hostKey: f.hostKey });
  assert.deepEqual((await state).pixelReveal, paused);
  state = waitFor(f.admin, "admin_state", s => s.pixelReveal?.running);
  f.admin.emit("admin_action", "wrong");
  assert.ok((await state).blockedPlayers.includes("alice"));
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.ok(f.gameEngine.getState().pixelReveal.elapsedMs > paused.elapsedMs);
  const oldMode = f.gameEngine.currentMode;
  await f.select("estimate");
  assert.equal(oldMode.revealTimeout, null);
  assert.equal(f.gameEngine.getState().mode, "estimate");
  assert.equal(f.gameEngine.currentMode.currentIndex, 0);
});

test("real sockets: pixel awards time-based points on the server and broadcasts the score", async t => {
  const f = await fixture(t);
  const alice = await f.connect();
  await f.join(alice, "alice", "Alice");
  await f.select("pixel");
  const mode = f.gameEngine.currentMode;
  mode.pauseReveal();
  mode.elapsedMs = 15000;
  mode.resumeReveal();
  const buzz = waitFor(f.admin, "admin_state", state => state.buzzedPlayer?.id === "alice");
  alice.emit("player_action", { action: "buzz", points: 100, elapsedMs: 0 });
  await buzz;
  const result = waitFor(alice, "game_state", state => state.imageStep === 3);
  f.admin.emit("admin_action", "correct");
  assert.equal((await result).players.find(player => player.id === "alice").points, 2);
  assert.equal(f.gameEngine.getState().players.find(player => player.id === "alice").points, 2);
});

test("two groups have separate modes, identities, points, timers, leaderboards and broadcasts", async t => {
  const f = await fixture(t);
  const adminB = await f.connect();
  const roomB = await adminB.timeout(2000).emitWithAck("room_create", { hostName: "Host" });
  assert.equal(roomB.success, true);
  assert.notEqual(roomB.roomCode, f.roomCode);
  assert.notEqual(roomB.hostKey, f.hostKey);
  const engineB = f.getRoom(roomB.roomCode).gameEngine;
  const aliceA = await f.connect();
  const aliceB = await f.connect();
  const observer = await f.connect();
  const aStates = [], bStates = [], bTimers = [], bLeaderboards = [], outsiderEvents = [];
  aliceA.on("game_state", state => aStates.push(state));
  aliceB.on("game_state", state => bStates.push(state));
  for (const event of ["game_state", "admin_state", "players_update", "timer_update", "leaderboard_toggle"]) observer.on(event, () => outsiderEvents.push(event));
  assert.equal((await f.join(aliceA, "alice", "Alice")).success, true);
  assert.equal((await f.join(aliceB, "alice", "Alice", undefined, roomB.roomCode)).success, true);
  await f.select("estimate");
  let changed = waitFor(adminB, "admin_state", state => state.mode === "pixel");
  adminB.emit("admin_select_mode", { modeName: "pixel", roomCode: f.roomCode });
  await changed;
  changed = waitFor(adminB, "admin_state", state => state.mode === "pixel" && state.screen === "question");
  adminB.emit("admin_action", "start_pixel");
  await changed;
  assert.equal(f.gameEngine.getState().mode, "estimate");
  assert.equal(engineB.getState().mode, "pixel");
  changed = waitFor(f.admin, "admin_state", state => state.players[0]?.points === 7);
  f.admin.emit("admin_change_points", { playerId: "alice", amount: 7, roomCode: roomB.roomCode });
  await changed;
  assert.equal(engineB.getState().players[0].points, 0);
  changed = waitFor(f.admin, "admin_state", state => state.answers.alice?.answer === 42);
  aliceA.emit("player_action", { action: "answer", value: 42, roomCode: roomB.roomCode });
  await changed;
  changed = waitFor(adminB, "admin_state", state => state.buzzedPlayer?.id === "alice");
  aliceB.emit("player_action", { action: "buzz", roomCode: f.roomCode });
  await changed;
  assert.equal(f.gameEngine.currentMode.answers.alice.answer, 42);
  aliceB.on("timer_update", seconds => bTimers.push(seconds));
  aliceB.on("leaderboard_toggle", state => bLeaderboards.push(state));
  const timer = waitFor(aliceA, "timer_update", seconds => seconds === 5);
  f.admin.emit("admin_start_timer", 5);
  await timer;
  const leaderboard = waitFor(aliceA, "leaderboard_toggle", Boolean);
  f.admin.emit("admin_toggle_leaderboard", true);
  await leaderboard;
  observer.emit("admin_action", { action: "lobby", roomCode: roomB.roomCode });
  observer.emit("player_action", { action: "answer", playerId: "alice", roomCode: f.roomCode, value: 999 });
  changed = waitFor(f.admin, "admin_state", state => state.screen === "lobby");
  f.admin.emit("admin_action", { action: "lobby", roomCode: roomB.roomCode });
  await changed;
  assert.equal(engineB.getState().mode, "pixel");
  assert.equal(engineB.currentMode.buzzedPlayer.id, "alice");
  assert.deepEqual(bTimers, []);
  assert.deepEqual(bLeaderboards, []);
  assert.deepEqual(outsiderEvents, []);
  assert.ok(aStates.every(state => state.roomCode === f.roomCode));
  assert.ok(bStates.every(state => state.roomCode === roomB.roomCode));
  for (const state of [...aStates, ...bStates]) {
    assert.ok(!JSON.stringify(state).includes(f.hostKey));
    assert.ok(!JSON.stringify(state).includes(roomB.hostKey));
  }
});

test("rooms can be created without a server key; host keys and failed switches stay isolated", async t => {
  const f = await fixture(t);
  const guest = await f.connect();
  const roomB = await guest.timeout(2000).emitWithAck("room_create", { hostName: "Second host" });
  assert.equal(roomB.success, true);
  assert.notEqual(roomB.hostKey, f.hostKey);
  assert.equal((await guest.timeout(2000).emitWithAck("admin_join", { roomCode: f.roomCode, hostKey: roomB.hostKey })).success, false);
  assert.equal((await guest.timeout(2000).emitWithAck("admin_join", { roomCode: f.roomCode })).success, false);
  assert.equal((await guest.timeout(2000).emitWithAck("player_join", { roomCode: "XXXXXX", name: "Alice" })).success, false);
  const state = waitFor(guest, "admin_state", state => state.mode === "test");
  guest.emit("admin_select_mode", "test");
  assert.equal((await state).roomCode, roomB.roomCode);
  assert.equal(f.gameEngine.getState().screen, "lobby");
  const secondAdmin = await f.connect();
  assert.equal((await secondAdmin.timeout(2000).emitWithAck("admin_join", { roomCode: f.roomCode.toLowerCase(), hostKey: f.hostKey })).success, true);
});

test("kicks and bans affect only their room; explicit room switches remove old memberships", async t => {
  const f = await fixture(t);
  const adminB = await f.connect();
  const roomB = await adminB.timeout(2000).emitWithAck("room_create", { hostName: "Host" });
  const player = await f.connect();
  await f.join(player, "visitor", "Visitor");
  const kicked = waitFor(player, "kicked");
  f.admin.emit("admin_delete_player", "visitor");
  await kicked;
  assert.equal((await f.join(player, "visitor", "Visitor")).success, false);
  assert.equal((await f.join(player, "visitor", "Visitor", undefined, roomB.roomCode)).success, true);
  assert.equal(f.getRoom(roomB.roomCode).players.size, 1);
  const other = await f.connect();
  await f.join(other, "other", "Other");
  const gone = waitFor(f.admin, "players_update", list => list.length === 0);
  assert.equal((await f.join(other, "other", "Other", undefined, roomB.roomCode)).success, true);
  await gone;
  assert.equal(f.getRoom(roomB.roomCode).players.size, 2);
  assert.equal((await other.timeout(2000).emitWithAck("room_leave", {})).success, true);
  assert.equal(f.getRoom(roomB.roomCode).players.size, 1);
});

test("empty rooms expire with all timers disposed; occupied rooms stay and creation is bounded", async t => {
  const f = await fixture(t, { reconnectMs: 10, roomIdleMs: 100, maxRooms: 2 });
  const adminB = await f.connect();
  const roomB = await adminB.timeout(2000).emitWithAck("room_create", { hostName: "Host" });
  const third = await f.connect();
  assert.equal((await third.timeout(2000).emitWithAck("room_create", { hostName: "Host" })).success, false);
  const oldRoom = f.getRoom(f.roomCode);
  await f.select("slf");
  const player = await f.connect();
  await f.join(player, "alice", "Alice");
  const running = waitFor(f.admin, "admin_state", state => state.firstFinishPlayerId === "alice");
  player.emit("player_action", { action: "slf_finish", answers: {} });
  await running;
  const oldMode = f.gameEngine.currentMode;
  const ticking = waitFor(player, "timer_update");
  f.admin.emit("admin_start_timer", 10);
  await ticking;
  player.disconnect();
  f.admin.disconnect();
  for (let i = 0; i < 50 && f.getRoom(f.roomCode); i++) await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(f.getRoom(f.roomCode), undefined);
  assert.equal(oldMode.lockTimer, null);
  assert.equal(oldMode.graceInterval, null);
  assert.equal(oldRoom.timerInterval, null);
  assert.ok(f.getRoom(roomB.roomCode));
  assert.equal((await third.timeout(2000).emitWithAck("admin_join", { roomCode: f.roomCode, hostKey: f.hostKey })).success, false);
  assert.equal((await third.timeout(2000).emitWithAck("room_create", { hostName: "Host" })).success, true);
});
