const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createGameEngine } = require("../backend/src/gameEngine");
const { hslToLab, hexToLab, deltaE2000 } = require("../backend/src/color");
const motifs = require("../backend/src/questions/guessColor.json");

const red = { h: 0, s: 100, l: 50 };
const gray = { h: 0, s: 0, l: 50 };

function game(t, options = {}) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const engine = createGameEngine();
  const host = { id: "host:local", name: "Paul", points: 2 };
  const players = ["Anna", "Bob", "Chris"].map((name, i) => ({ id: name, socketId: String(i), name, points: 0 }));
  engine.setPlayers(players);
  const io = { to() { return this; }, emit() {} };
  engine.selectMode("guesscolor", io, { ...options, host });
  const mode = engine.currentMode;
  const admin = () => engine.getState({ role: "admin" });
  const act = (action, color, roundId = mode.roundId) => engine.handleAdminAction({ action, color, roundId });
  const play = (i, color, action = "submit_color", roundId = mode.roundId) =>
    engine.handlePlayerAction({ id: String(i) }, { action, roundId, color, playerId: host.id, points: 999 });
  return { engine, host, players, mode, admin, act, play, tick: ms => t.mock.timers.tick(ms) };
}

test("color: sRGB D65 and CIEDE2000 reference pairs from Sharma, Wu and Dalal", () => {
  const close = (a, b) => assert.ok(Math.abs(a - b) < 0.0001, a + " vs " + b);
  hslToLab(red).forEach((value, i) => close(value, [53.2408, 80.0925, 67.2032][i]));
  assert.deepEqual(hslToLab({ ...red, h: 360 }), hexToLab("#ff0000"));
  assert.deepEqual(hslToLab({ h: 120, s: 100, l: 50 }), hexToLab("#00ff00"));
  assert.deepEqual(hslToLab({ ...gray, h: 350 }), hslToLab(gray));
  for (const [a, b, delta] of [
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, 3.1571, -77.2803], [50, 0, -82.7485], 2.8615],
    [[50, 0, 0], [50, -1, 2], 2.3669],
    [[50, 2.49, -0.001], [50, -2.49, 0.0011], 7.2195],
    [[50, 2.5, 0], [73, 25, -18], 27.1492],
    [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
  ]) {
    close(deltaE2000(a, b), delta);
    close(deltaE2000(b, a), delta);
  }
});

test("color: unique local templates contain only neutral masks for the target", () => {
  const sources = new Set();
  for (const { id, name, category, original, source, format, area } of motifs) {
    assert.match(id, /^[a-z0-9-]+$/);
    assert.ok(name && category && source);
    assert.match(original, /^#[a-f0-9]{6}$/i);
    const base = path.join(__dirname, "../frontend/public/guesscolor", id);
    if (format === "layers") {
      assert.ok(area);
      const [image, mask] = [".png", "-mask.png"].map(ext => fs.readFileSync(base + ext));
      for (const png of [image, mask]) {
        assert.equal(png.toString("hex", 0, 8), "89504e470d0a1a0a", id);
        assert.equal(png[25], 6, "RGBA expected for " + id);
        assert.equal(png.readUInt32BE(16), png.readUInt32BE(20), id);
      }
      assert.equal(image.readUInt32BE(16), mask.readUInt32BE(16), id);
      continue;
    }
    const svg = fs.readFileSync(base + ".svg", "utf8");
    assert.match(svg, /id="art"/);
    assert.match(svg, /fill="currentColor"/);
    assert.ok(!svg.toLowerCase().includes(original.toLowerCase()), id);
    assert.doesNotMatch(svg, /<script|href=|url\(|<image|<metadata|<style/i);
    assert.ok(!sources.has(svg));
    sources.add(svg);
  }
  assert.equal(new Set(motifs.map(m => m.id)).size, motifs.length);
  assert.ok(motifs.length >= 10, "Default round count must be playable");
});

test("color: layered motifs expose the area but keep the uploaded filename and solution private", t => {
  const { mode, act, admin } = game(t);
  const motif = motifs.find(m => m.id === "maggie");
  mode.deck[0] = motif;
  act("start_color");
  assert.deepEqual(admin().motif, {
    id: "maggie", name: "Maggie Simpson", format: "layers", area: "Schlafanzug und Schleife",
  });
  assert.ok(!JSON.stringify(admin()).includes(motif.original));
  assert.ok(!JSON.stringify(admin()).includes(motif.source));
});

test("color: secret drafts, validation, exact competition ranking, reveal order and round lock", t => {
  const { mode, engine, admin, act, play, tick, host, players } = game(t);
  assert.equal(admin().maxRounds, 10);
  assert.equal(admin().motif, undefined);
  mode.deck[0] = motifs.find(m => m.id === "youtube");
  act("start_color");
  const { roundId } = admin();
  for (const h of [null, Infinity, NaN, -1, 361, "4"]) play(0, { ...red, h });
  play(0, { ...red, s: 101 });
  play(0, { ...red, l: -1 });
  play(0, red, "submit_color", "old");
  assert.equal(admin().submittedCount, 0);
  play(0, red);
  play(0, gray);
  act("submit_color", { ...red, h: 360 });
  play(1, { ...red, h: 2 });
  const state = engine.getState({ role: "player", playerId: "Chris" });
  assert.equal(state.submittedCount, 3);
  assert.deepEqual(state.mine.color, gray);
  assert.equal(state.submittedNames, undefined);
  assert.ok(!JSON.stringify(state).includes("#FF0000"));
  assert.equal(admin().original, undefined);
  play(2, gray);
  assert.equal(admin().screen, "reveal");
  assert.equal(admin().original, "#FF0000");
  assert.deepEqual(admin().results, []);
  act("next_color");
  tick(1999);
  assert.equal(admin().results.length, 0);
  tick(1);
  assert.equal(admin().results[0].rank, 4);
  tick(1500);
  tick(1500);
  assert.equal(host.points, 2);
  tick(1500);
  assert.deepEqual(admin().results.map(r => [r.rank, r.points]), [[4, 0], [3, 1], [1, 3], [1, 3]]);
  assert.equal(admin().results.at(-1).similarity, 100);
  assert.deepEqual(players.map(p => p.points), [3, 1, 0]);
  assert.equal(host.points, 5);
  act("next_color");
  act("submit_color", red, roundId);
  assert.equal(admin().submittedCount, 0);
  assert.equal(admin().round, 2);
  assert.equal(host.points, 5);
  act("lobby");
  tick(65000);
  assert.equal(admin().screen, "lobby");
  assert.equal(admin().leaderboardHost.points, 5);
  assert.equal(mode.screen, "guess");
});

test("color: 60-second timeout, spectator host, draft restore, no repeats, rounded percentages do not decide ties", t => {
  const { engine, host, mode, admin, act, play, tick, players } = game(t, { participate: false, rounds: 999 });
  assert.equal(new Set(mode.deck.map(m => m.id)).size, motifs.length);
  mode.deck[0] = motifs.find(m => m.id === "youtube");
  act("start_color");
  act("submit_color", red);
  assert.equal(admin().mine, null);
  play(0, gray, "color_draft");
  play(0, red, "color_draft");
  play(1, { ...red, h: 0.001 });
  assert.deepEqual(admin().submittedNames, ["Bob"]);
  assert.equal(admin().total, 3);
  const late = { id: "late", name: "Late", socketId: "late" };
  engine.setPlayers([...players, late]);
  assert.equal(engine.getState({ role: "player", playerId: late.id }).mine, null);
  assert.deepEqual(engine.getState({ role: "player", playerId: "Anna" }).mine.color, red);
  tick(59999);
  assert.equal(admin().screen, "guess");
  tick(1);
  assert.equal(admin().screen, "reveal");
  tick(2000);
  tick(1500);
  tick(1500);
  const [, second, best] = admin().results;
  assert.equal(second.similarity.toFixed(1), best.similarity.toFixed(1));
  assert.equal(second.rank, 2);
  assert.equal(best.rank, 1);
  assert.equal(host.points, 2);
  act("end_color");
  assert.equal(admin().screen, "end");
  assert.ok(!admin().players.some(player => player.id === host.id));
});

test("color: the last offline player keeps their draft without blocking everyone else", t => {
  const { mode, act, play, admin, tick } = game(t, { participate: false });
  act("start_color");
  play(0, gray);
  play(1, gray);
  play(2, red, "color_draft");
  mode.setPresence({ playerIds: ["Anna", "Bob"], hostConnected: true });
  assert.equal(admin().screen, "reveal");
  tick(2000);
  tick(1500);
  tick(1500);
  assert.deepEqual(admin().results.find(entry => entry.id === "Chris").color, red);
});

test("color: leaving during a reveal cancels the timer and cannot credit a later game", t => {
  const { engine, act, tick, players, mode } = game(t, { rounds: 0 });
  assert.equal(mode.deck.length, 1);
  act("start_color");
  tick(60000);
  act("lobby");
  tick(2000);
  assert.equal(mode.shown, 0);
  assert.equal(engine.currentMode, null);
  assert.deepEqual(players.map(p => p.points), [0, 0, 0]);
});
