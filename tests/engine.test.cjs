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
    const startAction = { pixel: "start_pixel", estimate: "start_estimate", whatis: "start_whatis",
      whois_emojis: "start_whois", guessthebeer: "start_whois", guesstheyear: "start_whois" }[mode];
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
    const expected = ["whatis", "slf"].includes(name) ? ["late", f.engine.currentMode.host.id] : ["late"];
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
    f.select(modeName, {}, modeName === "pixel");
    const mode = f.engine.currentMode;
    const next = modeName === "pixel" ? "next_image" : "next_hint";
    if (modeName !== "pixel") {
      f.action(0, { action: "start_whois" });
      f.action(0, { action: "buzz" });
      for (const action of ["next_hint", "reveal_year", "correct", "wrong"]) f.engine.handleAdminAction(action);
      for (const role of ["admin", "player"]) {
        const intro = f.engine.getState({ role, playerId: "p0" });
        assert.equal(intro.screen, "intro");
        assert.equal(intro.variant, modeName);
        assert.equal(intro.maxRounds, 5);
        assert.equal(intro.round, 0);
        assert.equal(intro.title, null);
        assert.equal(intro.hint, null);
        assert.deepEqual(intro.hints, []);
        assert.equal(intro.buzzedPlayer, null);
        assert.deepEqual(intro.blockedPlayers, []);
      }
      f.engine.handleAdminAction("start_whois");
      assert.equal(f.engine.getState({ role: "admin" }).title, mode.questions[0].title);
    }
    const initial = f.engine.getState({ role: "player", playerId: "p0" });
    assert.equal(initial.title, null);
    if (modeName !== "pixel") assert.equal(initial.hints.length, 1);
    f.action(0, { action: "buzz" });
    f.action(1, { action: "buzz" });
    if (modeName !== "pixel") f.engine.handleAdminAction("start_whois");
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
  assert.equal(mode.scores.size, 0);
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
  assert.equal(mode.currentIndex, 0);
  const finish = () => {
    f.engine.handleAdminAction("reveal");
    for (const [index] of f.players.entries()) f.action(index, { action: "select_answer", value: mode.correctId });
    f.engine.handleAdminAction({ action: "select_answer", value: mode.correctId });
    f.engine.handleAdminAction("close_voting");
    for (let i = 0; i < Object.keys(mode.answers).length; i++) {
      f.engine.handleAdminAction({ action: "reveal_answer", answerId: mode.nextRevealId });
    }
    assert.equal(mode.screen, "results");
    f.engine.handleAdminAction("next");
  };
  finish();
  assert.equal(mode.getState().screen, "fake");
  assert.equal(mode.getState().question, selectedQuestions[1].quest);
  assert.equal(f.players[0].points, 2);
  for (let index = 1; index < selectedQuestions.length; index++) finish();
  assert.equal(mode.getState().screen, "end");
  f.engine.handleAdminAction("start_whatis");
  assert.equal(mode.getState().screen, "end");
});

test("WhatIs: anonymous voting, ordered reveals, personal 2/1 scoring and replay protection", () => {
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
  assert.equal(playerState.ownBluffId, fakeA);
  assert.equal(playerState.nextRevealId, undefined);
  assert.equal(playerState.score, undefined);
  f.engine.handleAdminAction("close_voting");
  f.engine.handleAdminAction({ action: "reveal_answer", answerId: fakeA });
  assert.equal(mode.screen, "select");
  assert.deepEqual(mode.revealedAnswers, {});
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
  assert.equal(hostView().canCloseVoting, true);
  f.engine.handleAdminAction({ action: "reveal_answer", answerId: mode.correctId });
  assert.equal(hostView().correctAnswerId, null);
  f.engine.handleAdminAction("close_voting");
  assert.equal(mode.screen, "reveal");
  f.engine.handleAdminAction("next");
  assert.equal(mode.currentIndex, 0);
  f.engine.handleAdminAction({ action: "reveal_answer", answerId: mode.correctId });
  assert.equal(hostView().correctAnswerId, null);
  assert.equal(hostView().votes.p2, undefined);
  f.engine.handleAdminAction({ action: "select_answer", value: fakeA });
  assert.equal(mode.votes[hostId], mode.correctId);
  f.action(0, { action: "select_answer", value: fakeA });
  assert.equal(mode.votes.p0, mode.correctId);
  for (let i = 0; i < 3; i++) {
    const answerId = hostView().nextRevealId;
    assert.notEqual(answerId, mode.correctId);
    f.engine.handleAdminAction({ action: "reveal_answer", answerId });
    f.engine.handleAdminAction({ action: "reveal_answer", answerId });
    assert.equal(Object.keys(hostView().revealedAnswers).length, i + 1);
    assert.equal(hostView().correctAnswerId, null);
    assert.equal(hostView().score, undefined);
    assert.deepEqual(f.players.map(p => p.points), [0, 0, 0]);
  }
  assert.equal(hostView().answers[hostBluff].name, "Host");
  assert.deepEqual(hostView().answers[hostBluff].voters, ["Chris"]);
  assert.equal(hostView().bluffPoints, 1);
  assert.equal(hostView().nextRevealId, mode.correctId);
  const last = { action: "reveal_answer", answerId: mode.correctId };
  f.engine.handleAdminAction(last);
  f.engine.handleAdminAction(last);
  assert.equal(hostView().screen, "results");
  assert.equal(hostView().correctAnswerId, mode.correctId);
  assert.equal(hostView().votes.p0, mode.correctId);
  assert.deepEqual(hostView().score, { correct: 2, bluff: 1 });
  assert.deepEqual(f.engine.getState({ role: "player", playerId: "p0" }).score, { correct: 2, bluff: 1 });
  assert.deepEqual(f.players.map(p => p.points), [3, 0, 0]);
  assert.equal(hostView().players.find(p => p.id === hostId).points, 3);
  const roundId = mode.roundId;
  f.engine.handleAdminAction({ action: "next", roundId });
  f.engine.handleAdminAction({ action: "next", roundId });
  f.action(0, { action: "submit_fake", roundId, value: "Old bluff" });
  assert.equal(mode.currentIndex, 1);
  assert.deepEqual(mode.answers, {});
});

test("WhatIs: only other players' votes count and a disconnected voter cannot block the reveal", () => {
  const f = fixture();
  f.select("whatis");
  const mode = f.engine.currentMode;
  f.action(0, { action: "submit_fake", value: "Alice's bluff" });
  f.engine.handleAdminAction("reveal");
  const bluff = Object.keys(mode.answers).find(id => id !== mode.correctId);
  f.action(0, { action: "select_answer", value: bluff });
  f.action(1, { action: "select_answer", value: bluff });
  f.engine.handleAdminAction({ action: "select_answer", value: bluff });
  assert.equal(f.engine.getState({ role: "admin" }).canCloseVoting, false);
  mode.setPresence({ playerIds: ["p0", "p1"], hostConnected: true });
  assert.equal(f.engine.getState({ role: "admin" }).canCloseVoting, true);
  f.engine.handleAdminAction("close_voting");
  f.engine.handleAdminAction({ action: "reveal_answer", answerId: bluff });
  f.engine.setPlayers([f.players[0]]);
  assert.deepEqual(f.engine.getState().answers[bluff].voters, ["Alice", "Bob", "Host"]);
  f.engine.handleAdminAction({ action: "reveal_answer", answerId: mode.correctId });
  assert.equal(f.players[0].points, 2);
  assert.deepEqual(f.engine.getState({ role: "player", playerId: "p0" }).score, { correct: 0, bluff: 2 });
});

function slfFixture(t, options = {}) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: 1000 });
  const f = fixture();
  f.select("slf", options);
  t.after(() => f.engine.disposeMode());
  const mode = f.engine.currentMode;
  const admin = (action, data = {}) => f.engine.handleAdminAction({ action, roundId: mode.roundId, reviewIndex: mode.reviewIndex, ...data });
  const player = (index, action, data = {}) => f.action(index, { action, roundId: mode.roundId, ...data });
  const view = playerId => f.engine.getState(playerId ? { role: "player", playerId } : { role: "admin" });
  return { ...f, mode, admin, player, view };
}

test("SLF: preparation, synchronized draws, unique letters, reroll and stale round guards", t => {
  const { mode, admin, player, view } = slfFixture(t, { rounds: 20 });
  assert.equal(view().screen, "intro");
  assert.equal(view().letter, null);
  assert.equal(view().players.length, 4);
  player(0, "start_slf");
  assert.equal(view().screen, "intro");
  admin("start_slf");
  const original = mode.roundId;
  const letters = new Set([mode.letter]);
  assert.deepEqual(view().animation, view("p1").animation);
  assert.equal(view().screen, "draw");
  player(0, "slf_finish", { answers: { Stadt: "Too early" } });
  admin("slf_lock");
  t.mock.timers.tick(2999);
  assert.equal(mode.screen, "draw");
  t.mock.timers.tick(1);
  assert.equal(mode.screen, "input");
  admin("slf_reroll");
  assert.notEqual(mode.roundId, original);
  assert.equal(mode.round, 1);
  for (let i = 1; i <= 20; i++) {
    letters.add(mode.letter);
    t.mock.timers.tick(3000);
    player(0, "slf_finish", { roundId: original });
    admin("slf_lock", { roundId: original });
    assert.equal(mode.screen, "input");
    assert.deepEqual(mode.submissions, {});
    admin("slf_lock");
    admin("slf_next_category");
    admin("slf_next_category");
    admin("slf_finalize_round");
    admin("slf_next_round");
  }
  assert.equal(letters.size, 21);
  assert.equal(mode.screen, "end");
});

test("SLF: host can finish, drafts stay private and latest input locks after exactly five seconds", t => {
  const { mode, admin, player, view, engine } = slfFixture(t);
  admin("start_slf");
  t.mock.timers.tick(3000);
  player(0, "slf_submit", { answers: { Stadt: "Berlin" } });
  admin("slf_submit", { answers: { Stadt: "Bonn" }, playerId: "p0" });
  const hostId = mode.host.id;
  assert.deepEqual(view().submissions.p0.answers, {});
  assert.deepEqual(view("p0").submissions[hostId].answers, {});
  assert.equal(view().submissions[hostId].answers.Stadt, "Bonn");
  assert.equal(view("p0").submissions.p0.answers.Stadt, "Berlin");
  assert.equal(view().canReroll, false);
  admin("slf_reroll");
  admin("slf_finish", { answers: { Land: "Belgien" } });
  assert.equal(mode.firstFinishPlayerId, hostId);
  assert.equal(view().graceRemaining, 5);
  const deadline = mode.lockAt;
  admin("slf_submit", { answers: { Stadt: "Changed" } });
  player(1, "slf_finish", { answers: { Land: "Belgien" } });
  player(1, "slf_finish", { answers: { Land: "Changed" } });
  assert.equal(mode.lockAt, deadline);
  t.mock.timers.tick(4999);
  assert.equal(view().graceRemaining, 1);
  player(0, "slf_submit", { answers: { Stadt: "Bremen" } });
  t.mock.timers.tick(1);
  assert.equal(mode.screen, "review");
  assert.equal(mode.lockTimer, null);
  assert.equal(mode.graceInterval, null);
  player(0, "slf_submit", { answers: { Stadt: "Too late" } });
  assert.equal(view().submissions.p0.answers.Stadt, "Bremen");
  assert.equal(view("p0").submissions[hostId].answers.Stadt, "Bonn");
  assert.equal(view().submissions.p1.answers.Land, "Belgien");
  assert.equal(view().marks.Land[hostId], "dup");
  engine.handleAdminAction("lobby");
});

test("SLF: normalize duplicates, correct marks, score only once and keep the round roster stable", t => {
  const { mode, admin, player, view, players, engine } = slfFixture(t, { categories: ["Stadt", "Land"], rounds: 2 });
  admin("start_slf");
  t.mock.timers.tick(3000);
  const hostId = mode.host.id;
  admin("slf_submit", { answers: { Stadt: "  Bad   Homburg  ", Land: "Belgien" } });
  player(0, "slf_submit", { answers: { Stadt: "bad homburg", Land: "  " } });
  player(1, "slf_submit", { answers: { Stadt: "Berlin", Land: "Brasilien" } });
  player(2, "slf_submit", { answers: { Stadt: "Bonn" } });
  players[2].points = 6;
  admin("slf_lock");
  assert.deepEqual(view().marks.Stadt, { p0: "dup", p1: "correct", p2: "correct", [hostId]: "dup" });
  assert.equal(view().marks.Land.p0, "wrong");
  admin("slf_finalize_round");
  assert.equal(mode.screen, "review");
  admin("slf_next_category");
  admin("slf_next_category", { reviewIndex: 0 });
  assert.equal(mode.reviewIndex, 1);
  admin("slf_prev_category");
  admin("slf_mark", { playerId: "p1", category: "Stadt", mark: ["wrong"] });
  assert.equal(view().marks.Stadt.p1, "correct");
  admin("slf_mark", { playerId: "p1", category: "Stadt", mark: "wrong" });
  assert.equal(view("p0").marks.Stadt.p1, "wrong");
  admin("slf_next_category");
  assert.deepEqual(players.map(p => p.points), [0, 0, 6]);
  const late = { id: "p4", name: "Dana", points: 0, socketId: "s4" };
  engine.setPlayers([players[0], players[1], late]);
  assert.equal(view().reviewPlayers.length, 4);
  assert.equal(view("p4").submissions.p2.answers.Stadt, "Bonn");
  admin("slf_finalize_round");
  admin("slf_finalize_round");
  admin("slf_mark", { playerId: "p0", category: "Land", mark: "correct" });
  assert.equal(mode.screen, "results");
  assert.deepEqual(view().roundResults.map(p => p.roundPoints), [1, 2, 2, 3]);
  assert.equal(view().roundResults.find(p => p.id === "p2").points, 8);
  assert.equal(mode.host.points, 3);
  assert.deepEqual(players.slice(0, 2).map(p => p.points), [1, 2]);
  assert.equal(late.points, 0);
  admin("slf_next_round");
  assert.equal(view().screen, "draw");
  assert.equal(view().round, 2);
  assert.equal(view().players.length, 4);
  assert.deepEqual(view().submissions, {});
  engine.disposeMode();
  assert.equal(mode.drawTimer, null);
});

test("SLF: switching modes cancels both countdown timers", t => {
  const { mode, admin, player, select } = slfFixture(t);
  admin("start_slf");
  t.mock.timers.tick(3000);
  player(0, "slf_finish", { answers: {} });
  assert.ok(mode.lockTimer);
  select("estimate");
  assert.equal(mode.lockTimer, null);
  assert.equal(mode.graceInterval, null);
});

test("Imposter: private roles and votes, tie, eviction and win, complete word set", () => {
  const f = fixture();
  f.select("imposter");
  const mode = f.engine.currentMode;
  const view = playerId => f.engine.getState({ role: "player", playerId });
  assert.equal(view("p0").screen, "intro");
  assert.equal(view("p0").word, undefined);
  f.engine.handleAdminAction({ action: "start_selection" });
  assert.equal(mode.screen, "intro");
  f.engine.handleAdminAction({ action: "start_imposter" });
  mode.imposters = new Set(["Alice"]);
  const imposter = view("p0");
  const crew = view("p1");
  assert.equal(imposter.isImposter, true);
  assert.equal(imposter.word, null);
  assert.ok(imposter.helpWord);
  assert.ok(crew.word);
  assert.equal(crew.helpWord, null);
  assert.equal(crew.imposters, undefined);
  assert.equal(f.engine.getState({ role: "admin" }).isImposter, false);
  f.action(0, { action: "select_player", value: "Bob" });
  assert.equal(mode.selectedPlayers.size, 0);
  f.engine.handleAdminAction({ action: "start_selection" });
  f.action(0, { action: "select_player", value: "Bob" });
  f.action(1, { action: "select_player", value: "Alice" });
  assert.deepEqual(view("p0").selectedPlayers, { Alice: "Bob" });
  assert.deepEqual(view("p2").selectedPlayers, {});
  assert.equal(view("p2").voteCount, 2);
  assert.equal(view("p2").result, null);
  assert.equal(view("p2").word, undefined);
  f.engine.handleAdminAction({ action: "vote_imposter" });
  assert.equal(mode.kicked.size, 0);
  assert.deepEqual(view("p2").result.counts, { Alice: 1, Bob: 1 });
  f.action(2, { action: "select_player", voterName: "Alice", value: "Alice" });
  assert.equal(view("p1").result, null);
  f.engine.handleAdminAction({ action: "vote_imposter" });
  assert.ok(mode.kicked.has("Alice"));
  assert.equal(mode.crewmatesWin, true);
  assert.equal(view("p0").screen, "results");
  assert.deepEqual(view("p0").imposters, ["Alice"]);
  assert.equal(view("p0").word, crew.word);
  f.action(0, { action: "select_player", value: "Bob" });
  assert.equal(mode.selectedPlayers.size, 0);
  mode.currentIndex = mode.questions.length - 1;
  f.engine.handleAdminAction({ action: "next_round" });
  assert.equal(f.engine.getState().screen, "end");
});

test("Imposter: optional hints, intermediate results stay secret and only active players can vote", () => {
  const f = fixture();
  f.select("imposter", { helpWords: false });
  const admin = action => f.engine.handleAdminAction({ action });
  const view = () => f.engine.getState({ role: "admin" });
  admin("start_imposter");
  f.engine.currentMode.imposters = new Set(["Host"]);
  assert.equal(view().helpWord, null);
  assert.equal(view().word, null);
  admin("start_selection");
  f.engine.handleAdminAction({ action: "select_player", value: "Alice" });
  admin("vote_imposter");
  assert.equal(view().screen, "results");
  assert.equal(view().word, undefined);
  assert.equal(view().imposters, undefined);
  assert.deepEqual(view().result.counts, { Alice: 1 });
  admin("keep_playing");
  admin("start_selection");
  f.action(0, { action: "select_player", value: "Bob" });
  f.action(1, { action: "select_player", value: "Alice" });
  assert.equal(view().voteCount, 0);
  f.action(1, { action: "select_player", value: "Chris" });
  admin("vote_imposter");
  assert.equal(view().imposterWin, true);
  assert.deepEqual(view().imposters, ["Host"]);
  assert.ok(view().word);
  admin("keep_playing");
  assert.equal(view().screen, "results");
  admin("next_round");
  assert.equal(view().screen, "imposter_screen");
  assert.deepEqual(view().kicked, []);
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
