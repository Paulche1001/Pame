const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { createGameEngine } = require("../backend/src/gameEngine");

function fixture() {
  const events = [];
  const io = {
    emit(event, state) { events.push({ event, state }); },
    to(target) { return { emit(event, state) { events.push({ target, event, state: structuredClone(state) }); } }; },
  };
  const players = ["Alice", "Bob", "Chris"].map((name, i) => ({ id: `p${i}`, socketId: `s${i}`, name, points: 0, playerToken: "private-token" }));
  const engine = createGameEngine();
  engine.setPlayers(players);
  const select = (mode, options = {}, startPrepared = true) => {
    const selected = engine.selectMode(mode, io, { adminName: "Host", ...options });
    const startAction = { pixel: "start_pixel", estimate: "start_estimate", whatis: "start_whatis" }[mode];
    if (selected && startAction && startPrepared) engine.handleAdminAction(startAction);
    return selected;
  };
  const action = (index, payload) => engine.handlePlayerAction({ id: `s${index}` }, payload);
  return { engine, players, events, select, action };
}

test("all mode selections start, retain their state and return to the lobby", () => {
  const f = fixture();
  for (const mode of ["estimate", "pixel", "whois_emojis", "guessthebeer", "whatis", "slf", "test", "imposter", "drinking", "montagsmaler"]) {
    assert.equal(f.select(mode), true, mode);
    assert.ok(f.engine.currentMode);
    assert.notEqual(f.engine.getState().screen, "lobby");
    assert.equal(f.engine.currentMode.players, f.players);
    for (const event of f.events) {
      if (event.state) assert.equal(JSON.stringify(event.state).includes("private-token"), false);
      if (event.event === "admin_state") assert.equal(event.target, "admins");
    }
    f.engine.handleAdminAction({ action: "lobby" });
    assert.equal(f.engine.currentMode, null);
    assert.equal(f.engine.getState().screen, "lobby");
    assert.equal(f.engine.getState().mode, null);
  }
});

test("late joins and removals update every mode; invalid selections leave the current game intact", () => {
  const f = fixture();
  for (const name of ["estimate", "pixel", "whatis", "slf", "test", "imposter", "drinking"]) {
    f.engine.setPlayers(f.players);
    f.select(name);
    const late = { id: "late", socketId: "late-socket", name: "Dana", points: 0 };
    f.engine.setPlayers([...f.players, late]);
    assert.ok(f.engine.getState().players.some(p => p.id === "late"), name);
    assert.ok(f.engine.currentMode.players.some(p => p.id === "late"), name);
    f.engine.setPlayers([late]);
    const expected = name === "whatis" ? ["late", f.engine.currentMode.host.id] : ["late"];
    assert.deepEqual(f.engine.getState().players.map(p => p.id), expected);
    const previous = f.engine.currentMode;
    assert.equal(f.select("__proto__"), false);
    assert.equal(f.engine.currentMode, previous);
  }
});

test("estimate: preparation hides the question, ignores early actions and starts the selected questions exactly once", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const f = fixture();
  f.select("estimate", { questionCount: 2, setKey: "traben_trabach" }, false);
  const mode = f.engine.currentMode;
  const selectedQuestions = [...mode.questions];
  for (const role of ["admin", "player"]) {
    const state = f.engine.getState({ role, playerId: "p0" });
    assert.equal(state.screen, "intro");
    assert.equal(state.mode, "estimate");
    assert.equal(state.totalQuestions, 2);
    assert.equal(state.question, null);
    assert.equal(state.correctAnswer, null);
    assert.deepEqual(state.answers, {});
  }
  f.action(0, { action: "answer", value: 1500 });
  f.action(0, { action: "start_estimate" });
  f.engine.handleAdminAction("reveal");
  f.engine.handleAdminAction("next");
  t.mock.timers.tick(300000);
  assert.equal(mode.getState().screen, "intro");
  assert.equal(mode.currentIndex, 0);
  assert.deepEqual(mode.answers, {});
  assert.deepEqual(f.players.map(player => player.points), [0, 0, 0]);
  f.engine.handleAdminAction("start_estimate");
  assert.equal(mode.getState().screen, "question");
  assert.equal(mode.getState().question, selectedQuestions[0].question);
  assert.equal(mode.getState({ role: "player" }).correctAnswer, null);
  f.action(0, { action: "answer", value: 0 });
  f.engine.handleAdminAction("start_estimate");
  assert.equal(mode.answers.p0.answer, 0, "A duplicate start preserves submitted answers");
  assert.deepEqual(mode.questions, selectedQuestions);
  f.engine.handleAdminAction("reveal");
  t.mock.timers.tick(4000);
  f.engine.handleAdminAction("next");
  assert.equal(mode.getState().question, selectedQuestions[1].question);
  f.engine.handleAdminAction("reveal");
  t.mock.timers.tick(4000);
  f.engine.handleAdminAction("next");
  assert.equal(mode.getState().screen, "end");
  f.engine.handleAdminAction("start_estimate");
  assert.equal(mode.getState().screen, "end");
});

test("estimate: preparation reports the actual configured count for every existing question set and can return to the lobby", () => {
  const f = fixture();
  for (const [setKey, questionCount] of [["classic", 1], ["traben_trabach", 3], ["eigene", 5], ["eigene", 50]]) {
    f.select("estimate", { setKey, questionCount }, false);
    assert.equal(f.engine.getState().totalQuestions, f.engine.currentMode.questions.length);
    assert.equal(f.engine.getState().screen, "intro");
    assert.ok(f.engine.getState().totalQuestions <= questionCount);
    f.engine.handleAdminAction("lobby");
    assert.equal(f.engine.currentMode, null);
    assert.equal(f.engine.getState().screen, "lobby");
    assert.deepEqual(f.players.map(player => player.points), [0, 0, 0]);
  }
});

test("estimate: identity, finite answers, zero, tie scoring, idempotent reveal and complete round", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const f = fixture();
  f.select("estimate", { questionCount: 1 });
  const mode = f.engine.currentMode;
  mode.questions = [{ question: "Zero?", answer: 0 }];
  for (const value of ["", " ", null, {}, Infinity, "NaN"]) f.action(0, { action: "answer", value });
  assert.deepEqual(mode.answers, {});
  f.action(0, { action: "answer", playerId: "p1", value: 0 });
  f.action(1, { action: "answer", value: 0 });
  f.action(2, { action: "answer", value: 5 });
  assert.equal(mode.answers.p0.answer, 0);
  assert.equal(f.engine.getState({ role: "player", playerId: "p0" }).correctAnswer, null);
  assert.deepEqual(Object.keys(f.engine.getState({ role: "player", playerId: "p0" }).answers), ["p0"]);
  assert.equal(f.engine.getState({ role: "admin" }).correctAnswer, 0);
  f.engine.handleAdminAction({ action: "reveal" });
  assert.deepEqual(f.players.map(p => p.points), [3, 3, 1]);
  f.engine.handleAdminAction({ action: "reveal" });
  f.action(0, { action: "answer", value: 999 });
  assert.equal(mode.answers.p0.answer, 0);
  assert.deepEqual(f.players.map(p => p.points), [3, 3, 1]);
  t.mock.timers.tick(4000);
  assert.deepEqual(mode.getState().results.map(p => [p.rank, p.deviation, p.points]), [[1, 0, 3], [1, 0, 3], [3, 5, 1]]);
  f.engine.handleAdminAction({ action: "next" });
  assert.equal(f.engine.getState().screen, "end");
  assert.doesNotThrow(() => f.action(0, { action: "answer", value: 42 }));
});

test("estimate: all viewers share the anonymous scale, solution and ranking, including reconnects", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const f = fixture();
  f.select("estimate", { questionCount: 2 });
  const mode = f.engine.currentMode;
  mode.questions = [{ question: "Strecke?", answer: 42.7, unit: "km" }, { question: "Anzahl?", answer: 3 }];
  const player = () => f.engine.getState({ role: "player", playerId: "p0" });
  const admin = () => f.engine.getState({ role: "admin" });
  f.action(0, { action: "answer", value: -5 });
  f.action(1, { action: "answer", value: 42.7 });
  f.action(2, { action: "answer", value: 42.7 });
  assert.equal(player().submittedCount, 3);
  assert.equal(player().unit, "km");
  assert.equal(player().questionNumber, 1);
  assert.deepEqual(Object.keys(player().answers), ["p0"]);
  f.engine.handleAdminAction("reveal");
  f.engine.handleAdminAction("next");
  for (const view of [player(), admin()]) {
    assert.equal(view.revealPhase, "guesses");
    assert.deepEqual(view.guesses, [-5, 42.7, 42.7]);
    assert.deepEqual(view.answers, {});
    assert.equal(view.correctAnswer, null);
    assert.equal(view.results, undefined);
    assert.ok(view.range.min <= -5 && view.range.max >= 42.7);
  }
  t.mock.timers.tick(1800);
  assert.equal(player().revealPhase, "solution");
  assert.equal(player().correctAnswer, 42.7);
  assert.equal(admin().results, undefined);
  f.engine.setPlayers(f.players.slice(0, 2));
  t.mock.timers.tick(2199);
  assert.equal(player().revealPhase, "solution");
  t.mock.timers.tick(1);
  assert.equal(player().revealPhase, "ranking");
  assert.deepEqual(player().results, admin().results);
  assert.deepEqual(player().results.map(p => p.rank), [1, 1, 3]);
  f.engine.handleAdminAction("next");
  assert.equal(player().unit, null);
  assert.equal(player().questionNumber, 2);
  assert.equal(player().revealPhase, null);
  f.engine.handleAdminAction("reveal");
  t.mock.timers.tick(2000);
  f.engine.handleAdminAction("lobby");
  const count = f.events.length;
  t.mock.timers.tick(4000);
  assert.equal(f.events.length, count);
  assert.equal(mode.revealTimer, null);
});

test("Guess the Year: all 36 years are unique and future hints stay private until revealed", () => {
  const f = fixture();
  const years = require("../backend/src/questions/guessTheYear.json");
  assert.deepEqual(years.map(q => q.title), Array.from({ length: 36 }, (_, i) => String(1990 + i)));
  assert.ok(years.every(q => q.hints.length === 4 && q.hints.every(hint => hint.trim())));
  f.select("guesstheyear", { questionCount: 50 });
  const mode = f.engine.currentMode;
  assert.equal(new Set(mode.questions.map(q => q.title)).size, 36);
  const player = () => f.engine.getState({ role: "player", playerId: "p0" });
  for (const [index, q] of mode.questions.entries()) {
    const host = f.engine.getState({ role: "admin" });
    assert.equal(host.title, q.title);
    assert.equal(player().round, index + 1);
    assert.equal(player().maxRounds, 36);
    for (let step = 0; step < 4; step++) {
      assert.equal(player().title, null);
      assert.deepEqual(player().hints, q.hints.slice(0, step + 1));
      if (index === 0) break;
      if (step < 3) f.engine.handleAdminAction("next_hint");
    }
    f.engine.handleAdminAction("reveal_year");
    assert.equal(player().title, q.title);
    assert.deepEqual(player().hints, q.hints);
    f.engine.handleAdminAction("next_hint");
  }
  assert.equal(player().screen, "end");
  assert.deepEqual(f.players.map(p => p.points), [0, 0, 0]);
});

for (const modeName of ["pixel", "whois_emojis", "guessthebeer", "guesstheyear"]) {
  test(`${modeName}: first buzzer, blocking, exactly three points, reveal, all questions, safe end state`, () => {
    const f = fixture();
    f.select(modeName);
    const mode = f.engine.currentMode;
    const next = modeName === "pixel" ? "next_image" : "next_hint";
    const initial = f.engine.getState({ role: "player", playerId: "p0" });
    assert.equal(initial.title, null);
    if (modeName !== "pixel") assert.equal(initial.hints.length, 1);
    f.action(0, { action: "buzz" });
    f.action(1, { action: "buzz" });
    assert.equal(mode.buzzedPlayer.id, "p0");
    f.engine.handleAdminAction("wrong");
    f.action(0, { action: "buzz" });
    assert.equal(mode.buzzedPlayer, null);
    f.action(1, { action: "buzz" });
    f.engine.handleAdminAction("correct");
    f.engine.handleAdminAction("correct");
    assert.equal(f.players[1].points, 3);
    assert.equal(mode.buzzedPlayer, null);
    assert.ok(f.engine.getState({ role: "player", playerId: "p0" }).title);
    f.engine.handleAdminAction(next);
    assert.equal(mode.blockedPlayers.size, 0);
    let limit = 100;
    while (f.engine.getState().screen !== "end" && limit--) {
      if (modeName === "pixel") f.engine.handleAdminAction("reveal_image");
      f.engine.handleAdminAction(next);
    }
    assert.ok(limit > 0);
    assert.doesNotThrow(() => f.engine.handleAdminAction(next));
    assert.doesNotThrow(() => f.action(0, { action: "buzz" }));
  });
}

test("pixel: preparation hides the first image, ignores game actions and waits for an explicit start", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const f = fixture();
  t.after(() => f.engine.disposeMode());
  f.select("pixel", { questionCount: 3 }, false);
  const mode = f.engine.currentMode;
  assert.equal(mode.revealTimeout, null);
  for (const role of ["admin", "player"]) {
    const state = f.engine.getState({ role });
    assert.equal(state.screen, "intro");
    assert.equal(state.image, null);
    assert.equal(state.title, null);
    assert.equal(state.imageCredit, null);
    assert.equal(state.totalImages, 3);
    assert.equal(state.currentImage, 0);
  }
  t.mock.timers.tick(300000);
  f.action(0, { action: "buzz" });
  for (const action of ["correct", "wrong", "next_image", "reveal_image"]) f.engine.handleAdminAction(action);
  assert.equal(mode.currentIndex, 0);
  assert.equal(mode.buzzedPlayer, null);
  assert.deepEqual(mode.getState().pixelReveal, { durationMs: 30000, elapsedMs: 0, running: false });
  f.engine.handleAdminAction("start_pixel");
  assert.equal(mode.getState().screen, "question");
  assert.equal(mode.getState().currentImage, 1);
  t.mock.timers.tick(1500);
  f.engine.handleAdminAction("start_pixel");
  assert.equal(mode.getState().pixelReveal.elapsedMs, 1500, "Repeated start does not reset the round");
  f.action(0, { action: "buzz" });
  f.engine.handleAdminAction("correct");
  f.engine.handleAdminAction("next_image");
  assert.equal(mode.getState().currentImage, 2);
  t.mock.timers.tick(30000);
  f.engine.handleAdminAction("next_image");
  assert.equal(mode.getState().currentImage, 3);
  t.mock.timers.tick(30000);
  f.engine.handleAdminAction("next_image");
  assert.equal(mode.getState().screen, "end");
  assert.equal(mode.revealTimeout, null);
  assert.equal(f.players[0].points, 3);
});

test("pixel: image counts follow the selection and are bounded by the available question bank", () => {
  const f = fixture();
  const available = require("../backend/src/questions/pixelPictures.json").length;
  assert.equal(f.engine.getState({ role: "admin" }).pixelImageCount, available);
  assert.equal(f.engine.getState({ role: "player" }).pixelImageCount, undefined);
  for (const [count, expected] of [[1, 1], [3, 3], [available, available], [999999, available], [0, 1], ["bad", 5]]) {
    f.select("pixel", { questionCount: count }, false);
    assert.equal(f.engine.currentMode.questions.length, expected);
    assert.equal(f.engine.getState().totalImages, expected);
    assert.equal(new Set(f.engine.currentMode.questions.map(question => question.id)).size, expected);
  }
  f.engine.disposeMode();
});

test("pixel: 30-second reveal pauses on buzz, resumes after wrong answers and resolves exactly once", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const f = fixture();
  t.after(() => f.engine.disposeMode());
  f.select("pixel");
  const mode = f.engine.currentMode;
  const original = mode.questions[0].image;
  assert.equal(typeof original, "string");
  assert.deepEqual(mode.getState().pixelReveal, { durationMs: 30000, elapsedMs: 0, running: true });
  t.mock.timers.tick(7500);
  assert.equal(mode.getState().image, original);
  assert.equal(mode.getState().pixelReveal.elapsedMs, 7500);
  assert.equal(mode.getState({ role: "player" }).title, null);
  f.action(0, { action: "buzz" });
  const paused = mode.getState().pixelReveal;
  assert.equal(paused.running, false);
  t.mock.timers.tick(40000);
  assert.deepEqual(mode.getState().pixelReveal, paused);
  f.action(1, { action: "buzz" });
  assert.equal(mode.buzzedPlayer.id, "p0");
  f.engine.handleAdminAction("wrong");
  assert.equal(mode.getState().pixelReveal.running, true);
  t.mock.timers.tick(1000);
  assert.equal(mode.getState().pixelReveal.elapsedMs, 8500);
  f.action(0, { action: "buzz" });
  assert.equal(mode.buzzedPlayer, null, "Blocked player cannot pause the reveal again");
  f.action(1, { action: "buzz" });
  f.engine.handleAdminAction("correct");
  f.engine.handleAdminAction("correct");
  assert.equal(f.players[1].points, 3);
  assert.deepEqual(mode.getState().pixelReveal, { durationMs: 30000, elapsedMs: 30000, running: false });
  t.mock.timers.tick(60000);
  assert.equal(mode.currentIndex, 0);
  f.engine.handleAdminAction("next_image");
  assert.equal(mode.currentIndex, 1);
  assert.equal(mode.blockedPlayers.size, 0);
  t.mock.timers.tick(29999);
  assert.equal(mode.getState({ role: "player" }).title, null);
  t.mock.timers.tick(1);
  assert.equal(mode.step, 3);
  assert.ok(mode.getState({ role: "player" }).title);
  f.action(0, { action: "buzz" });
  assert.equal(mode.buzzedPlayer, null);
});

test("pixel: 3/2/1 scoring follows buzz time at both boundaries and ignores the judging pause", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  for (const [elapsedMs, expected] of [[0, 3], [9999, 3], [10000, 2], [19999, 2], [20000, 1], [29999, 1]]) {
    const f = fixture();
    f.select("pixel");
    t.mock.timers.tick(elapsedMs);
    f.action(0, { action: "buzz" });
    t.mock.timers.tick(45000);
    f.engine.handleAdminAction("correct");
    f.engine.handleAdminAction("correct");
    assert.equal(f.players[0].points, expected, `Buzz after ${elapsedMs}ms`);
    assert.equal(f.engine.getState().imageStep, 3);
    f.engine.disposeMode();
  }
});

test("pixel: wrong answers preserve scores, resumed time determines points and each new image resets the clock", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const f = fixture();
  t.after(() => f.engine.disposeMode());
  f.select("pixel");
  t.mock.timers.tick(9000);
  f.action(0, { action: "buzz" });
  t.mock.timers.tick(20000);
  f.engine.handleAdminAction("wrong");
  assert.equal(f.players[0].points, 0);
  t.mock.timers.tick(1001);
  f.action(1, { action: "buzz" });
  t.mock.timers.tick(30000);
  f.engine.handleAdminAction("correct");
  assert.equal(f.players[1].points, 2);
  f.engine.handleAdminAction("next_image");
  f.action(1, { action: "buzz" });
  f.engine.handleAdminAction("correct");
  assert.equal(f.players[1].points, 5);
  f.engine.handleAdminAction("next_image");
  t.mock.timers.tick(30000);
  f.action(1, { action: "buzz" });
  f.engine.handleAdminAction("correct");
  assert.equal(f.players[1].points, 5, "Expired image cannot award points");
  f.engine.handleAdminAction("next_image");
  f.engine.handleAdminAction("reveal_image");
  f.engine.handleAdminAction("correct");
  assert.equal(f.players[1].points, 5, "Manual reveal cannot award points");
});

test("pixel: removing the buzzed player resumes; leaving or replacing the mode cancels its animation", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const f = fixture();
  t.after(() => f.engine.disposeMode());
  f.select("pixel");
  const mode = f.engine.currentMode;
  t.mock.timers.tick(3000);
  f.action(0, { action: "buzz" });
  f.engine.setPlayers(f.players.slice(1));
  assert.equal(mode.getState().pixelReveal.running, true);
  t.mock.timers.tick(1000);
  assert.equal(mode.getState().pixelReveal.elapsedMs, 4000);
  f.select("estimate");
  assert.equal(mode.revealTimeout, null);
  const eventCount = f.events.length;
  t.mock.timers.tick(60000);
  assert.equal(f.events.length, eventCount);
  assert.equal(f.engine.getState().mode, "estimate");
  f.select("pixel");
  const nextMode = f.engine.currentMode;
  f.engine.handleAdminAction("lobby");
  assert.equal(nextMode.revealTimeout, null);
  t.mock.timers.tick(30000);
  assert.equal(f.engine.getState().screen, "lobby");
});

test("WhatIs: preparation hides the first question and rejects answers, votes and reveals until the host starts", () => {
  const f = fixture();
  f.select("whatis", {}, false);
  const mode = f.engine.currentMode;
  const selectedQuestions = [...mode.questions];
  for (const role of ["admin", "player"]) {
    const state = f.engine.getState({ role, playerId: "p0" });
    assert.equal(state.mode, "whatis");
    assert.equal(state.screen, "intro");
    assert.equal(state.totalQuestions, selectedQuestions.length);
    assert.equal(state.question, null);
    assert.equal(state.correctAnswerId, null);
    assert.deepEqual(state.answers, {});
    assert.deepEqual(state.votes, {});
  }
  f.action(0, { action: "submit_fake", value: "Too early" });
  f.action(0, { action: "select_answer", value: "p0" });
  f.action(0, { action: "start_whatis" });
  for (const action of ["reveal", "reveal_answer", "next"]) f.engine.handleAdminAction({ action, answerId: "p0" });
  assert.equal(mode.getState().screen, "intro");
  assert.equal(mode.currentIndex, 0);
  assert.equal(mode.scored, false);
  assert.deepEqual(mode.answers, {});
  assert.deepEqual(f.players.map(player => player.points), [0, 0, 0]);
  f.engine.handleAdminAction("start_whatis");
  assert.equal(mode.getState().screen, "fake");
  assert.equal(mode.getState().question, selectedQuestions[0].quest);
  f.action(0, { action: "submit_fake", value: "A convincing bluff" });
  f.engine.handleAdminAction("start_whatis");
  assert.equal(mode.answers.p0.answer, "A convincing bluff");
  assert.deepEqual(mode.questions, selectedQuestions, "Start reuses the already selected questions");
  f.engine.handleAdminAction("reveal");
  f.action(0, { action: "select_answer", value: mode.correctId });
  f.engine.handleAdminAction("start_whatis");
  assert.equal(mode.getState().screen, "select", "Repeated start cannot reset voting");
  assert.equal(mode.votes.p0, mode.correctId);
  f.engine.handleAdminAction("next");
  assert.equal(mode.getState().screen, "fake");
  assert.equal(mode.getState().question, selectedQuestions[1].quest);
  assert.equal(f.players[0].points, 2);
  while (mode.currentIndex < selectedQuestions.length) f.engine.handleAdminAction("next");
  assert.equal(mode.getState().screen, "end");
  f.engine.handleAdminAction("start_whatis");
  assert.equal(mode.getState().screen, "end");
});

test("WhatIs: opaque options hide authors/solution, voting closes on reveal, original 2/1 scoring", () => {
  const f = fixture();
  f.select("whatis");
  f.action(0, { action: "submit_fake", value: "Fake A" });
  f.action(1, { action: "submit_fake", value: "Fake B" });
  const hostView = () => f.engine.getState({ role: "admin" });
  const hostId = hostView().hostId;
  assert.deepEqual(hostView().answers, {});
  assert.equal(hostView().submittedCount, 2);
  f.engine.handleAdminAction({ action: "submit_fake", playerId: "p0", value: "Host bluff" });
  assert.deepEqual(Object.keys(hostView().answers), [hostId]);
  f.engine.setPlayers([...f.players]);
  assert.equal(hostView().answers[hostId].answer, "Host bluff");
  assert.deepEqual(Object.keys(f.engine.getState({ role: "player", playerId: "p0" }).answers), ["p0"]);
  f.engine.handleAdminAction({ action: "reveal" });
  const mode = f.engine.currentMode;
  const playerState = f.engine.getState({ role: "player", playerId: "p0" });
  assert.equal(playerState.correctAnswerId, null);
  assert.equal(hostView().correctAnswerId, null);
  assert.ok(Object.values(hostView().answers).every(a => a.author === undefined && a.name === undefined));
  assert.ok(!Object.hasOwn(playerState.answers, "correct"));
  assert.ok(Object.values(playerState.answers).every(a => a.author === undefined));
  const fakeA = Object.keys(mode.answers).find(id => mode.answers[id].author === "p0");
  f.action(0, { action: "select_answer", value: mode.correctId });
  f.action(1, { action: "select_answer", value: fakeA });
  const hostBluff = Object.keys(mode.answers).find(id => mode.answers[id].author === hostId);
  f.action(2, { action: "select_answer", value: hostBluff });
  f.engine.handleAdminAction({ action: "select_answer", value: mode.correctId });
  assert.deepEqual(hostView().votes, { [hostId]: mode.correctId });
  assert.equal(hostView().voteCount, 4);
  assert.deepEqual(f.engine.getState({ role: "player", playerId: "p1" }).votes, { p1: fakeA });
  f.action(2, { action: "select_answer", value: "invalid" });
  assert.equal(mode.votes.p2, hostBluff);
  f.engine.handleAdminAction({ action: "reveal_answer", answerId: mode.correctId });
  assert.equal(hostView().correctAnswerId, mode.correctId);
  assert.equal(hostView().votes.p0, mode.correctId);
  assert.equal(hostView().votes.p2, undefined);
  f.engine.handleAdminAction({ action: "select_answer", value: fakeA });
  assert.equal(mode.votes[hostId], mode.correctId);
  f.engine.handleAdminAction({ action: "reveal_answer", answerId: hostBluff });
  assert.equal(hostView().answers[hostBluff].name, "Host");
  f.action(0, { action: "select_answer", value: fakeA });
  assert.equal(mode.votes.p0, mode.correctId);
  f.engine.handleAdminAction({ action: "next" });
  assert.deepEqual(f.players.map(p => p.points), [3, 0, 0]);
  assert.equal(hostView().players.find(p => p.id === hostId).points, 3);
  for (let i = 0; i < 10; i++) f.engine.handleAdminAction({ action: "next" });
  assert.equal(f.engine.getState().screen, "end");
});

test("SLF: finished answers lock, private drafts, idempotent and adjustable 0/1/2 points, timer cleanup", () => {
  const f = fixture();
  f.select("slf", { categories: ["Stadt"], rounds: 1 });
  const mode = f.engine.currentMode;
  f.action(0, { action: "slf_submit", answers: { Stadt: "Berlin" } });
  assert.deepEqual(f.engine.getState({ role: "player", playerId: "p1" }).submissions.p0.answers, {});
  f.action(0, { action: "slf_finish", answers: { Stadt: "Berlin" } });
  f.action(0, { action: "slf_submit", answers: { Stadt: "Changed" } });
  assert.equal(mode.submissions.p0.answers.Stadt, "Berlin");
  assert.ok(mode.lockTimer);
  f.engine.handleAdminAction({ action: "slf_lock" });
  assert.equal(mode.lockTimer, null);
  assert.equal(mode.graceInterval, null);
  for (const [i, mark] of ["correct", "dup", "wrong"].entries()) {
    f.engine.handleAdminAction({ action: "slf_mark", category: "Stadt", playerId: `p${i}`, mark });
  }
  f.engine.handleAdminAction({ action: "slf_finalize_round" });
  f.engine.handleAdminAction({ action: "slf_finalize_round" });
  assert.deepEqual(f.players.map(p => p.points), [2, 1, 0]);
  f.engine.handleAdminAction({ action: "slf_mark", category: "Stadt", playerId: "p0", mark: "dup" });
  f.engine.handleAdminAction({ action: "slf_next_round" });
  assert.deepEqual(f.players.map(p => p.points), [1, 1, 0]);
  assert.equal(f.engine.getState().screen, "end");
  f.select("slf");
  f.action(0, { action: "slf_finish", answers: {} });
  const old = f.engine.currentMode;
  f.select("estimate");
  assert.equal(old.lockTimer, null);
  assert.equal(old.graceInterval, null);
});

test("Imposter: only own role/word, valid live voting, tie, eviction and win, complete word set", () => {
  const f = fixture();
  f.select("imposter");
  const mode = f.engine.currentMode;
  mode.imposters = new Set(["Alice"]);
  const imposter = f.engine.getState({ role: "player", playerId: "p0" });
  const crew = f.engine.getState({ role: "player", playerId: "p1" });
  assert.equal(imposter.isImposter, true);
  assert.equal(imposter.word, null);
  assert.ok(crew.word);
  assert.equal(crew.imposters, undefined);
  assert.equal(f.engine.getState({ role: "admin" }).isImposter, false);
  f.action(0, { action: "select_player", value: "Bob" });
  assert.equal(mode.selectedPlayers.size, 0);
  f.engine.handleAdminAction({ action: "start_selection" });
  f.action(0, { action: "select_player", value: "Bob" });
  f.action(1, { action: "select_player", value: "Alice" });
  f.engine.handleAdminAction({ action: "vote_imposter" });
  assert.equal(mode.kicked.size, 0);
  f.action(2, { action: "select_player", voterName: "Alice", value: "Alice" });
  f.engine.handleAdminAction({ action: "vote_imposter" });
  assert.ok(mode.kicked.has("Alice"));
  assert.equal(mode.crewmatesWin, true);
  f.action(0, { action: "select_player", value: "Bob" });
  assert.equal(mode.selectedPlayers.size, 0);
  mode.currentIndex = mode.questions.length - 1;
  f.engine.handleAdminAction({ action: "next_round" });
  assert.equal(f.engine.getState().screen, "end");
});

test("DrinkGame: stable names, partial reveal rankings, zero answer, departed voter, complete questions", () => {
  const f = fixture();
  f.select("drinking");
  const mode = f.engine.currentMode;
  mode.questions = [
    { id: "names", task: "[name1] und [name2]: [sips]" },
    { id: "schaetz", question: "Zero?", answer: 0 },
    { id: "werwuerde", task: "Wer würde?" },
  ];
  mode.start();
  const task = mode.getState().taskName;
  for (let i = 0; i < 5; i++) mode.sendState();
  assert.equal(mode.getState().taskName, task);
  assert.ok(!task.includes("["));
  f.engine.handleAdminAction({ action: "next_question", roundId: mode.roundId });
  f.action(0, { roundId: mode.roundId, action: "schaetz_wert", schaetzerName: "Bob", value: 0 });
  f.action(1, { roundId: mode.roundId, action: "schaetz_wert", value: 10 });
  assert.equal(mode.playerEstimates.get("Alice"), 0);
  assert.equal(mode.getState().correctAnswer, null);
  assert.equal(mode.getState({ role: "player", playerId: "p2" }).playerEstimates.Alice, null);
  f.engine.handleAdminAction({ action: "reveal_question", roundId: mode.roundId });
  assert.equal(mode.getState().correctAnswer, 0);
  assert.deepEqual(mode.getState().estimateRanking.map(p => p.name), ["Alice", "Bob"]);
  f.engine.handleAdminAction({ action: "next_question", roundId: mode.roundId });
  for (let i = 0; i < 3; i++) f.action(i, { roundId: mode.roundId, action: "select_player", value: "Alice" });
  assert.equal(mode.getState().voted, false);
  f.engine.handleAdminAction({ roundId: mode.roundId, action: "select_player", value: "Alice" });
  assert.equal(mode.getState().voted, true);
  assert.deepEqual(mode.getState().topPlayers, ["Alice"]);
  f.engine.setPlayers([f.players[0]]);
  assert.deepEqual(mode.getState().allPlayer, ["Alice", "Host"]);
  f.engine.handleAdminAction({ action: "next_question", roundId: mode.roundId });
  assert.equal(f.engine.getState().screen, "end");
});

test("test chat: ordinary host messages work; repeated commands stop on mode change", async () => {
  const f = fixture();
  f.select("test");
  const mode = f.engine.currentMode;
  f.engine.handleAdminAction({ action: "send_message", value: "Hello" });
  assert.equal(mode.messages[0].message, "Hello");
  f.engine.handleAdminAction({ action: "send_message", value: "/x5 = repeated" });
  f.select("estimate");
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.equal(mode.messages.length, 1);
  assert.equal(mode.commandTimers.size, 0);
});

test("question JSON and all pixel assets are valid", () => {
  const base = path.resolve(__dirname, "../backend/src/questions");
  for (const filename of fs.readdirSync(base).filter(f => f.endsWith(".json"))) {
    const data = JSON.parse(fs.readFileSync(path.join(base, filename), "utf8"));
    assert.ok(Array.isArray(data) && data.length, filename);
    if (filename.startsWith("estimate")) for (const q of data) assert.ok(typeof q.question === "string" && Number.isFinite(q.answer), filename);
    if (filename === "pixelPictures.json") for (const q of data) {
      assert.equal(typeof q.image, "string");
      assert.ok(fs.existsSync(path.resolve(__dirname, "../frontend/public" + q.image)), q.image);
    }
    if (["whoIsQuestionsEmojis.json", "guessTheBeer.json"].includes(filename)) for (const q of data) assert.equal(q.hints.length, 4);
  }
});

test("optional Commons pack has 100 distinct licensed images, category balance and intact downloads", () => {
  const base = path.resolve(__dirname, "../frontend/public/pixel/commons");
  if (!fs.existsSync(base)) {
    const questions = require("../backend/src/questions/pixelPictures.json");
    assert.ok(questions.every(q => !q.image.startsWith("/pixel/commons/")));
    return;
  }
  const sources = JSON.parse(fs.readFileSync(path.join(base, "sources.json"), "utf8"));
  assert.equal(sources.length, 100);
  assert.equal(new Set(sources.map(source => source.filename)).size, 100);
  assert.equal(new Set(sources.map(source => source.sourceUrl)).size, 100);
  const counts = new Map();
  for (const source of sources) {
    const bytes = fs.readFileSync(path.join(base, source.filename));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), source.sha256, source.filename);
    assert.ok(source.author.length > 0);
    assert.match(source.license, /^(CC BY|CC0|Public domain)/);
    assert.match(source.licenseUrl, /^https:\/\//);
    assert.match(source.sourceUrl, /^https:\/\/commons\.wikimedia\.org\//);
    counts.set(source.category, (counts.get(source.category) || 0) + 1);
  }
  assert.equal(counts.size, 5);
  assert.ok([...counts.values()].every(count => count === 20));
  assert.ok(fs.existsSync(path.join(base, "sources.html")));
});

test("active pixel questions use unique titles and images, consecutive IDs and correct credits", () => {
  const questions = require("../backend/src/questions/pixelPictures.json");
  const sources = questions.some(q => q.image.startsWith("/pixel/commons/"))
    ? require("../frontend/public/pixel/commons/sources.json") : [];
  const byImage = new Map(sources.map(source => ["/pixel/commons/" + source.filename, source]));
  assert.equal(new Set(questions.map(q => q.image)).size, questions.length);
  assert.equal(new Set(questions.map(q => q.title.trim().toLowerCase())).size, questions.length);
  questions.forEach((question, index) => {
    assert.equal(question.id, index + 1, question.image);
    assert.ok(question.title.trim());
    if (question.image.startsWith("/pixel/silvester/")) {
      assert.match(question.image, /^\/pixel\/silvester\/pame-[a-f0-9]{10}\.webp$/);
      const bytes = fs.readFileSync(path.resolve(__dirname, "../frontend/public" + question.image));
      assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
      assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
      assert.equal(bytes.readUInt32LE(4), bytes.length - 8);
    }
    if (!question.image.startsWith("/pixel/commons/")) return;
    const source = byImage.get(question.image);
    assert.ok(source, "Missing Commons source for " + question.image);
    const { author, license, licenseUrl, sourceUrl, attribution } = source;
    assert.deepEqual(question.credit, { author, license, licenseUrl, sourceUrl, attribution }, question.image);
    assert.equal(question.category, source.category, question.image);
  });
});
