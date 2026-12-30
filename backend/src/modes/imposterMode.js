const { shuffle, integer } = require("../utils");

module.exports = class ImposterMode {
  constructor(io, players, questions, options = {}) {
    this.io = io;
    this.players = players;
    this.adminName = String(options.adminName || "").trim().slice(0, 40);
    if (!this.adminName || players.some(p => p.name.toLocaleLowerCase() === this.adminName.toLocaleLowerCase())) throw new Error("Wähle für die Spielleitung einen eigenen Namen.");
    if (players.length < 2) throw new Error("Imposter benötigt mindestens zwei Spieler und die Spielleitung.");
    this.questions = shuffle(questions).slice(0, 100);
    this.currentIndex = 0;
    this.requestedImposters = integer(options.imposterCount ?? 1, 1, 1, 100);
    this.helpWords = options.helpWords !== false;
    this.participants = new Map();
    this.allPlayer = new Set();
    this.imposters = new Set();
    this.kicked = new Set();
    this.selectedPlayers = new Map();
    this.screen = "intro";
    this.result = null;
    this.problemMessage = "";
    this.imposterWin = false;
    this.crewmatesWin = false;
  }
  start() {
    this.updatePlayers(this.players);
    this.sendState();
  }
  get winner() {
    return this.imposterWin || this.crewmatesWin;
  }
  get activePlayers() {
    return [...this.allPlayer].filter(name => !this.kicked.has(name));
  }
  acceptsIdentity(id, token) {
    const participant = this.participants.get(id);
    return !participant || participant.token === token;
  }
  participantName(player) {
    const participant = this.participants.get(player?.id);
    if (participant && participant.name === player.name && participant.token === player.playerToken) return player.name;
  }
  prepareRound() {
    this.participants = new Map(this.players.map(p => [p.id, { name: p.name, token: p.playerToken }]));
    this.allPlayer = new Set([...this.players.map(p => p.name), this.adminName]);
    const pool = shuffle([...this.allPlayer]);
    this.imposterCount = Math.min(this.requestedImposters, Math.max(1, Math.floor((pool.length - 1) / 2)));
    this.imposters = new Set(pool.slice(0, this.imposterCount));
    this.firstPlayer = pool[Math.floor(Math.random() * pool.length)] || "";
    this.kicked.clear();
    this.selectedPlayers.clear();
    this.screen = "imposter_screen";
    this.imposterWin = false;
    this.crewmatesWin = false;
    this.result = null;
    this.problemMessage = "";
  }
  getState({ role, playerId } = {}) {
    const q = this.questions[this.currentIndex];
    if (!q) return { mode: null, screen: "end" };
    const state = {
      mode: "imposter", screen: this.screen, adminName: this.adminName, imposterCount: this.imposterCount,
      allPlayer: [...this.allPlayer], helpWords: this.helpWords,
    };
    if (this.screen === "intro") return state;
    const name = role === "admin" ? this.adminName : this.participantName(this.players.find(p => p.id === playerId));
    if (!name) return { ...state, screen: "waiting" };
    const common = { ...state, kicked: [...this.kicked], imposterWin: this.imposterWin, crewmatesWin: this.crewmatesWin };
    if (this.screen === "imposter_screen") {
      const isImposter = this.imposters.has(name);
      return {
        ...common, firstPlayer: this.firstPlayer, isImposter,
        word: isImposter ? null : q.word,
        helpWord: isImposter && this.helpWords ? q.help : null,
      };
    }
    if (this.screen === "selection_screen") {
      return {
        ...common, voteCount: this.selectedPlayers.size, activeCount: this.activePlayers.length,
        selectedPlayers: this.selectedPlayers.has(name) ? { [name]: this.selectedPlayers.get(name) } : {},
        problemMessage: this.problemMessage, result: this.result,
      };
    }
    return {
      ...common, result: this.result,
      ...(this.winner && { imposters: [...this.imposters], word: q.word }),
    };
  }
  sendState() { this.io.emit("game_state"); }
  updatePlayers(list) {
    this.players = list;
    if (this.screen === "intro") {
      this.allPlayer = new Set([...list.map(p => p.name), this.adminName]);
      this.imposterCount = Math.min(this.requestedImposters, Math.floor(list.length / 2));
      return;
    }
    this.allPlayer = new Set([this.adminName]);
    for (const player of list) {
      if (this.participantName(player)) this.allPlayer.add(player.name);
    }
    for (const [name, target] of this.selectedPlayers) {
      if (!this.allPlayer.has(name) || !this.allPlayer.has(target)) {
        this.selectedPlayers.delete(name);
        this.result = null;
        this.problemMessage = "";
      }
    }
    if (!this.allPlayer.has(this.firstPlayer)) this.firstPlayer = this.activePlayers[0] || "";
  }
  handlePlayerSelection(name, target) {
    if (this.screen !== "selection_screen" || !this.allPlayer.has(name) || !this.allPlayer.has(target) || this.kicked.has(name) || this.kicked.has(target)) return;
    this.selectedPlayers.set(name, target);
    this.result = null;
    this.problemMessage = "";
    this.sendState();
  }
  handleVoting() {
    if (this.screen !== "selection_screen") return;
    const counts = new Map();
    for (const target of this.selectedPlayers.values()) counts.set(target, (counts.get(target) || 0) + 1);
    const maxVotes = Math.max(0, ...counts.values());
    const winners = [...counts].filter(([, count]) => count === maxVotes).map(([name]) => name);
    this.result = { counts: Object.fromEntries(counts), maxVotes, winners, candidates: this.activePlayers };
    if (winners.length !== 1) {
      this.problemMessage = winners.length ? "Einigt euch auf eine Person" : "Wählt eine Person";
      this.sendState();
      return;
    }
    this.kicked.add(winners[0]);
    this.screen = "results";
    this.selectedPlayers.clear();
    this.problemMessage = "";
    const alive = this.activePlayers;
    const aliveImposters = alive.filter(name => this.imposters.has(name)).length;
    this.crewmatesWin = aliveImposters === 0;
    this.imposterWin = !this.crewmatesWin && alive.length - aliveImposters <= aliveImposters;
    this.sendState();
  }
  onAdminAction({ action, value }) {
    if (!this.questions[this.currentIndex]) return;
    if (this.screen === "intro") {
      if (action !== "start_imposter" || this.players.length < 2) return;
      this.prepareRound();
      return this.sendState();
    }
    if (action === "select_player") { this.handlePlayerSelection(this.adminName, value); return; }
    if (action === "vote_imposter") { this.handleVoting(); return; }
    const votingOrResults = this.screen === "selection_screen" || this.screen === "results";
    if (action === "next_round" && votingOrResults) {
      if (this.players.length < 2) return;
      this.currentIndex++;
      this.prepareRound();
    } else if (action === "start_selection" && this.screen === "imposter_screen") {
      this.screen = "selection_screen";
    } else if (action === "keep_playing" && votingOrResults && !this.winner) {
      this.screen = "imposter_screen";
      if (this.kicked.has(this.firstPlayer)) this.firstPlayer = this.activePlayers[0] || "";
      this.selectedPlayers.clear();
      this.result = null;
      this.problemMessage = "";
    } else return;
    this.sendState();
  }
  onPlayerAction(_, { action, playerId, value }) {
    if (action !== "select_player") return;
    const player = this.players.find(p => p.id === playerId);
    this.handlePlayerSelection(this.participantName(player), value);
  }
};
