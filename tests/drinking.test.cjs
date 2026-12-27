const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createGameEngine } = require("../backend/src/gameEngine");
const { RuleSchedule } = require("../backend/src/modes/drinking/schedule");
const live = require("../backend/src/questions/liveEstimateQuestions.json");
const thoughts = require("../backend/src/questions/drinking2dumme1gedanke.json");
const rules = require("../backend/src/questions/drinkingRules.json");
const words = require("../backend/src/questions/montagsmalerWords.json");
const { COLORS, WIDTHS } = require("../backend/src/montagsmalerUtils");

const timer = { ...live.find(q => q.type === "timer"), id: "live" };
const number = { ...live.find(q => q.type === "number"), id: "live" };
const drawing = { id: "drawing" };
const task = { id: "names", task: "[name1] trinkt [sips]!" };

function fixture(t, questions, sips = 2) {
  const events = [];
  const io = { to() { return this; }, emit(event, data) { events.push({ event, data }); } };
  const host = { id: "host:room", name: "Host", points: 0 };
  const players = ["Anna", "Bob", "Chris"].map((name, i) => ({ id: "p" + i, name, socketId: "s" + i, points: 0 }));
  const engine = createGameEngine();
  engine.setPlayers(players);
  engine.selectMode("drinking", io, { adminName: host.name, host, schlueckeCount: sips });
  t.after(() => engine.disposeMode());
  const mode = engine.currentMode;
  if (questions) {
    mode.questions = questions;
    mode.picker.counts.clear();
    mode.picker.last = null;
    mode.start();
  }
  const view = id => engine.getState({ role: id === host.id ? "admin" : "player", playerId: id });
  const act = (id, action, data = {}) => {
    const payload = { action, roundId: mode.roundId, ...data };
    if (id === host.id) engine.handleAdminAction(payload);
    else engine.handlePlayerAction({ id: players.find(p => p.id === id).socketId }, payload);
  };
  const next = () => act(host.id, "next_question");
  return { engine, mode, host, players, events, view, act, next };
}

test("DrinkGame mixes every pool evenly, keeps all existing cards and counts each mini game once", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const { mode, host, act, next, view } = fixture(t);
  const ids = mode.questions.map(q => q.id);
  const kinds = ["2d1g", "drawing", "live", "names", "schaetz", "werwuerde"];
  const pools = ["drinkingNames", "drinkingWerWuerde", "estimateQuestionsSelbst"]
    .map(file => require("../backend/src/questions/" + file + ".json"));
  assert.equal(ids.length, kinds.length * Math.max(thoughts.length, live.length, ...pools.map(pool => pool.length)));
  for (let i = 0; i < ids.length; i += kinds.length) assert.deepEqual(ids.slice(i, i + kinds.length).sort(), kinds);
  const categories = mode.questions.filter(q => q.id === "2d1g").map(q => q.was);
  assert.deepEqual(categories.slice(0, thoughts.length).sort(), thoughts.map(q => q.was).sort());
  assert.equal(new Set(categories).size, thoughts.length);
  assert.ok(ids.every((id, i) => id !== ids[i - 1]));
  for (const source of pools) {
    for (const q of source) assert.ok(mode.questions.includes(q));
  }
  let previousActor;
  let previousRuleStart = 0;
  let lastRule;
  let endCount = 0;
  const titles = new Set();
  for (let round = 0; round < ids.length; round++) {
    const notice = view(host.id).ruleNotice;
    if (notice) {
      assert.equal(view(host.id).screen, "rule");
      assert.equal(mode.mini, null);
      assert.equal(notice.type, lastRule ? "ended" : "start");
      if (lastRule) assert.equal(notice.title, lastRule.title);
      else assert.deepEqual(notice, { type: "start", ...mode.rules.active });
      act(host.id, "continue_rule");
    }
    const state = view(host.id);
    assert.equal(mode.completed, round);
    assert.equal(state.questKind, ids[round]);
    if (state.rule) {
      assert.deepEqual(Object.keys(state.rule), ["title", "description"]);
      assert.ok(state.rule.description.includes("2 Schlücke"));
      if (!lastRule) {
        if (titles.size === rules.length) titles.clear();
        if (previousRuleStart === 0) {
          assert.ok(round >= 3 && round <= 6);
        } else {
          assert.ok(round - previousRuleStart >= 8 && round - previousRuleStart <= 12);
        }
        assert.ok(!titles.has(state.rule.title));
        titles.add(state.rule.title);
        previousRuleStart = round;
      }
    }
    if (lastRule && !state.rule) {
      assert.equal(notice.type, "ended");
      assert.ok(round - previousRuleStart >= 4 && round - previousRuleStart <= 6);
      endCount++;
    }
    lastRule = state.rule;
    if (mode.mini) {
      next();
      assert.equal(mode.completed, round);
      if (state.questKind === "2d1g") {
        previousActor = null;
        assert.equal(new Set(state.mini.names).size, 2);
        t.mock.timers.tick(8000);
        act(host.id, "evaluate_pair", { same: true });
      } else if (state.questKind === "drawing") {
        assert.notEqual(mode.mini.drawerId(), previousActor);
        previousActor = mode.mini.drawerId();
        const guesser = mode.mini.turnGuessers[0];
        act(guesser, "guess_word", { value: mode.mini.word.word, sessionId: state.mini.sessionId, drawingId: state.mini.drawingId });
      } else {
        const actor = mode.mini.actor.id;
        assert.notEqual(actor, previousActor);
        previousActor = actor;
        for (const id of mode.mini.estimators.keys()) act(id, "live_estimate", { value: 1 });
        act(actor, mode.mini.question.type === "timer" ? "finish_live" : "submit_live", { value: 2 });
      }
      assert.equal(view(host.id).voted, true);
      if (mode.distribution) act(host.id, "skip_sips", { version: 0 });
    } else if (!state.voted) act(host.id, "reveal_question");
    const previousId = mode.roundId;
    next();
    act(host.id, "next_question", { roundId: previousId });
    assert.equal(mode.completed, round + 1);
  }
  if (view(host.id).ruleNotice) {
    assert.equal(view(host.id).ruleNotice.type, "ended");
    act(host.id, "continue_rule");
  }
  assert.ok(endCount >= 5);
  assert.equal(view(host.id).screen, "end");
  const counts = [...mode.picker.counts.values()];
  assert.ok(Math.max(...counts) - Math.min(...counts) <= 1);
});

test("DrinkGame rejects missing, stale and repeated actions for regular tasks", t => {
  const vote = { id: "werwuerde", task: "Wer?" };
  const estimate = { id: "schaetz", question: "Wie viele?", answer: 2 };
  const { mode, host, players, view, act, next } = fixture(t, [vote, estimate, task]);
  const first = mode.roundId;
  const alice = players[0].id;
  act(alice, "select_player", { value: "Bob", roundId: undefined });
  act(host.id, "reveal_question", { roundId: undefined });
  next();
  assert.equal(view(alice).voteCount, 0);
  assert.equal(mode.completed, 0);
  act(alice, "select_player", { value: "Bob" });
  act(alice, "select_player", { value: "Anna" });
  assert.deepEqual(view(alice).selectedPlayers, { Anna: "Bob" });
  assert.deepEqual(view(host.id).selectedPlayers, {});
  act(host.id, "reveal_question");
  next();
  act(host.id, "next_question", { roundId: first });
  act(host.id, "reveal_question", { roundId: first });
  act(alice, "schaetz_wert", { value: 9, roundId: first });
  assert.equal(view(alice).voted, false);
  assert.deepEqual(view(alice).playerEstimates, {});
  act(alice, "schaetz_wert", { value: 0 });
  act(alice, "schaetz_wert", { value: 8 });
  assert.equal(view(alice).playerEstimates.Anna, 0);
  mode.setPresence({ playerIds: [alice], hostConnected: false });
  assert.equal(view(alice).voted, true);
  mode.setPresence({ playerIds: players.map(p => p.id), hostConnected: true });
  assert.equal(view(host.id).voted, true);
  assert.equal(view(host.id).estimateRanking.length, 1);
});

test("DrinkGame skips tasks requiring more connected participants than available", t => {
  const triple = { id: "names", task: "[name1], [name2], [name3]" };
  const double = { id: "names", task: "[name1] und [name2]" };
  const { mode, players, host, view, next } = fixture(t, [task, triple, double, triple, double, task]);
  mode.setPresence({ playerIds: [players[0].id], hostConnected: true });
  next();
  assert.equal(mode.currentIndex, 2);
  assert.equal(mode.completed, 1);
  assert.deepEqual(view(host.id).taskName.split(" und ").sort(), ["Anna", "Host"]);
  mode.setPresence({ playerIds: [], hostConnected: true });
  next();
  assert.equal(mode.currentIndex, 5);
  assert.equal(mode.completed, 2);
  assert.equal(view(host.id).taskName, "Host trinkt 2 Schlücke!");
});

test("Rule notices wait for the host, do not count as rounds and delay the next timer", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const { mode, host, players, view, act, next } = fixture(t, [task, thoughts[0], task, task, task, task, task, task, task]);
  mode.rules.nextStart = 1;
  next();
  const notice = view(host.id);
  assert.deepEqual(view(players[0].id).ruleNotice, notice.ruleNotice);
  assert.equal(notice.ruleNotice.type, "start");
  assert.equal(mode.mini, null);
  next();
  act(players[0].id, "continue_rule");
  t.mock.timers.tick(10000);
  assert.equal(mode.completed, 1);
  assert.equal(view(host.id).screen, "rule");
  act(host.id, "continue_rule");
  assert.equal(view(host.id).mini.deadline - Date.now(), 8000);
  assert.equal(view(host.id).rule.title, notice.ruleNotice.title);
  t.mock.timers.tick(8000);
  act(host.id, "evaluate_pair", { same: false });
  for (let round = 1; round < mode.rules.endAt; round++) next();
  assert.deepEqual(view(host.id).ruleNotice, { type: "ended", title: notice.ruleNotice.title });
  act(host.id, "continue_rule", { roundId: notice.roundId });
  assert.equal(view(host.id).screen, "rule");
  act(host.id, "continue_rule");
  assert.equal(view(host.id).rule, null);
  assert.equal(mode.completed, mode.rules.endAt);
});

test("2d1g: server countdown, host-only evaluation and one shared distribution", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const { mode, host, players, view, act, next } = fixture(t, [thoughts[0], thoughts[1], task], 3);
  const [first, second] = mode.mini.pair;
  const observer = players.find(p => !mode.mini.pair.some(member => member.id === p.id));
  const before = view(host.id);
  assert.equal(before.mini.deadline - before.mini.serverNow, 8000);
  assert.equal(before.mini.category, thoughts[0].was);
  assert.deepEqual(view(observer.id).mini.names, before.mini.names);
  assert.equal(view(first.id).mini.selected, true);
  assert.equal(view(observer.id).mini.selected, false);
  act(host.id, "evaluate_pair", { same: true });
  t.mock.timers.tick(7000);
  assert.equal(view(first.id).mini.deadline - view(first.id).mini.serverNow, 1000);
  assert.equal(view(first.id).mini.phase, "countdown");
  t.mock.timers.tick(1000);
  act(observer.id, "evaluate_pair", { same: true });
  assert.equal(view(first.id).mini.phase, "answer");
  act(host.id, "evaluate_pair", { same: true });
  act(host.id, "evaluate_pair", { same: false });
  assert.equal(view(observer.id).mini.phase, "same");
  assert.equal(view(first.id).distribution.remaining, 3);
  assert.equal(view(second.id).distribution.canGive, true);
  assert.equal(view(observer.id).distribution.canGive, false);
  act(first.id, "give_sip", { targetId: observer.id, version: 0 });
  act(second.id, "give_sip", { targetId: observer.id, version: 0 });
  assert.equal(view(observer.id).distribution.remaining, 2);
  act(second.id, "give_sip", { targetId: observer.id, version: 1 });
  assert.equal(view(observer.id).distribution.assignments[0].count, 2);
  next();
  assert.equal(mode.completed, 0);
  act(observer.id, "skip_sips", { version: 2 });
  act(host.id, "skip_sips", { version: 1 });
  assert.equal(view(host.id).distribution.remaining, 1);
  act(host.id, "skip_sips", { version: 2 });
  assert.equal(view(first.id).distribution.skipped, true);
  next();
  t.mock.timers.tick(8000);
  act(host.id, "evaluate_pair", { same: false });
  assert.equal(view(observer.id).mini.phase, "different");
  assert.equal(view(observer.id).distribution, null);
  assert.equal(view(observer.id).sips, 3);
  next();
  assert.equal(mode.completed, 2);
});

test("2d1g skips solo rounds, handles two participants and cancels abandoned countdowns", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const { mode, host, players, view, act, next, engine } = fixture(t, [thoughts[0], thoughts[1], task]);
  mode.setPresence({ playerIds: [players[0].id], hostConnected: true });
  mode.start();
  assert.equal(mode.mini.pair.length, 2);
  t.mock.timers.tick(8000);
  act(host.id, "evaluate_pair", { same: true });
  assert.deepEqual(view(host.id).distribution.recipients, [{ id: players[0].id, name: players[0].name }]);
  next();
  assert.equal(mode.completed, 0);
  act(host.id, "skip_sips", { version: 0 });
  next();
  const abandoned = mode.mini;
  engine.setPlayers([]);
  assert.equal(abandoned.phase, "cancelled");
  t.mock.timers.tick(8000);
  assert.equal(abandoned.phase, "cancelled");
  mode.currentIndex = 0;
  mode.start();
  assert.equal(view(host.id).questKind, "names");
  assert.equal(mode.completed, 1);
});

test("DrinkGame rule pool cycles without repeats and keeps the configured singular amount", () => {
  const schedule = new RuleSchedule("1 Schluck");
  const seen = new Set();
  for (let i = 0; i < rules.length; i++) {
    const start = schedule.nextStart;
    schedule.advance(start);
    assert.ok(!seen.has(schedule.active.title));
    assert.ok(schedule.active.description.includes("1 Schluck"));
    seen.add(schedule.active.title);
    schedule.advance(schedule.endAt);
    assert.equal(schedule.active, null);
  }
  schedule.advance(schedule.nextStart);
  assert.ok(seen.has(schedule.active.title));
});

test("Live timer hides private fields, ignores forged actions, resumes and measures elapsed server time", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const { mode, host, players, view, act, next } = fixture(t, [timer, task]);
  const actor = mode.mini.actor.id;
  const [a, b, c] = [...mode.mini.estimators.keys()];
  assert.equal(view(actor).mini.question, undefined);
  assert.equal(view(actor).mini.task, undefined);
  assert.equal(view(a).mini.task, undefined);
  assert.ok(view(a).mini.question.includes(mode.mini.actor.name));
  act(actor, "live_estimate", { value: 0 });
  act(a, "live_estimate", { value: -1 });
  assert.equal(view(a).mini.submitted, 0);
  act(a, "live_estimate", { value: 3 });
  act(a, "live_estimate", { value: 10 });
  assert.equal(view(a).mini.ownEstimate, 3);
  assert.equal(view(b).mini.ownEstimate, null);
  assert.equal(view(b).mini.submitted, 1);
  act(b, "live_estimate", { value: 5 });
  const online = [host.id, ...players.map(p => p.id)].filter(id => id !== c);
  mode.setPresence({ playerIds: online, hostConnected: c !== host.id });
  assert.equal(view(actor).mini.phase, "perform");
  assert.equal(view(actor).mini.task, timer.task);
  assert.equal(view(b).mini.task, undefined);
  act(b, "finish_live");
  act(actor, "submit_live", { value: 45 });
  t.mock.timers.tick(4000);
  assert.equal(view(actor).mini.elapsedMs, 4000);
  act(actor, "finish_live", { value: 1 });
  act(actor, "finish_live");
  assert.equal(view(a).mini.actual, 4);
  assert.deepEqual(view(a).mini.ranking.map(r => r.diff), [1, 1]);
  assert.equal(view(a).distribution.winners.length, 2);
  assert.equal(view(actor).distribution.canGive, false);
  act(actor, "give_sip", { targetId: a, version: 0 });
  act(a, "give_sip", { targetId: actor, version: 0 });
  act(b, "give_sip", { targetId: actor, version: 0 });
  assert.equal(view(b).distribution.remaining, 1);
  act(b, "give_sip", { targetId: actor, version: 1 });
  act(a, "give_sip", { targetId: actor, version: 2 });
  assert.equal(view(a).distribution.remaining, 0);
  assert.equal(view(a).distribution.assignments[0].count, 2);
  mode.setPresence({ playerIds: players.map(p => p.id), hostConnected: true });
  next();
  assert.equal(view(actor).questKind, "names");
});

test("Live number accepts zero and allows only the selected person to complete or abort", t => {
  const { mode, view, act, next } = fixture(t, [number, number, number]);
  const actor = mode.mini.actor.id;
  const ids = [...mode.mini.estimators.keys()];
  for (const id of ids) act(id, "live_estimate", { value: 2 });
  act(ids[0], "submit_live", { value: 23 });
  act(actor, "finish_live");
  assert.equal(view(actor).mini.phase, "perform");
  act(actor, "submit_live", { value: 0 });
  assert.equal(view(actor).mini.actual, 0);
  assert.equal(view(actor).distribution.winners.length, 3);
  act(ids[0], "skip_sips", { version: 0 });
  assert.equal(view(actor).distribution.remaining, 0);
  next();
  const nextActor = mode.mini.actor.id;
  act(nextActor, "abort_live");
  assert.equal(view(nextActor).mini.phase, "aborted");
  assert.equal(view(nextActor).distribution, null);
  next();
  const last = mode.mini.actor.id;
  for (const id of mode.mini.estimators.keys()) act(id, "live_estimate", { value: 3 });
  act(last, "abort_live");
  assert.equal(view(last).mini.phase, "aborted");
  assert.equal(view(last).mini.actual, undefined);
});

test("DrinkGame drawing uses the shared stroke stream and stops at first correct guess or timeout", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const { mode, host, players, events, view, act, next } = fixture(t, [drawing, drawing, task]);
  const drawer = mode.mini.drawerId();
  const [first, second] = mode.mini.turnGuessers;
  const { drawingId, sessionId, word } = view(drawer).mini;
  assert.equal(view(drawer).mini.isPerson, mode.mini.word.id === "person");
  assert.equal(view(first).mini.isPerson, undefined);
  assert.ok(words.some(entry => entry.word === word) || mode.participants.some(p => p.name === word));
  assert.equal(view(first).mini.word, null);
  assert.equal(view(first).mini.remainingMs, 30000);
  const stroke = { id: "a", from: 0, points: [[0.1, 0.1]], color: COLORS[0], width: WIDTHS[1], done: true };
  act(first, "draw_stroke", { drawingId, sessionId, stroke });
  assert.equal(view(drawer).mini.drawing.strokes.length, 0);
  act(drawer, "draw_stroke", { drawingId, sessionId, stroke });
  assert.equal(events.at(-1).event, "drawing_update");
  assert.equal(view(first).mini.drawing.strokes.length, 1);
  act(first, "guess_word", { drawingId, sessionId, value: word });
  act(second, "guess_word", { drawingId, sessionId, value: word });
  assert.equal(view(second).mini.word, word);
  assert.equal(view(second).distribution.canGive, false);
  assert.equal(view(first).distribution.canGive, true);
  assert.equal(mode.mini.phaseTimer, null);
  assert.ok([...players, host].every(player => player.points === 0));
  next();
  assert.equal(mode.completed, 0);
  act(first, "skip_sips", { version: 0 });
  next();
  t.mock.timers.tick(29999);
  assert.equal(view(first).voted, false);
  t.mock.timers.tick(1);
  assert.equal(view(first).voted, true);
  assert.equal(view(first).distribution, null);
  assert.equal(view(first).mini.reason, "Zeit abgelaufen");
  next();
  assert.equal(view(first).questKind, "names");
});
