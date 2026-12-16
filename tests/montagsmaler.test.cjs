const { test } = require("node:test");
const assert = require("node:assert/strict");
const Mode = require("../backend/src/modes/montagsmalerMode");
const words = require("../backend/src/questions/montagsmalerWords.json");
const { COLORS, WIDTHS, DIFFICULTIES, hintFractions, normalizeAnswer, matchesAnswer, containsAnswer } = require("../backend/src/montagsmalerUtils");

function fixture(t, count = 5, options = {}) {
  const events = [];
  const players = Array.from({ length: count - 1 }, (_, index) => ({ id: "p" + index, name: "Spieler " + index, points: 0 }));
  const host = { id: "host:test", name: "Spielleitung", points: 0 };
  const mode = new Mode({ emit(event, data) { events.push({ event, data: data === undefined ? null : structuredClone(data) }); } }, players, { host, ...options });
  t.after(() => mode.dispose());
  const act = (id, action, data = {}) => {
    const payload = { action, playerId: id, drawingId: mode.drawingId, sessionId: mode.sessionId, ...data };
    if (id === host.id) mode.onAdminAction(payload);
    else mode.onPlayerAction(null, payload);
  };
  const start = () => { act(host.id, "start_montags"); return mode; };
  const hostDraws = (word = "Elefant", difficulty) => {
    start();
    mode.order = [host.id, ...players.map(player => player.id)];
    const entry = words.find(entry => entry.word === word) || { id: 999, word, difficulty: "easy" };
    mode.offers = [{ ...entry, ...(difficulty ? { difficulty } : {}) }, ...words.filter(entry => entry.word !== word).slice(0, 2)];
    act(host.id, "choose_word", { wordId: mode.offers[0].id });
  };
  const stroke = (data = {}) => ({ id: "stroke-1", color: COLORS[0], width: WIDTHS[1], from: 0, points: [[0.1, 0.2]], done: true, ...data });
  return { mode, players, host, act, start, hostDraws, stroke, events };
}

test("Montagsmaler words: 320 distinct drawable words with consecutive IDs and no answer aliases", () => {
  assert.ok(words.length >= 300);
  assert.equal(new Set(words.map(entry => normalizeAnswer(entry.word))).size, words.length);
  words.forEach((entry, index) => {
    assert.deepEqual(Object.keys(entry).sort(), ["difficulty", "id", "word"]);
    assert.ok(DIFFICULTIES.includes(entry.difficulty));
    assert.equal(entry.id, index + 1);
    assert.match(entry.word, /^[\p{L} -]+$/u);
  });
  const counts = DIFFICULTIES.map(difficulty => words.filter(entry => entry.difficulty === difficulty).length);
  assert.ok(Math.max(...counts) - Math.min(...counts) <= 10, "Difficulties are balanced");
  assert.ok(words.some(entry => Array.from(entry.word).length === 3), "Three-letter words remain available");
  for (const [word, difficulty] of [["Elefant", "easy"], ["Achterbahn", "medium"], ["Waschmaschine", "medium"], ["Leuchtturm", "medium"], ["Flughafen", "hard"]]) assert.equal(words.find(entry => entry.word === word).difficulty, difficulty);
});

test("Montagsmaler settings are shared, bounded and require two active participants including the host", t => {
  const f = fixture(t, 1);
  assert.equal(f.mode.getState().screen, "intro");
  assert.equal(f.mode.rounds, 2);
  assert.equal(f.mode.drawSeconds, 90);
  assert.throws(f.start, /mindestens zwei/);
  f.act(f.host.id, "configure_montags", { rounds: -1, drawSeconds: 1 });
  assert.equal(f.mode.rounds, 1);
  assert.equal(f.mode.drawSeconds, 20);
  f.act(f.host.id, "configure_montags", { rounds: 99, drawSeconds: 999 });
  assert.equal(f.mode.rounds, 5);
  assert.equal(f.mode.drawSeconds, 300);
  f.act(f.host.id, "configure_montags", { rounds: 2, drawSeconds: 95 });
  assert.equal(f.mode.drawSeconds, 100);
  assert.equal(f.mode.getState().totalDrawings, 2);
  f.act("p0", "configure_montags", { rounds: 5 });
  assert.equal(f.mode.rounds, 2);
});

test("Montagsmaler: each participant draws once per round in the same shuffled order, then final results await the host", t => {
  for (const count of [2, 3, 5]) for (const rounds of [1, 2, 5]) {
    const f = fixture(t, count, { rounds });
    f.start();
    const order = [...f.mode.order];
    assert.equal(new Set(order).size, count);
    assert.ok(order.includes(f.host.id));
    const seenWords = new Set();
    for (let index = 0; index < count * rounds; index++) {
      assert.equal(f.mode.currentIndex, index);
      assert.equal(f.mode.drawerId(), order[index % count]);
      assert.equal(f.mode.getState().round, Math.floor(index / count) + 1);
      assert.equal(f.mode.phase, "selection");
      assert.equal(new Set(f.mode.offers.map(entry => entry.id)).size, 3);
      assert.deepEqual(f.mode.offers.map(entry => entry.difficulty), DIFFICULTIES);
      assert.ok(f.mode.offers.every(entry => !seenWords.has(entry.id)));
      const selected = f.mode.offers[0];
      seenWords.add(selected.id);
      f.act(f.mode.drawerId(), "choose_word", { wordId: selected.id });
      for (const id of order.filter(id => id !== f.mode.drawerId())) f.act(id, "guess_word", { value: selected.word });
      assert.equal(f.mode.phase, "results");
      assert.equal(f.mode.drawerPoints, 3);
      const next = f.mode.getState().nextDrawer;
      if (next) {
        const old = f.mode.currentIndex;
        f.act(order.find(id => id !== next.id), "continue_montags");
        assert.equal(f.mode.currentIndex, old);
        f.act(next.id, "continue_montags");
      }
    }
    assert.deepEqual(f.mode.order, order);
    assert.equal(f.mode.getState().finalDrawing, true);
    f.act(f.host.id, "finish_montags");
    assert.equal(f.mode.phase, "end");
    const oldSession = f.mode.sessionId;
    const total = f.mode.getScorePlayers().reduce((sum, player) => sum + player.points, 0);
    f.act(f.host.id, "restart_montags");
    assert.equal(f.mode.phase, "intro");
    assert.notEqual(f.mode.sessionId, oldSession);
    assert.deepEqual(f.mode.order, []);
    assert.equal(f.mode.getScorePlayers().reduce((sum, player) => sum + player.points, 0), total, "Pame's accumulated score remains available");
  }
});

test("Montagsmaler: selection expires after exactly 15 seconds and offers are private even from the host", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const f = fixture(t);
  f.start();
  f.mode.order = [...f.players.map(player => player.id), f.host.id];
  const drawer = f.mode.drawerId();
  const offered = f.mode.offers.map(entry => entry.word);
  assert.equal(f.mode.getState({ role: "player", playerId: drawer }).choices.length, 3);
  for (const viewer of [{ role: "admin" }, { role: "player", playerId: "p1" }]) {
    assert.deepEqual(f.mode.getState(viewer).choices, []);
    assert.equal(f.mode.getState(viewer).word, null);
  }
  f.act(f.host.id, "choose_word", { wordId: f.mode.offers[0].id });
  assert.equal(f.mode.phase, "selection");
  t.mock.timers.tick(14999);
  assert.equal(f.mode.phase, "selection");
  t.mock.timers.tick(1);
  assert.equal(f.mode.phase, "drawing");
  assert.ok(offered.includes(f.mode.word.word));
  assert.equal(f.mode.getState({ role: "admin" }).word, null);
  assert.equal(f.mode.getState({ role: "player", playerId: drawer }).word, f.mode.word.word);
});

test("Montagsmaler offers: one word per difficulty, exhausted pools reset independently, unchosen words remain available", t => {
  const f = fixture(t);
  f.start();
  const easy = words.filter(entry => entry.difficulty === "easy");
  const medium = words.filter(entry => entry.difficulty === "medium");
  const hard = words.filter(entry => entry.difficulty === "hard");
  const lastEasy = easy.at(-1), lastHard = hard.at(-1);
  f.mode.usedWords = new Set([...easy.slice(0, -1), ...medium, ...hard.slice(0, -1)].map(entry => entry.id));
  f.mode.beginSelection(0);
  assert.deepEqual(f.mode.offers.map(entry => entry.difficulty), DIFFICULTIES);
  assert.equal(f.mode.offers[0].id, lastEasy.id);
  assert.equal(f.mode.offers[2].id, lastHard.id);
  assert.ok(medium.some(entry => entry.id === f.mode.offers[1].id));
  assert.ok(f.mode.usedWords.has(easy[0].id));
  assert.ok(f.mode.usedWords.has(hard[0].id));
  assert.ok(medium.every(entry => !f.mode.usedWords.has(entry.id)));
  f.act(f.mode.drawerId(), "choose_word", { wordId: lastEasy.id });
  f.mode.beginSelection(0);
  assert.equal(f.mode.offers[2].id, lastHard.id, "Unused offers can be offered again");
  assert.ok(hard.slice(0, -1).every(entry => f.mode.usedWords.has(entry.id)), "Resetting easy never resets hard");
});

test("Montagsmaler auto-selection: every difficulty can be chosen at 15s, including a late action before the timer callback", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  let value = 0;
  t.mock.method(Math, "random", () => value);
  for (const [index, fraction] of [0, .49, .99].entries()) {
    value = fraction;
    const f = fixture(t);
    f.start();
    const chosen = f.mode.offers[index];
    t.mock.timers.tick(14999);
    assert.equal(f.mode.phase, "selection");
    t.mock.timers.tick(1);
    assert.equal(f.mode.word.id, chosen.id);
    assert.equal(f.mode.word.difficulty, DIFFICULTIES[index]);
    f.mode.dispose();
  }
  const f = fixture(t);
  f.start();
  const chosen = f.mode.offers[2];
  t.mock.timers.setTime(f.mode.deadline);
  f.act(f.mode.drawerId(), "choose_word", { wordId: f.mode.offers[0].id });
  assert.equal(f.mode.word.id, chosen.id, "Late client action also uses the random server fallback");
});

test("Montagsmaler difficulty is private until results, including the host, solved players, spectators and reconnects", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const f = fixture(t);
  f.start();
  f.mode.order = [...f.players.map(player => player.id), f.host.id];
  const selected = f.mode.offers[2];
  f.act("p0", "choose_word", { wordId: selected.id, difficulty: "easy" });
  assert.equal(f.mode.getState({ role: "player", playerId: "p0" }).difficulty, "hard");
  f.act("p1", "guess_word", { value: selected.word });
  for (const viewer of [{ role: "admin" }, { role: "player", playerId: "p1" }, { role: "player", playerId: "p2" }, { role: "player", playerId: "spectator" }]) {
    assert.equal(f.mode.getState(viewer).difficulty, null);
    assert.equal(f.mode.getState(viewer).word, null);
    assert.deepEqual(f.mode.getState(viewer).choices, []);
  }
  f.mode.setPresence({ playerIds: ["p1", "p2", "p3"], hostConnected: true });
  t.mock.timers.tick(200000);
  f.mode.setPresence({ playerIds: f.players.map(player => player.id), hostConnected: true });
  assert.equal(f.mode.getState({ role: "player", playerId: "p0" }).difficulty, "hard");
  assert.equal(f.mode.getState({ role: "admin" }).difficulty, null);
  f.mode.finishTurn("Zeit abgelaufen");
  assert.equal(f.mode.getState({ role: "admin" }).difficulty, "hard");
  assert.equal(f.mode.drawerPoints, 3, "One of four solved: base 1 plus hard bonus 2");
  f.mode.setPresence({ playerIds: ["p0", "p1"], hostConnected: false });
  assert.equal(f.mode.getState().guesserCount, 4, "Result retains the scoring denominator");
});

test("Montagsmaler hints count only letters, treat umlauts and ß singly, preserve separators and reveal single repeated positions", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  for (const [word, expected] of [["Ä Ö-ß", []], ["Ä Ö-ßA", [.75]], ["Äöü ß-A1B", [.5, .8]], ["aaaaaaaaa", [.4, .65, .85]], ["U\u0308ber", [.75]]]) assert.deepEqual(hintFractions(word), expected);
  const f = fixture(t);
  f.hostDraws("Äöü ß-AAA");
  assert.deepEqual(f.mode.getState().hint, ["_", "_", "_", " ", "_", "-", "_", "_", "_"]);
  t.mock.timers.tick(45000);
  const hint = f.mode.getState().hint;
  assert.equal(hint.filter(letter => /\p{L}/u.test(letter)).length, 1);
  f.mode.setPresence({ playerIds: f.players.map(player => player.id), hostConnected: false });
  t.mock.timers.tick(100000);
  f.mode.setPresence({ playerIds: f.players.map(player => player.id), hostConnected: true });
  assert.deepEqual(f.mode.getState().hint, hint, "Reconnect restores the same positions");
  t.mock.timers.tick(26999);
  assert.deepEqual(f.mode.getState().hint, hint);
  t.mock.timers.tick(1);
  assert.equal(f.mode.getState().hint.filter(letter => /\p{L}/u.test(letter)).length, 2);
  assert.ok(f.mode.getState().hint.includes("_"));
  const repeated = fixture(t);
  repeated.hostDraws("aaaaaaaaa");
  t.mock.timers.tick(36000);
  assert.equal(repeated.mode.getState().hint.filter(letter => letter === "a").length, 1);
});

for (const seconds of [20, 90, 300]) test(`Montagsmaler: ${seconds}s hints follow every word-length boundary and exact elapsed-time threshold`, t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const cases = [["A", []], ["Ab", []], ["Eis", []], ["Baum", [.75]], ["Apfel", [.75]], ["Banane", [.5, .8]], ["Elefant", [.5, .8]], ["Flugzeug", [.5, .8]], ["Feuerwehr", [.4, .65, .85]], ["Sonnenblume", [.4, .65, .85]], ["Regenschirme", [.4, .65, .85]], ["Feuerwehrauto", [.35, .55, .75, .9]], ["Schraubenzieher", [.35, .55, .75, .9]]];
  for (const [word, fractions] of cases) {
    const f = fixture(t, 5, { drawSeconds: seconds });
    f.hostDraws(word);
    const duration = seconds * 1000;
    const visible = () => f.mode.getState({ role: "player", playerId: "p0" }).hint.filter(letter => letter !== "_").length;
    assert.deepEqual(hintFractions(word), fractions, word);
    assert.equal(visible(), 0);
    assert.equal(f.mode.hintTimers.length, fractions.length);
    let elapsed = 0;
    for (const [index, fraction] of fractions.entries()) {
      const target = Math.round(duration * fraction);
      t.mock.timers.tick(target - elapsed - 1);
      assert.equal(visible(), index, `${word}: no early hint`);
      t.mock.timers.tick(1); elapsed = target;
      assert.equal(visible(), index + 1, `${word}: exact threshold`);
      assert.deepEqual(f.mode.getState({ role: "player", playerId: "p0" }).hint, f.mode.getState({ role: "player", playerId: "p1" }).hint);
      assert.equal(f.mode.getState({ role: "player", playerId: "p0" }).word, null);
    }
    assert.equal(new Set(f.mode.hintPositions).size, fractions.length);
    assert.ok(f.mode.getState().hint.includes("_"));
    t.mock.timers.tick(duration - elapsed);
    assert.equal(f.mode.phase, "results");
    assert.equal(f.mode.drawerPoints, 0);
    assert.equal(f.mode.getState({ role: "player", playerId: "p0" }).word, word);
    const points = f.mode.getScorePlayers().map(player => player.points);
    f.mode.finishTurn();
    t.mock.timers.tick(duration);
    assert.deepEqual(f.mode.getScorePlayers().map(player => player.points), points);
    f.mode.dispose();
  }
});

test("Montagsmaler hints never expose all letters, preserve hyphens and remain stable across pauses", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const f = fixture(t, 3, { drawSeconds: 90 });
  f.hostDraws("U-Bahn");
  assert.equal(f.mode.getState().hint[1], "-");
  t.mock.timers.tick(67500);
  const before = f.mode.getState().hint;
  assert.equal(before.filter(letter => letter !== "_" && letter !== "-").length, 1);
  f.mode.setPresence({ playerIds: ["p0", "p1"], hostConnected: false });
  assert.equal(f.mode.paused, true);
  t.mock.timers.tick(100000);
  assert.deepEqual(f.mode.getState().hint, before);
  f.mode.setPresence({ playerIds: ["p0", "p1"], hostConnected: true });
  t.mock.timers.tick(15000);
  assert.deepEqual(f.mode.getState().hint, before);
  assert.ok(before.includes("_"));
});

test("Montagsmaler matching: German spelling, whitespace and small typos work without synonym aliases", () => {
  for (const [guess, word] of [["ELEFANT", "Elefant"], [" Elefant  ", "Elefant"], ["Elefamt", "Elefant"], ["Zahnbuerste", "Zahnbürste"], ["STRASSENBAHN", "Straßenbahn"], ["Rotes   Auto", "Rotes Auto"], ["Zahnbuersxe", "Zahnbürste"]]) assert.equal(matchesAnswer(guess, word), true, guess);
  for (const [guess, word] of [["Ato", "Auto"], ["Elefxxxt", "Elefant"], ["Helikopter", "Hubschrauber"], ["Köter", "Hund"]]) assert.equal(matchesAnswer(guess, word), false, guess);
  assert.equal(containsAnswer("Ich sage E l e f a n t!", "Elefant"), true);
  assert.equal(containsAnswer("Es ist ein Elefamt", "Elefant"), true);
});

test("Montagsmaler chat: correct answers and embedded solutions never appear, points are awarded only once", t => {
  const f = fixture(t);
  f.hostDraws();
  f.act("p0", "guess_word", { value: "Mammut" });
  assert.equal(f.mode.chat[0].text, "Mammut");
  for (const value of ["Das Wort ist Elefant!", "E l e f a n t", "Ich denke, es ist ein Elefamt."]) f.act("p1", "guess_word", { value });
  assert.equal(f.mode.chat.length, 1);
  f.act("p0", "guess_word", { value: "Elefant" });
  f.act("p0", "guess_word", { value: "Elefant" });
  f.act(f.host.id, "guess_word", { value: "Elefant" });
  assert.equal(f.players[0].points, 3);
  assert.equal(f.mode.correct.size, 1);
  assert.equal(f.mode.chat.at(-1).type, "success");
  assert.ok(!JSON.stringify(f.mode.chat).toLowerCase().includes("elefant"));
  assert.equal(f.mode.getState({ role: "player", playerId: "p0" }).word, null);
});

test("Montagsmaler scoring: difficulty bonuses, zero solves, all ratios for even/odd groups, unchanged 3/2/1 guess points", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  for (const [bonus, difficulty] of DIFFICULTIES.entries()) for (const count of [1, 2, 3, 4, 5]) for (let solved = 0; solved <= count; solved++) {
    const f = fixture(t, count + 1, { drawSeconds: 20 });
    f.hostDraws("Elefant", difficulty);
    for (let index = 0; index < solved; index++) f.act("p" + index, "guess_word", { value: "Elefant" });
    if (solved < count) t.mock.timers.tick(20000);
    assert.equal(f.mode.phase, "results");
    const expected = solved === 0 ? 0 : (solved === count ? 3 : solved * 2 >= count ? 2 : 1) + bonus;
    assert.equal(f.host.points, expected, `${difficulty}: ${solved}/${count}`);
    assert.equal(f.mode.getState().drawerPoints, expected);
    assert.equal(f.mode.getState().guesserCount, count);
    assert.deepEqual(f.players.map((player, index) => player.points), f.players.map((_, index) => index < solved ? index === 0 ? 3 : index === 1 ? 2 : 1 : 0));
    const oldDrawing = f.mode.drawingId;
    const next = f.mode.getState().nextDrawer;
    f.act(next.id, "continue_montags");
    f.act("p0", "guess_word", { value: "Elefant", drawingId: oldDrawing });
    assert.equal(f.mode.correct.size, 0);
    f.mode.dispose();
  }
});

test("Montagsmaler strokes: authorization, normalized data, batches, erasing, undo, clear and snapshots", t => {
  const f = fixture(t);
  f.hostDraws();
  f.act("p0", "draw_stroke", { stroke: f.stroke() });
  assert.equal(f.mode.strokes.length, 0);
  for (const bad of [{ color: "red" }, { width: 999 }, { points: [[-1, 0]] }, { points: [[NaN, 0]] }, { points: Array(49).fill([0, 0]) }, { from: -1 }, { id: {} }]) f.act(f.host.id, "draw_stroke", { stroke: f.stroke(bad) });
  assert.equal(f.mode.strokes.length, 0);
  f.act(f.host.id, "draw_stroke", { stroke: f.stroke({ done: false }) });
  f.act(f.host.id, "draw_stroke", { stroke: f.stroke({ from: 1, points: [[0.5, 0.7]], done: true }) });
  assert.deepEqual(f.mode.strokes[0].points, [[0.1, 0.2], [0.5, 0.7]]);
  f.act(f.host.id, "draw_stroke", { stroke: f.stroke({ from: 1, points: [[0.9, 0.9]] }) });
  assert.equal(f.mode.strokes[0].points.length, 2);
  f.act(f.host.id, "draw_stroke", { stroke: f.stroke({ id: "eraser", color: "#ffffff" }) });
  assert.equal(f.mode.getState().drawing.strokes.length, 2);
  f.act(f.host.id, "undo_drawing");
  assert.equal(f.mode.strokes.length, 1);
  assert.equal(f.mode.strokes[0].color, COLORS[0]);
  f.act("p0", "clear_drawing");
  assert.equal(f.mode.strokes.length, 1);
  f.act(f.host.id, "clear_drawing");
  assert.equal(f.mode.strokes.length, 0);
  assert.equal(f.mode.pointCount, 0);
  assert.deepEqual(f.events.filter(event => event.event === "drawing_update").map(event => event.data.op), ["stroke", "stroke", "stroke", "undo", "clear"]);
});

test("Montagsmaler reconnect: pauses retain strokes, hints and guessed players; permanent drawer departure preserves earned points", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const f = fixture(t);
  f.hostDraws();
  f.act(f.host.id, "draw_stroke", { stroke: f.stroke() });
  f.act("p0", "guess_word", { value: "Elefant" });
  t.mock.timers.tick(10000);
  f.mode.setPresence({ playerIds: f.players.map(player => player.id), hostConnected: false });
  const elapsed = f.mode.elapsed();
  t.mock.timers.tick(100000);
  assert.equal(f.mode.elapsed(), elapsed);
  assert.equal(f.mode.getState().drawing.strokes.length, 1);
  assert.equal(f.mode.correct.size, 1);
  f.mode.setPresence({ playerIds: f.players.map(player => player.id), hostConnected: true });
  assert.equal(f.mode.getState({ role: "admin" }).word, "Elefant");
  assert.equal(f.mode.getState({ role: "player", playerId: "p0" }).word, null);
  t.mock.timers.tick(1000);
  assert.equal(f.mode.elapsed(), elapsed + 1000);
  f.mode.expireHost();
  assert.equal(f.mode.phase, "results");
  assert.equal(f.players[0].points, 3);
  assert.ok(f.mode.getState().nextDrawer);
});

test("Montagsmaler: departed guessers cannot block completion and permanently missing next drawers are skipped", t => {
  const f = fixture(t, 4);
  f.hostDraws();
  f.act("p0", "guess_word", { value: "Elefant" });
  f.mode.setPresence({ playerIds: ["p0"], hostConnected: true });
  assert.equal(f.mode.phase, "results");
  assert.equal(f.mode.getState().nextDrawer.id, "p0");
  f.mode.setPresence({ playerIds: ["p1", "p2"], hostConnected: true });
  assert.equal(f.mode.getState().nextDrawer.connected, false);
  f.mode.updatePlayers(f.players.slice(1));
  assert.equal(f.mode.getState().nextDrawer.id, "p1");
  f.act("p1", "continue_montags");
  assert.equal(f.mode.drawerId(), "p1");
  assert.equal(f.mode.phase, "selection");
  const late = { id: "late", name: "Nachzügler", points: 0 };
  f.mode.updatePlayers([...f.players.slice(1), late]);
  f.mode.setPresence({ playerIds: ["p1", "p2", "late"], hostConnected: true });
  assert.equal(f.mode.getState({ role: "player", playerId: "late" }).isSpectator, true);
  assert.ok(!f.mode.order.includes("late"));
});

test("Montagsmaler: chat rate limits allow fast guesses and bound memory; disposal cancels every phase timer", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const f = fixture(t, 3, { drawSeconds: 300 });
  f.hostDraws();
  for (let index = 0; index < 20; index++) f.act("p0", "guess_word", { value: "Mammut" });
  assert.equal(f.mode.chat.length, 6);
  t.mock.timers.tick(1000);
  f.act("p0", "guess_word", { value: "Nashorn" });
  assert.equal(f.mode.chat.length, 7);
  f.act("p1", "guess_word", { value: "x".repeat(121) });
  assert.equal(f.mode.chat.length, 7);
  for (let index = 0; index < 85; index++) { t.mock.timers.tick(400); f.act("p0", "guess_word", { value: "Mammut" }); }
  assert.equal(f.mode.chat.length, 80);
  f.mode.dispose();
  const events = f.events.length;
  t.mock.timers.tick(400000);
  assert.equal(f.events.length, events);
  assert.equal(f.mode.phaseTimer, null);
  assert.deepEqual(f.mode.hintTimers, []);
});
