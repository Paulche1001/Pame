const { randomUUID } = require("node:crypto");
const { shuffle, integer, finiteAnswer } = require("../utils");
const { makeDeck, RuleSchedule, ParticipantPicker } = require("./drinking/schedule");
const DrinkingDrawing = require("./drinking/drawing");
const LiveEstimate = require("./drinking/liveEstimate");
const TwoThoughts = require("./drinking/twoThoughts");
const Distribution = require("./drinking/distribution");

const miniGames = {
  live: (mode, players) => new LiveEstimate(mode.question, mode.picker.select(players), players),
  "2d1g": (mode, players) => new TwoThoughts(mode.question, mode.picker.selectPair(players), () => mode.sendState()),
  drawing: (mode, players) => new DrinkingDrawing({
    emit(event, data) {
      if (event === "drawing_update") mode.io.emit(event, data);
      if (event === "game_state") {
        mode.ensureDistribution();
        mode.sendState();
      }
    },
  }, players, mode.host, mode.picker.select(players).id),
};

function requiredPlayers(question) {
  const task = question.task ?? question.question ?? "";
  const indices = Array.from(task.matchAll(/\[name(\d+)\]/g), match => Number(match[1]));
  return Math.max(miniGames[question.id] ? 2 : 1, question.minPlayers ?? 1, ...indices);
}

module.exports = class DrinkingMode {
  constructor(io, players, options = {}) {
    this.io = io;
    this.players = players;
    this.name = "drinking";
    this.questions = makeDeck();
    this.currentIndex = 0;
    this.completed = 0;
    this.sips = integer(options.schlueckeCount ?? 2, 2, 1, 5);
    this.adminName = String(options.adminName || "").trim().slice(0, 40);
    if (!this.adminName || players.some(p => p.name.toLocaleLowerCase() === this.adminName.toLocaleLowerCase())) {
      throw new Error("Wähle für die Spielleitung einen eigenen Namen.");
    }
    this.host = options.host || { id: "host:local", name: this.adminName };
    this.hostPresent = true;
    this.online = new Set(options.connectedPlayerIds ?? players.map(p => p.id));
    this.online.add(this.host.id);
    this.rules = new RuleSchedule(this.sipText);
    this.picker = new ParticipantPicker();
    this.allPlayer = new Set();
    this.selectedPlayers = new Map();
    this.playerEstimates = new Map();
    this.reveal = false;
    this.renderedTask = null;
  }

  get sipText() { return this.sips + (this.sips === 1 ? " Schluck" : " Schlücke"); }
  get question() { return this.questions[this.currentIndex]; }
  get participants() { return this.hostPresent ? [...this.players, this.host] : this.players; }
  get active() { return this.participants.filter(player => this.online.has(player.id)); }
  start() { this.prepareQuestion(); this.sendState(); }
  sendState() { this.io.emit("game_state"); }
  dispose() { this.mini?.dispose?.(); }
  get voted() { return this.mini ? this.mini.finished : this.reveal; }

  prepareQuestion() {
    this.dispose();
    this.mini = null;
    this.distribution = null;
    this.roundId = randomUUID();
    this.selectedPlayers.clear();
    this.playerEstimates.clear();
    this.reveal = false;
    if (!this.question && this.rules.notice?.type === "start") this.rules.notice = null;
    if (this.rules.notice) return;
    const active = this.active;
    this.allPlayer = new Set(active.map(p => p.name));
    while (this.question && requiredPlayers(this.question) > active.length) this.currentIndex++;
    const q = this.question;
    if (!q) return;
    if (miniGames[q.id]) {
      this.mini = miniGames[q.id](this, active);
      this.mini.start?.();
      return;
    }
    this.reveal = q.id !== "werwuerde" && q.id !== "schaetz";
    const names = shuffle([...this.allPlayer]);
    const text = String(q.task ?? q.question ?? "").replaceAll("[sips]", this.sipText);
    this.taskParts = text.split(/\[name(\d+)\]/g).map((part, index) =>
      index % 2 ? { name: names[Number(part) - 1] } : part
    );
    this.renderedTask = this.taskParts.map(part => part.name ?? part).join("");
  }

  getRanking() {
    return [...this.playerEstimates].map(([name, estimate]) => ({
      name, estimate, diff: Math.abs(estimate - Number(this.question?.answer)),
    })).sort((a, b) => a.diff - b.diff);
  }

  getState({ role, playerId } = {}) {
    if (this.rules.notice) {
      return { mode: "drinking", screen: "rule", roundId: this.roundId, ruleNotice: this.rules.notice };
    }
    const q = this.question;
    const viewer = role === "admin" ? this.host.id : playerId;
    const state = {
      mode: q ? "drinking" : null, screen: q ? "game" : "end", adminName: this.adminName,
      sips: this.sips, questKind: q?.id, roundId: this.roundId, allPlayer: [...this.allPlayer],
      rule: this.rules.active, voted: this.voted,
    };
    if (this.mini) {
      return {
        ...state, mini: this.mini.view(viewer),
        distribution: this.distribution?.view(viewer, this.active) ?? null,
      };
    }
    const name = role === "admin" ? this.adminName : this.players.find(p => p.id === playerId)?.name;
    const votes = this.reveal ? Object.fromEntries(this.selectedPlayers)
      : this.selectedPlayers.has(name) ? { [name]: this.selectedPlayers.get(name) } : {};
    const estimates = this.reveal ? this.playerEstimates : new Map([...this.playerEstimates].map(([n, v]) => [n, n === name ? v : null]));
    return {
      ...state, taskName: this.renderedTask, taskParts: this.taskParts, selectedPlayers: votes,
      voteCount: this.selectedPlayers.size, topPlayers: this.reveal ? this.getTopVotedPlayers() : [],
      playerEstimates: Object.fromEntries(estimates),
      estimateRanking: this.reveal ? this.getRanking() : [],
      correctAnswer: this.reveal ? q?.answer ?? null : null,
    };
  }

  ensureDistribution() {
    if (!this.distribution && this.mini?.winners?.length) {
      this.distribution = new Distribution(this.mini.winners, this.sips, this.question.id === "2d1g");
    }
  }

  updatePlayers(list) {
    this.players = list;
    this.updateParticipants();
  }

  setPresence({ playerIds, hostConnected }) {
    this.online = new Set(playerIds);
    if (hostConnected) {
      this.hostPresent = true;
      this.online.add(this.host.id);
    }
    this.updateParticipants();
    this.sendState();
  }

  expireHost() {
    this.hostPresent = false;
    this.updatePlayers(this.players);
    this.sendState();
  }

  updateParticipants() {
    this.allPlayer = new Set(this.active.map(p => p.name));
    if (this.mini) {
      this.mini.update(new Set(this.participants.map(p => p.id)), this.online);
      this.ensureDistribution();
    } else if (!this.reveal && !this.rules.notice) {
      for (const [name, target] of this.selectedPlayers) {
        if (!this.allPlayer.has(name) || !this.allPlayer.has(target)) this.selectedPlayers.delete(name);
      }
      for (const name of this.playerEstimates.keys()) {
        if (!this.allPlayer.has(name)) this.playerEstimates.delete(name);
      }
      this.checkComplete();
    }
  }

  checkComplete() {
    const answers = this.question?.id === "werwuerde" ? this.selectedPlayers : this.playerEstimates;
    if (this.allPlayer.size && answers.size === this.allPlayer.size) this.reveal = true;
  }

  getTopVotedPlayers() {
    const counts = new Map();
    for (const name of this.selectedPlayers.values()) counts.set(name, (counts.get(name) || 0) + 1);
    const max = Math.max(0, ...counts.values());
    return [...counts].filter(([, count]) => count === max).map(([name]) => name);
  }

  onAdminAction(payload) {
    if (payload.roundId !== this.roundId || !this.online.has(this.host.id)) return;
    if (this.rules.notice) {
      if (payload.action !== "continue_rule") return;
      this.rules.notice = null;
      this.prepareQuestion();
      this.sendState();
      return;
    }
    if (!this.question) return;
    if (payload.action === "next_question") {
      if (!this.voted || this.distribution?.remaining > 0) return;
      this.currentIndex++;
      this.rules.advance(++this.completed);
      this.prepareQuestion();
      this.sendState();
    } else if (payload.action === "reveal_question" && !this.mini && !this.reveal) {
      this.reveal = true;
      this.sendState();
    } else this.act(this.host, payload);
  }

  onPlayerAction(_, payload) {
    const player = this.players.find(p => p.id === payload.playerId);
    if (player) this.act(player, payload);
  }

  act(player, payload) {
    const { action, value, roundId } = payload;
    if (!this.question || this.rules.notice || roundId !== this.roundId || !this.online.has(player.id)) return;
    if (this.mini) {
      if (this.distribution) {
        this.distribution.act(player.id, payload, this.active, this.host.id);
        this.sendState();
        return;
      }
      if (this.question.id === "2d1g") {
        if (player.id !== this.host.id || action !== "evaluate_pair") return;
        this.mini.evaluate(payload.same);
      } else {
        this.mini.act(player.id, payload);
      }
      this.ensureDistribution();
      if (this.question.id !== "drawing") this.sendState();
      return;
    }
    if (this.reveal || !this.allPlayer.has(player.name)) return;
    if (action === "select_player" && this.question.id === "werwuerde" && this.allPlayer.has(value) && !this.selectedPlayers.has(player.name)) {
      this.selectedPlayers.set(player.name, value);
    } else if (action === "schaetz_wert" && this.question.id === "schaetz" && finiteAnswer(value) && !this.playerEstimates.has(player.name)) {
      this.playerEstimates.set(player.name, Number(value));
    } else return;
    this.checkComplete();
    this.sendState();
  }
};
