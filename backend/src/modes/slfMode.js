const { randomUUID } = require("node:crypto");
const { integer, shuffle, publicPlayers } = require("../utils");

const ALPHABET = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
const DRAW_MS = 3000;
const POINTS = { wrong: 0, dup: 1, correct: 2 };

function normalize(value) {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("de-DE");
}

function suggestedMarks(category, players, submissions) {
  const values = players.map(({ id }) => normalize(submissions[id]?.answers[category] ?? ""));
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return Object.fromEntries(players.map(({ id }, index) => {
    const value = values[index];
    return [id, !value ? "wrong" : counts.get(value) > 1 ? "dup" : "correct"];
  }));
}

module.exports = class SLFMode {
  constructor(io, players, options = {}) {
    this.io = io;
    this.players = players;
    this.host = options.host || { id: "host:local", name: options.adminName || "Spielleitung", points: 0 };
    this.online = new Set(options.connectedPlayerIds ?? players.map(p => p.id));
    this.hostActive = options.hostConnected !== false;
    this.categories = Array.isArray(options.categories)
      ? [...new Set(options.categories.filter(c => typeof c === "string")
        .map(c => c.trim().slice(0, 60)).filter(c => c && !["__proto__", "constructor", "prototype"].includes(c)))].slice(0, 20)
      : [];
    if (!this.categories.length) this.categories = ["Stadt", "Land", "Fluss"];
    this.maxRounds = integer(options.rounds ?? 5, 5, 1, ALPHABET.length);
    this.graceSeconds = integer(options.graceSeconds ?? 5, 5, 1, 60);
    this.letters = shuffle(ALPHABET);
    this.round = 0;
    this.roundId = randomUUID();
    this.screen = "intro";
    this.letter = null;
    this.submissions = {};
    this.marks = {};
    this.reviewIndex = 0;
    this.firstFinishPlayerId = null;
    this.lockAt = null;
    this.graceRemaining = null;
    this.drawTimer = null;
    this.lockTimer = null;
    this.graceInterval = null;
  }

  get name() { return "slf"; }
  get locked() { return this.screen === "review" || this.screen === "results"; }
  getScorePlayers() { return [...this.players, this.host]; }
  get activePlayers() {
    return this.getScorePlayers().filter(p => p === this.host ? this.hostActive : this.online.has(p.id));
  }
  get canReroll() {
    return this.screen === "input" && !this.firstFinishPlayerId && !Object.keys(this.submissions).length
      && this.letters.length > this.maxRounds - this.round;
  }
  start() { this.sendState(); }
  sendState() { this.io.emit("game_state"); }

  updatePlayers(list) {
    this.players = list;
    this.online = new Set(list.map(player => player.id));
    if (this.locked) {
      // Keep the last known total even if a player leaves during scoring.
      const totals = new Map(this.getScorePlayers().map(p => [p.id, p.points]));
      const rows = this.screen === "review" ? this.reviewPlayers : this.roundResults;
      for (const row of rows) row.points = totals.get(row.id) ?? row.points;
    }
    if (this.screen !== "input") return;
    const ids = new Set(this.getScorePlayers().map(p => p.id));
    this.submissions = Object.fromEntries(Object.entries(this.submissions).filter(([id]) => ids.has(id)));
  }

  setPresence({ playerIds, hostConnected }) {
    this.online = new Set(playerIds);
    if (hostConnected) this.hostActive = true;
    this.sendState();
  }

  expireHost() {
    this.hostActive = false;
    this.sendState();
  }

  clearTimers() {
    clearTimeout(this.drawTimer);
    clearTimeout(this.lockTimer);
    clearInterval(this.graceInterval);
    this.drawTimer = this.lockTimer = this.graceInterval = null;
  }

  startRound() {
    this.clearTimers();
    this.screen = "draw";
    this.roundId = randomUUID();
    this.letter = this.letters.pop();
    this.submissions = {};
    this.marks = {};
    this.reviewIndex = 0;
    this.reviewPlayers = [];
    this.roundResults = [];
    this.firstFinishPlayerId = null;
    this.lockAt = null;
    this.graceRemaining = null;
    this.animation = {
      startAt: Date.now(), durationMs: DRAW_MS,
      letters: shuffle(ALPHABET.filter(letter => letter !== this.letter)).slice(0, 18),
    };
    const roundId = this.roundId;
    this.drawTimer = setTimeout(() => {
      if (this.roundId !== roundId || this.screen !== "draw") return;
      this.drawTimer = null;
      this.screen = "input";
      this.sendState();
    }, DRAW_MS);
    this.drawTimer.unref?.();
    this.sendState();
  }

  getState({ role, playerId } = {}) {
    const admin = role === "admin";
    const viewerId = admin ? this.host.id : playerId;
    const active = this.activePlayers;
    return {
      mode: this.screen === "end" ? null : "slf", screen: this.screen, roundId: this.roundId,
      round: this.round, maxRounds: this.maxRounds, letter: this.letter, categories: this.categories,
      hostId: this.host.id, players: this.getScorePlayers(),
      ...(admin && { canReroll: this.canReroll }),
      ...(this.screen === "draw" && { animation: this.animation, serverNow: Date.now() }),
      submissions: this.locked ? this.submissions : Object.fromEntries(
        Object.entries(this.submissions).map(([id, sub]) => [id, id === viewerId ? sub : { ...sub, answers: {} }])
      ),
      activeCount: active.length, finishedCount: active.filter(p => this.submissions[p.id]?.finished).length,
      locked: this.locked, firstFinishPlayerId: this.firstFinishPlayerId,
      lockAt: this.lockAt, graceSeconds: this.graceSeconds, graceRemaining: this.graceRemaining,
      reviewIndex: this.reviewIndex, currentCategory: this.categories[this.reviewIndex], marks: this.marks,
      ...(this.screen === "review" && { reviewPlayers: this.reviewPlayers }),
      ...(this.screen === "results" && { roundResults: this.roundResults }),
    };
  }

  onPlayerAction(_, data) {
    const player = this.players.find(p => p.id === data.playerId);
    if (player && this.online.has(player.id)) this.submit(player, data);
  }

  submit(player, { action, answers, roundId }) {
    if (roundId !== this.roundId || this.screen !== "input" || this.submissions[player.id]?.finished) return;
    if (action !== "slf_submit" && action !== "slf_finish") return;
    if (this.lockAt && Date.now() >= this.lockAt) return this.lockInputs();
    const previous = this.submissions[player.id]?.answers;
    const next = Object.fromEntries(this.categories.map(cat => {
      const value = answers?.[cat] ?? previous?.[cat] ?? "";
      return [cat, typeof value === "string" ? value.slice(0, 1000) : ""];
    }));
    const finished = action === "slf_finish";
    this.submissions[player.id] = { name: player.name, answers: next, finished };
    if (finished && !this.firstFinishPlayerId) this.startCountdown(player.id);
    this.sendState();
  }

  startCountdown(playerId) {
    this.firstFinishPlayerId = playerId;
    this.lockAt = Date.now() + this.graceSeconds * 1000;
    this.graceRemaining = this.graceSeconds;
    this.graceInterval = setInterval(() => {
      const seconds = Math.ceil((this.lockAt - Date.now()) / 1000);
      if (seconds <= 0) return this.lockInputs();
      if (seconds !== this.graceRemaining) {
        this.graceRemaining = seconds;
        this.sendState();
      }
    }, 250);
    this.lockTimer = setTimeout(() => this.lockInputs(), this.graceSeconds * 1000);
    this.graceInterval.unref?.();
    this.lockTimer.unref?.();
  }

  lockInputs() {
    if (this.screen !== "input") return;
    this.clearTimers();
    this.screen = "review";
    this.graceRemaining = 0;
    this.reviewPlayers = publicPlayers(this.getScorePlayers());
    this.marks = Object.fromEntries(this.categories.map(cat => [cat, suggestedMarks(cat, this.reviewPlayers, this.submissions)]));
    this.sendState();
  }

  onAdminAction(data) {
    const { action, roundId, category, playerId, mark, reviewIndex } = data;
    if (roundId !== this.roundId || !this.hostActive) return;
    if (action === "slf_submit" || action === "slf_finish") return this.submit(this.host, data);
    if (action === "start_slf" && this.screen === "intro") {
      this.round = 1;
      return this.startRound();
    }
    if (action === "slf_reroll" && this.canReroll) return this.startRound();
    if (action === "slf_lock" && this.screen === "input") return this.lockInputs();
    if (action === "slf_next_round" && this.screen === "results") {
      if (this.round < this.maxRounds) {
        this.round++;
        return this.startRound();
      }
      this.screen = "end";
      return this.sendState();
    }
    if (this.screen !== "review" || reviewIndex !== this.reviewIndex) return;
    const last = this.categories.length - 1;
    if (action === "slf_mark" && category === this.categories[this.reviewIndex]
      && typeof mark === "string" && typeof playerId === "string"
      && Object.hasOwn(POINTS, mark) && Object.hasOwn(this.marks[category], playerId)) {
      if (this.marks[category][playerId] === mark) return;
      this.marks[category][playerId] = mark;
    } else if (action === "slf_next_category" && this.reviewIndex < last) {
      this.reviewIndex++;
    } else if (action === "slf_prev_category" && this.reviewIndex > 0) {
      this.reviewIndex--;
    } else if (action === "slf_finalize_round" && this.reviewIndex === last) {
      this.finishRound();
    } else return;
    this.sendState();
  }

  finishRound() {
    this.screen = "results";
    const players = new Map(this.getScorePlayers().map(p => [p.id, p]));
    this.roundResults = this.reviewPlayers.map(({ id, name, points }) => {
      const roundPoints = this.categories.reduce((sum, cat) => sum + POINTS[this.marks[cat][id]], 0);
      const player = players.get(id);
      const total = (player?.points ?? points) + roundPoints;
      if (player) player.points = total;
      return { id, name, roundPoints, points: total };
    });
    this.io.emit("players_update");
  }
};
