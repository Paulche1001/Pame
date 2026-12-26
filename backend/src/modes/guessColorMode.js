const { randomUUID } = require("node:crypto");
const { shuffle } = require("../utils");
const { hslToLab, hexToLab, deltaE2000 } = require("../color");
const motifs = require("../questions/guessColor.json");

const gray = { h: 0, s: 0, l: 50 };
function validColor(color) {
  const valid = (value, limit) => Number.isFinite(value) && value >= 0 && value <= limit;
  return valid(color?.h, 360) && valid(color.s, 100) && valid(color.l, 100);
}

function rankGuesses(entries, original) {
  const target = hexToLab(original);
  const sorted = entries.map(({ id, name, color }) => ({
    id, name, color, distance: deltaE2000(hslToLab(color), target),
  })).sort((a, b) => a.distance - b.distance);
  let rank = 0;
  return sorted.map(({ distance, ...entry }, index) => {
    if (!index || distance !== sorted[index - 1].distance) rank = index + 1;
    return { ...entry, rank, points: Math.max(0, 4 - rank), similarity: 100 * Math.exp(-distance / 30) };
  }).reverse();
}

module.exports = class GuessColorMode {
  static motifCount = motifs.length;

  constructor(io, players, options = {}) {
    this.io = io;
    this.players = players;
    this.name = "guesscolor";
    this.host = options.host || { id: "host:local", name: "Spielleitung", points: 0 };
    this.participate = options.participate !== false;
    this.online = new Set(options.connectedPlayerIds ?? players.map(p => p.id));
    this.hostActive = true;
    const rounds = Number.isInteger(options.rounds) ? options.rounds : 10;
    this.deck = shuffle(motifs).slice(0, Math.max(1, Math.min(motifs.length, rounds)));
    this.screen = "intro";
    this.round = 0;
    this.roundId = randomUUID();
    this.entries = new Map();
    this.results = [];
    this.shown = 0;
  }

  start() { this.send(); }
  send() { this.io.emit("game_state"); }
  dispose() { clearTimeout(this.timer); }
  getScorePlayers() { return this.participate ? [...this.players, this.host] : this.players; }
  activePlayers() {
    return this.getScorePlayers().filter(p => p === this.host ? this.hostActive : this.online.has(p.id));
  }
  setPresence({ playerIds, hostConnected }) {
    const couldStart = this.activePlayers().length > 0;
    this.online = new Set(playerIds);
    if (hostConnected) this.hostActive = true;
    this.checkComplete();
    if (couldStart !== (this.activePlayers().length > 0) && ["intro", "results"].includes(this.screen)) this.send();
  }
  expireHost() {
    this.hostActive = false;
    this.checkComplete();
  }
  updatePlayers(players) {
    this.players = players;
    this.online = new Set(players.map(player => player.id));
    if (this.screen !== "guess") return;
    const ids = new Set(this.getScorePlayers().map(p => p.id));
    for (const id of this.entries.keys()) {
      if (!ids.has(id)) this.entries.delete(id);
    }
    this.checkComplete();
  }
  checkComplete() {
    if (this.screen !== "guess") return;
    const active = this.activePlayers().filter(p => this.entries.has(p.id));
    if (!this.entries.size || (active.length && active.every(p => this.entries.get(p.id).submitted))) {
      this.reveal();
    }
  }
  startRound() {
    const active = this.activePlayers();
    if (!active.length || this.round >= this.deck.length) return;
    this.motif = this.deck[this.round++];
    this.roundId = randomUUID();
    this.screen = "guess";
    this.entries = new Map(active.map(({ id, name }) => [id, { id, name, color: gray, submitted: false }]));
    this.results = [];
    this.shown = 0;
    this.deadline = Date.now() + 60000;
    this.timer = setTimeout(() => this.reveal(), 60000);
    this.send();
  }

  onPlayerAction(_, data) { this.guess(data.playerId, data); }
  onAdminAction(data) {
    if (data.roundId !== this.roundId) return;
    if (this.screen === "intro" && data.action === "start_color") return this.startRound();
    if (this.screen === "results") {
      if (data.action === "next_color") return this.startRound();
      if (data.action === "end_color") {
        this.screen = "end";
        this.send();
      }
      return;
    }
    if (this.participate) this.guess(this.host.id, data);
  }
  guess(id, { action, roundId, color }) {
    if (this.screen !== "guess" || roundId !== this.roundId) return;
    if (Date.now() >= this.deadline) return this.reveal();
    const entry = this.entries.get(id);
    if (!entry || entry.submitted || !validColor(color)) return;
    if (action !== "color_draft" && action !== "submit_color") return;
    entry.color = { h: color.h, s: color.s, l: color.l };
    if (action === "color_draft") return;
    entry.submitted = true;
    this.checkComplete();
    if (this.screen === "guess") this.send();
  }

  reveal() {
    if (this.screen !== "guess") return;
    clearTimeout(this.timer);
    this.screen = "reveal";
    this.results = rankGuesses([...this.entries.values()], this.motif.original);
    this.send();
    this.timer = setTimeout(() => this.showNext(), 2000);
  }
  showNext() {
    if (this.screen !== "reveal") return;
    this.shown = Math.min(this.shown + 1, this.results.length);
    if (this.shown === this.results.length) {
      // Commit together so the scoreboard cannot spoil the unrevealed ranks.
      this.screen = "results";
      const participants = new Map(this.getScorePlayers().map(p => [p.id, p]));
      for (const result of this.results) {
        const player = participants.get(result.id);
        if (player) player.points = (player.points || 0) + result.points;
      }
      this.io.emit("players_update");
    } else {
      this.timer = setTimeout(() => this.showNext(), 1500);
    }
    this.send();
  }

  getState({ role, playerId } = {}) {
    const admin = role === "admin";
    const shared = {
      mode: this.name, screen: this.screen, roundId: this.roundId, round: this.round,
      maxRounds: this.deck.length, participate: this.participate,
    };
    if (this.screen === "end") return shared;
    if (admin) shared.canStart = this.activePlayers().length > 0;
    if (this.screen === "intro") return shared;
    shared.motif = { id: this.motif.id, name: this.motif.name };
    if (this.motif.format === "layers") {
      shared.motif.format = "layers";
      shared.motif.area = this.motif.area;
    }
    if (this.screen === "guess") {
      const me = this.entries.get(admin ? this.host.id : playerId);
      const submitted = [...this.entries.values()].filter(entry => entry.submitted);
      return {
        ...shared, deadline: this.deadline, serverNow: Date.now(),
        total: this.entries.size, submittedCount: submitted.length,
        ...(admin && !this.participate && { submittedNames: submitted.map(entry => entry.name) }),
        mine: me ? { color: me.color, submitted: me.submitted } : null,
      };
    }
    return { ...shared, original: this.motif.original, results: this.results.slice(0, this.shown) };
  }
};
