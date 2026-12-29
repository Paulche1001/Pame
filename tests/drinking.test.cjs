const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { createGameEngine } = require("../backend/src/gameEngine");
const { RuleSchedule } = require("../backend/src/modes/drinking/schedule");
const live = require("../backend/src/questions/liveEstimateQuestions.json");
const thoughts = require("../backend/src/questions/drinking2dumme1gedanke.json");
const neverEver = require("../backend/src/questions/drinkingNeverEver.json");
const whoSaidIt = require("../backend/src/questions/drinkingWhoSaidIt.json");
const pantomime = require("../backend/src/questions/drinkingPantomime.json");
const rules = require("../backend/src/questions/drinkingRules.json");
const words = require("../backend/src/questions/montagsmalerWords.json");
const { COLORS, WIDTHS } = require("../backend/src/montagsmalerUtils");

const timer = { ...live.find(q => q.type === "timer"), id: "live" };
const number = { ...live.find(q => q.type === "number"), id: "live" };
const drawing = { id: "drawing" };
const dice = { id: "dice" };
const race = { id: "rocketRace" };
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
  const kinds = ["2d1g", "dice", "drawing", "live", "names", "pantomime", "rocketRace", "schaetz", "werwuerde", "whoSaidIt"];
  const pools = ["drinkingNames", "drinkingWerWuerde", "estimateQuestionsSelbst"]
    .map(file => require("../backend/src/questions/" + file + ".json"));
  pools.push(whoSaidIt, pantomime);
  const regular = ids.filter(id => id !== "neverEver");
  assert.equal(regular.length, kinds.length * Math.max(neverEver.length, thoughts.length, live.length, ...pools.map(pool => pool.length)));
  for (let i = 0; i < regular.length; i += kinds.length) assert.deepEqual(regular.slice(i, i + kinds.length).sort(), kinds);
  assert.deepEqual(mode.questions.filter(q => q.id === "neverEver").map(q => q.was).sort(), neverEver.map(q => q.was).sort());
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
  let deckIndex = 0;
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
    if (state.rule?.title === "Schweigeminute" && ids[deckIndex] === "pantomime") deckIndex++;
    if (deckIndex === ids.length) break;
    assert.equal(state.questKind, ids[deckIndex++]);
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
        t.mock.timers.tick(mode.mini.deadline - Date.now());
        act(host.id, "evaluate_pair", { same: true });
      } else if (state.questKind === "rocketRace") {
        for (const id of mode.online) act(id, "race_bet", { rocket: "Nova", stake: 1 });
        t.mock.timers.tick(15000);
      } else if (state.questKind === "whoSaidIt") {
        for (const id of mode.online) act(id, "who_answer", { value: id });
        const target = mode.mini.target.id;
        assert.notEqual(target, previousActor);
        previousActor = target;
        for (const id of mode.online) if (id !== target) act(id, "who_vote", { value: mode.mini.choices[0].id });
      } else if (state.questKind === "dice") {
        const actor = mode.mini.actor.id;
        assert.notEqual(actor, previousActor);
        previousActor = actor;
        act(actor, "roll_dice");
        t.mock.timers.tick(1500);
      } else if (state.questKind === "pantomime") {
        const actor = mode.mini.actor.id;
        assert.notEqual(actor, previousActor);
        previousActor = actor;
        act(actor, "pantomime_start");
        act(actor, "pantomime_guessed");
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

test("Pantomime keeps the word private until the actor ends the round without naming a winner", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const { mode, host, players, view, act, next } = fixture(t, [pantomime[0], task], 3);
  const { id: actor } = mode.mini.actor;
  const others = [...players, host].filter(p => p.id !== actor);
  const [guesser] = others;
  const checkPrivacy = () => {
    assert.equal(view(actor).mini.word, pantomime[0].was);
    for (const { id } of others) assert.ok(!JSON.stringify(view(id)).includes(pantomime[0].was));
  };
  checkPrivacy();
  act(guesser.id, "pantomime_start", { playerId: actor });
  act(actor, "pantomime_start", { roundId: "old" });
  assert.equal(view(actor).mini.phase, "ready");
  act(actor, "pantomime_start");
  const deadline = Date.now() + 60_000;
  t.mock.timers.tick(5000);
  act(actor, "pantomime_start");
  act(guesser.id, "pantomime_guessed");
  assert.equal(view(guesser.id).mini.deadline, deadline);
  assert.equal(view(guesser.id).mini.serverNow, Date.now());
  checkPrivacy();
  next();
  assert.equal(mode.completed, 0);
  act(actor, "pantomime_guessed");
  assert.equal(view(host.id).voted, true);
  t.mock.timers.tick(60_000);
  for (const { id } of [host, ...players]) {
    assert.equal(view(id).mini.phase, "result");
    assert.equal(view(id).mini.guessed, true);
    assert.equal(view(id).mini.winner, undefined);
    assert.equal(view(id).mini.deadline, undefined);
    assert.equal(view(id).mini.word, pantomime[0].was);
    assert.equal(view(id).sips, 3);
  }
  next();
  assert.equal(mode.completed, 1);
});

test("Pantomime restores the actor after reconnect and times out once after 60 seconds", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const { mode, players, host, view, act } = fixture(t, [pantomime[1]], 1);
  const actor = mode.mini.actor.id;
  act(actor, "pantomime_start");
  const deadline = view(actor).mini.deadline;
  mode.setPresence({ playerIds: players.filter(p => p.id !== actor).map(p => p.id), hostConnected: actor !== host.id });
  t.mock.timers.tick(20_000);
  mode.setPresence({ playerIds: players.map(p => p.id), hostConnected: true });
  assert.equal(view(actor).mini.word, pantomime[1].was);
  assert.equal(view(actor).mini.deadline, deadline);
  t.mock.timers.tick(39_999);
  assert.equal(view(host.id).voted, false);
  t.mock.timers.tick(1);
  act(actor, "pantomime_guessed");
  assert.equal(view(host.id).voted, true);
  assert.equal(view(host.id).mini.guessed, false);
  assert.equal(view(host.id).mini.word, pantomime[1].was);
  assert.equal(view(host.id).sips, 1);
});

test("Pantomime skips during silence, supports opting out and clears timers when the actor leaves", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const { mode, host, players, view, act, next, engine } = fixture(t, [task, ...pantomime.slice(0, 2), task, ...pantomime.slice(2, 4)]);
  mode.rules.nextStart = 10;
  mode.rules.active = rules.find(rule => rule.title === "Schweigeminute");
  next();
  assert.equal(view(host.id).questKind, "names");
  assert.equal(mode.completed, 1);
  mode.rules.active = null;
  next();
  act(mode.mini.actor.id, "pantomime_skip");
  assert.equal(view(host.id).mini.phase, "skipped");
  assert.equal(view(host.id).mini.word, undefined);
  mode.picker.select = () => players[0];
  next();
  act(players[0].id, "pantomime_start");
  engine.setPlayers(players.slice(1));
  t.mock.timers.tick(60_000);
  assert.equal(view(host.id).mini.phase, "skipped");
  assert.equal(view(host.id).mini.word, undefined);
});

test("Who said it groups answers, hides authors and votes, and excludes the target from penalties", t => {
  const { mode, host, players, view, act, next } = fixture(t, [whoSaidIt[0], task], 3);
  const [anna, bob, chris] = players;
  mode.picker.select = candidates => candidates.find(p => p.id === host.id);
  act(host.id, "who_answer", { value: "  Rote   Schuhe " });
  act(anna.id, "who_answer", { value: "ROTE schuhe" });
  act(anna.id, "who_answer", { value: "Doppelt" });
  act(bob.id, "who_answer", { value: "  " });
  assert.equal(view(bob.id).mini.submitted, 2);
  assert.equal(view(bob.id).mini.ownAnswer, undefined);
  assert.equal(JSON.stringify(view(bob.id)).includes("Schuhe"), false);
  assert.equal(view(host.id).mini.ownAnswer, "Rote Schuhe");
  act(bob.id, "who_answer", { value: "Blaue Schuhe" });
  act(chris.id, "who_answer", { value: "Grüne Schuhe" });
  const vote = view(anna.id).mini;
  assert.equal(vote.phase, "vote");
  assert.equal(vote.target, host.name);
  assert.equal(vote.choices.length, 3);
  assert.ok(vote.choices.every(choice => Object.keys(choice).sort().join() === "id,text"));
  assert.deepEqual(view(bob.id).mini.choices, vote.choices);
  assert.equal(view(host.id).mini.isTarget, true);
  assert.equal(view(host.id).mini.choices, undefined);
  const correct = vote.choices.find(choice => choice.text.toLowerCase() === "rote schuhe");
  const other = vote.choices.find(choice => choice !== correct);
  act(host.id, "who_vote", { value: other.id });
  act(anna.id, "who_vote", { value: correct.id });
  act(anna.id, "who_vote", { value: other.id });
  act(bob.id, "who_vote", { value: "invalid" });
  assert.equal(view(bob.id).mini.submitted, 1);
  assert.equal(view(bob.id).mini.voted, false);
  assert.equal(view(bob.id).mini.right, undefined);
  assert.equal(view(anna.id).mini.ownVoteId, undefined);
  assert.equal(view(host.id).mini.wrong, undefined);
  next();
  assert.equal(mode.completed, 0);
  act(bob.id, "who_vote", { value: other.id });
  act(chris.id, "who_vote", { value: correct.id });
  const result = view(host.id).mini;
  assert.equal(result.phase, "results");
  assert.deepEqual(result.right, ["Anna", "Chris"]);
  assert.deepEqual(result.wrong, ["Bob"]);
  assert.equal(result.ownVoteId, undefined);
  assert.equal(view(anna.id).mini.ownVoteId, correct.id);
  assert.equal(view(bob.id).mini.ownVoteId, other.id);
  assert.deepEqual(result.choices.find(choice => choice.correct).authors.sort(), ["Anna", "Host"]);
  assert.equal(view(host.id).sips, 3);
  next();
  assert.equal(view(host.id).questKind, "names");
});

test("Who said it rejects opt-outs in both phases even when all answers match", t => {
  const { mode, host, players, view, act } = fixture(t, [whoSaidIt[0]]);
  const [anna, bob, chris] = players;
  mode.picker.select = candidates => candidates.find(p => p.id === host.id);
  act(chris.id, "who_pass");
  act(anna.id, "who_answer", { value: "Eis" });
  assert.equal(view(host.id).mini.submitted, 1);
  assert.equal(view(host.id).mini.total, 4);
  act(bob.id, "who_answer", { value: "Eis" });
  act(host.id, "who_answer", { value: "Eis" });
  assert.equal(view(chris.id).mini.phase, "answer");
  act(chris.id, "who_answer", { value: "Eis" });
  assert.equal(view(anna.id).mini.choices.length, 1);
  act(bob.id, "who_pass");
  assert.equal(view(anna.id).mini.submitted, 0);
  assert.equal(view(anna.id).mini.total, 3);
  act(anna.id, "who_vote", { value: view(anna.id).mini.choices[0].id });
  act(chris.id, "who_vote", { value: view(chris.id).mini.choices[0].id });
  assert.equal(view(host.id).mini.phase, "vote");
  act(bob.id, "who_vote", { value: view(bob.id).mini.choices[0].id });
  const result = view(host.id).mini;
  assert.deepEqual(result.right, ["Anna", "Chris", "Bob"]);
  assert.deepEqual(result.wrong, []);
  assert.deepEqual(result.choices[0].authors.sort(), ["Anna", "Bob", "Chris", "Host"]);
});

test("Who said it skips small groups and handles disconnected and new players", t => {
  const { mode, engine, players, host, view, act, next } = fixture(t, [whoSaidIt[0], whoSaidIt[1], task]);
  const [anna, bob, chris] = players;
  const late = { id: "late", name: "Dana", socketId: "s4" };
  engine.setPlayers([...players, late]);
  mode.setPresence({ playerIds: [...players.map(p => p.id), late.id], hostConnected: true });
  assert.equal(view(late.id).mini.spectator, true);
  assert.equal(view(late.id).mini.total, 4);
  mode.picker.select = candidates => candidates.find(p => p.id === anna.id);
  for (const p of [host, anna, bob]) act(p.id, "who_answer", { value: p.name });
  mode.setPresence({ playerIds: [anna.id, bob.id, late.id], hostConnected: true });
  assert.equal(view(host.id).mini.phase, "vote");
  assert.equal(view(late.id).mini.choices, undefined);
  mode.setPresence({ playerIds: [anna.id, bob.id, chris.id, late.id], hostConnected: true });
  assert.equal(view(chris.id).mini.spectator, true);
  act(host.id, "who_vote", { value: view(host.id).mini.choices[0].id });
  mode.setPresence({ playerIds: [anna.id, late.id], hostConnected: true });
  assert.equal(view(host.id).mini.phase, "results");
  next();
  assert.equal(view(late.id).mini.spectator, false);
  assert.equal(view(late.id).mini.total, 3);
  mode.currentIndex = 0;
  mode.setPresence({ playerIds: [anna.id], hostConnected: true });
  mode.start();
  assert.equal(view(host.id).questKind, "names");
  assert.equal(mode.completed, 1);
});

test("Rocket Race keeps bets private, shares a timed race and pays each winner separately", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const { mode, host, players, view, act, next } = fixture(t, [race, task]);
  const [anna, bob, chris] = players;
  const random = t.mock.method(crypto, "randomInt", (min, max) => max === undefined ? 0 : min);
  const bet = (id, rocket, stake) => act(id, "race_bet", { rocket, stake });
  for (const invalid of [0, 11, 1.5, "2"]) bet(anna.id, "Nova", invalid);
  bet(anna.id, "Other", 2);
  assert.equal(view(anna.id).mini.submitted, 0);
  bet(anna.id, "Nova", 10);
  bet(anna.id, "Orbit", 2);
  assert.equal(view(anna.id).mini.ownBet.stake, 10);
  assert.equal(view(host.id).mini.ownBet, undefined);
  assert.equal(view(bob.id).mini.bets, undefined);
  assert.equal(view(host.id).mini.paths, undefined);
  bet(host.id, "Nova", 1);
  bet(bob.id, "Blitz", 3);
  assert.equal(view(anna.id).mini.phase, "betting");
  mode.setPresence({ playerIds: [anna.id, bob.id], hostConnected: true });
  const flight = view(host.id).mini;
  assert.equal(flight.phase, "racing");
  assert.equal(flight.startAt - flight.serverNow, 3000);
  assert.equal(flight.durationMs, 12000);
  assert.deepEqual(random.mock.calls[0].arguments, [4]);
  assert.equal(flight.winner, undefined);
  assert.deepEqual(flight.paths, view(anna.id).mini.paths);
  assert.equal(flight.paths[0].at(-1), 1);
  assert.ok(flight.paths.slice(1).every(path => path.at(-1) < 1));
  assert.ok(flight.paths.every(path => path.every((value, i) => !i || value > path[i - 1])));
  t.mock.timers.tick(5000);
  mode.setPresence({ playerIds: players.map(p => p.id), hostConnected: true });
  assert.equal(view(chris.id).mini.startAt, flight.startAt);
  bet(chris.id, "Nova", 10);
  assert.equal(view(chris.id).mini.ownBet, undefined);
  t.mock.timers.tick(9999);
  assert.equal(view(host.id).mini.phase, "racing");
  t.mock.timers.tick(1);
  const result = view(anna.id).mini;
  assert.equal(result.winner, "Nova");
  assert.equal(result.bets.find(entry => entry.name === "Bob").stake, 3);
  assert.deepEqual(result.bets.filter(entry => entry.rocket === result.winner).map(entry => entry.stake * 2), [20, 2]);
  assert.equal(view(host.id).voted, true);
  next();
  assert.equal(mode.completed, 1);
});

test("Rocket Race can change leaders after halfway without changing the drawn winner", t => {
  const { host, players, act, view } = fixture(t, [race]);
  const draws = [0, 7, 1];
  t.mock.method(crypto, "randomInt", min => draws.shift() ?? min);
  for (const { id } of [host, ...players]) act(id, "race_bet", { rocket: "Komet", stake: 1 });
  const { paths } = view(host.id).mini;
  assert.ok(paths[1][7] > paths[0][7]);
  assert.ok(paths[0].at(-1) > paths[1].at(-1));
  assert.equal(paths[0].at(-1), 1);
});

test("Rocket Race rejects opt-outs and preserves bets across disconnects", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const { mode, engine, host, players, act, view, next } = fixture(t, [race, task]);
  for (const id of mode.online) act(id, "race_pass");
  assert.equal(view(host.id).mini.phase, "betting");
  assert.equal(view(host.id).mini.submitted, 0);
  t.mock.method(crypto, "randomInt", (min, max) => max === undefined ? 3 : min);
  const [anna, bob, chris] = players;
  act(anna.id, "race_bet", { rocket: "Blitz", stake: 5 });
  mode.setPresence({ playerIds: [bob.id, chris.id], hostConnected: true });
  for (const { id } of [host, bob, chris]) act(id, "race_bet", { rocket: "Orbit", stake: 1 });
  assert.equal(view(host.id).mini.phase, "racing");
  mode.setPresence({ playerIds: players.map(p => p.id), hostConnected: true });
  assert.equal(view(anna.id).mini.ownBet.rocket, "Blitz");
  t.mock.timers.tick(15000);
  assert.equal(view(anna.id).mini.winner, "Blitz");
  engine.setPlayers([bob, chris]);
  assert.equal(view(host.id).mini.bets[0].stake, 5);
  next();
  assert.equal(view(host.id).questKind, "names");
});

test("Dice only accepts the selected player's first roll and reveals the same result after 1.5s", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const { mode, host, players, view, act, next } = fixture(t, [dice, dice, task], 3);
  const random = t.mock.method(crypto, "randomInt", (min, max) => {
    assert.deepEqual([min, max], [1, 7]);
    return 6;
  });
  const actor = mode.mini.actor;
  const observer = [host, ...players].find(p => p.id !== actor.id);
  assert.equal(view(actor.id).mini.selected, true);
  assert.equal(view(observer.id).mini.selected, false);
  act(observer.id, "roll_dice");
  act(actor.id, "roll_dice", { roundId: "old" });
  assert.equal(random.mock.callCount(), 0);
  act(actor.id, "roll_dice", { value: 1 });
  act(actor.id, "roll_dice");
  act(host.id, "skip_roll");
  next();
  assert.equal(mode.completed, 0);
  t.mock.timers.tick(1499);
  for (const { id } of [host, ...players]) {
    const state = view(id);
    assert.equal(state.mini.phase, "rolling");
    assert.equal(state.mini.elapsedMs, 1499);
    assert.equal(state.mini.landing, 6);
    assert.equal(state.mini.value, undefined);
  }
  t.mock.timers.tick(1);
  act(actor.id, "roll_dice");
  assert.equal(random.mock.callCount(), 1);
  for (const { id } of [host, ...players]) {
    assert.equal(view(id).mini.value, 6);
    assert.equal(view(id).sips, 3);
    assert.equal(view(id).voted, true);
  }
  next();
  act(host.id, "skip_roll");
  assert.equal(view(observer.id).mini.phase, "skipped");
  next();
  assert.equal(mode.completed, 2);
});

test("Only the host can skip a dice round, even when a player is selected to roll", t => {
  const { mode, players, host, act, view } = fixture(t, [dice]);
  mode.picker.select = active => active.find(p => p.id === players[0].id);
  mode.start();
  act(players[0].id, "skip_roll");
  assert.equal(view(host.id).mini.phase, "ready");
  act(host.id, "skip_roll");
  assert.equal(view(players[0].id).mini.phase, "skipped");
});

test("A solo host can roll, changing modes cancels the timer and a departing roller skips the turn", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const { engine, mode, host, players, act, view } = fixture(t, [dice]);
  mode.setPresence({ playerIds: [players[0].id], hostConnected: true });
  mode.picker.select = active => active.find(p => p.id === players[0].id);
  mode.start();
  engine.setPlayers([]);
  assert.equal(view(host.id).mini.phase, "skipped");
  mode.picker.select = active => active[0];
  mode.start();
  assert.equal(view(host.id).mini.selected, true);
  act(host.id, "roll_dice");
  assert.equal(view(host.id).mini.phase, "rolling");
  engine.disposeMode();
  t.mock.timers.tick(1500);
  assert.equal(mode.mini.phase, "rolling");
});

test("Ich hab noch nie is immediately playable for everyone and only the host can advance", t => {
  const { mode, host, players, view, act, next } = fixture(t, [neverEver[0], task], 1);
  mode.rules.active = { title: "Test", description: "Eine Regel" };
  for (const { id } of [host, ...players]) {
    const state = view(id);
    assert.equal(state.questKind, "neverEver");
    assert.equal(state.taskName, neverEver[0].was);
    assert.equal(state.sips, 1);
    assert.deepEqual(state.rule, mode.rules.active);
    assert.equal(state.voted, true);
    assert.equal(state.mini, undefined);
  }
  act(players[0].id, "next_question");
  assert.equal(mode.completed, 0);
  next();
  assert.equal(mode.completed, 1);
  assert.equal(view(host.id).questKind, "names");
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
  assert.equal(view(host.id).mini.deadline - Date.now(), 10000);
  assert.equal(view(host.id).rule.title, notice.ruleNotice.title);
  t.mock.timers.tick(mode.mini.deadline - Date.now());
  act(host.id, "evaluate_pair", { same: false });
  for (let round = 1; round < mode.rules.endAt; round++) next();
  assert.deepEqual(view(host.id).ruleNotice, { type: "ended", title: notice.ruleNotice.title });
  act(host.id, "continue_rule", { roundId: notice.roundId });
  assert.equal(view(host.id).screen, "rule");
  act(host.id, "continue_rule");
  assert.equal(view(host.id).rule, null);
  assert.equal(mode.completed, mode.rules.endAt);
});

test("2d1g: server countdown, host-only evaluation and one shared award", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const { mode, host, players, view, act, next } = fixture(t, [thoughts[0], thoughts[1], task], 3);
  const [first, second] = mode.mini.pair;
  const observer = players.find(p => !mode.mini.pair.some(member => member.id === p.id));
  const before = view(host.id);
  assert.equal(before.mini.deadline - before.mini.serverNow, 10000);
  assert.equal(before.mini.category, thoughts[0].was);
  assert.deepEqual(view(observer.id).mini.names, before.mini.names);
  assert.equal(view(first.id).mini.selected, true);
  assert.equal(view(observer.id).mini.selected, false);
  act(host.id, "evaluate_pair", { same: true });
  t.mock.timers.tick(9000);
  assert.equal(view(first.id).mini.deadline - view(first.id).mini.serverNow, 1000);
  assert.equal(view(first.id).mini.phase, "countdown");
  t.mock.timers.tick(1000);
  act(observer.id, "evaluate_pair", { same: true });
  assert.equal(view(first.id).mini.phase, "answer");
  act(host.id, "evaluate_pair", { same: true });
  act(host.id, "evaluate_pair", { same: false });
  assert.equal(view(observer.id).mini.phase, "same");
  assert.deepEqual(view(observer.id).mini.names, [first.name, second.name]);
  assert.equal(view(host.id).voted, true);
  assert.equal(view(host.id).sips, 3);
  next();
  t.mock.timers.tick(mode.mini.deadline - Date.now());
  act(host.id, "evaluate_pair", { same: false });
  assert.equal(view(observer.id).mini.phase, "different");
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
  t.mock.timers.tick(mode.mini.deadline - Date.now());
  act(host.id, "evaluate_pair", { same: true });
  assert.equal(view(host.id).mini.phase, "same");
  next();
  const abandoned = mode.mini;
  engine.setPlayers([]);
  assert.equal(abandoned.phase, "cancelled");
  t.mock.timers.tick(abandoned.deadline - Date.now());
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
  assert.deepEqual(view(a).mini.winners, view(b).mini.ranking.map(row => row.name));
  assert.equal(view(actor).voted, true);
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
  assert.equal(view(actor).mini.winners.length, 3);
  next();
  const nextActor = mode.mini.actor.id;
  act(nextActor, "abort_live");
  assert.equal(view(nextActor).mini.phase, "aborted");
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
  const drawingMs = mode.mini.drawSeconds * 1000;
  assert.equal(view(first).mini.remainingMs, drawingMs);
  const stroke = { id: "a", from: 0, points: [[0.1, 0.1]], color: COLORS[0], width: WIDTHS[1], done: true };
  act(first, "draw_stroke", { drawingId, sessionId, stroke });
  assert.equal(view(drawer).mini.drawing.strokes.length, 0);
  act(drawer, "draw_stroke", { drawingId, sessionId, stroke });
  assert.equal(events.at(-1).event, "drawing_update");
  assert.equal(view(first).mini.drawing.strokes.length, 1);
  act(first, "guess_word", { drawingId, sessionId, value: word });
  act(second, "guess_word", { drawingId, sessionId, value: word });
  assert.equal(view(second).mini.word, word);
  assert.equal(view(second).mini.winner, mode.mini.roster.get(first).name);
  assert.equal(view(first).voted, true);
  assert.equal(mode.mini.phaseTimer, null);
  assert.ok([...players, host].every(player => player.points === 0));
  next();
  t.mock.timers.tick(drawingMs - 1);
  assert.equal(view(first).voted, false);
  t.mock.timers.tick(1);
  assert.equal(view(first).voted, true);
  assert.equal(view(first).mini.winner, undefined);
  assert.equal(view(first).mini.reason, "Zeit abgelaufen");
  next();
  assert.equal(view(first).questKind, "names");
});
