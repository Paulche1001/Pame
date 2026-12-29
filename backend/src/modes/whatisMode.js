const { randomUUID } = require("node:crypto");
const { shuffle } = require("../utils");
const questions = require("../questions/whatIsQuestions.json");

module.exports = class WhatIsMode {
  constructor(io, players, options = {}) {
    this.io = io;
    this.players = players;
    this.host = options.host || { id: "host:local", name: options.adminName || "Spielleitung", points: 0 };
    this.questions = shuffle(questions).slice(0, 5);
    this.currentIndex = 0;
    this.name = "whatis";
    this.online = new Set(options.connectedPlayerIds ?? players.map(p => p.id));
    this.hostActive = true;
    this.loadQuestion("intro");
  }

  start() { this.sendState(); }
  sendState() { this.io.emit("game_state"); }
  getScorePlayers() { return [...this.players, this.host]; }
  get activePlayers() {
    return this.getScorePlayers().filter(p => p === this.host ? this.hostActive : this.online.has(p.id));
  }

  canCloseVoting(active) {
    return this.screen === "select" && active.length > 0 && active.every(p => Object.hasOwn(this.votes, p.id));
  }

  loadQuestion(screen) {
    this.screen = screen;
    this.roundId = randomUUID();
    this.answers = {};
    this.votes = {};
    this.revealedAnswers = {};
    this.correctId = null;
    this.nextRevealId = null;
    this.voterNames = new Map();
    this.scores = new Map();
  }

  getState({ role, playerId } = {}) {
    const admin = role === "admin";
    const viewerId = admin ? this.host.id : playerId;
    const writing = this.screen === "fake";
    const answers = {};
    let ownBluffId = null;
    for (const [id, entry] of Object.entries(this.answers)) {
      if (entry.author === viewerId) ownBluffId = id;
      if (writing && entry.author !== viewerId) continue;
      if (this.revealedAnswers[id]) {
        const voters = Object.keys(this.votes).filter(voter => this.votes[voter] === id);
        answers[id] = { ...entry, voters: voters.map(voter => this.voterNames.get(voter)) };
      } else {
        answers[id] = { answer: entry.answer };
      }
    }
    const votes = Object.fromEntries(Object.entries(this.votes)
      .filter(([id, choice]) => id === viewerId || this.revealedAnswers[choice]));
    const active = this.activePlayers;
    const submitted = writing ? active.filter(p => Object.hasOwn(this.answers, p.id)).length : 0;
    const voted = active.filter(p => Object.hasOwn(this.votes, p.id)).length;
    const score = this.scores.get(viewerId);
    return {
      mode: this.screen === "end" ? null : this.name,
      screen: this.screen, roundId: this.roundId, questionNumber: this.currentIndex + 1,
      totalQuestions: this.questions.length,
      question: this.screen === "intro" ? null : this.questions[this.currentIndex]?.quest ?? null,
      answers, votes, ownBluffId,
      ...(admin && {
        hostId: this.host.id, nextRevealId: this.nextRevealId,
        canCloseVoting: this.canCloseVoting(active),
      }),
      participantCount: active.length, submittedCount: submitted, voteCount: voted,
      revealedAnswers: this.revealedAnswers,
      correctAnswerId: this.revealedAnswers[this.correctId] ? this.correctId : null,
      ...(this.revealedAnswers[ownBluffId] && { bluffPoints: score?.bluff ?? 0 }),
      ...(this.screen === "results" && { score: score ?? { correct: 0, bluff: 0 } }),
      players: this.getScorePlayers(),
    };
  }

  onPlayerAction(_, payload) {
    const player = this.players.find(p => p.id === payload.playerId);
    if (player) this.participate(player, payload);
  }

  participate(player, { action, value, roundId }) {
    if (roundId !== undefined && roundId !== this.roundId) return;
    if (this.screen === "fake" && action === "submit_fake" && typeof value === "string" && value.trim()) {
      this.answers[player.id] = { answer: value.trim().slice(0, 1000), author: player.id, name: player.name };
      this.sendState();
    }
    if (this.screen === "select" && action === "select_answer" && typeof value === "string" && Object.hasOwn(this.answers, value)) {
      this.votes[player.id] = value;
      this.sendState();
    }
  }

  onAdminAction(payload) {
    const { action, answerId, roundId } = payload;
    if (roundId !== undefined && roundId !== this.roundId) return;
    if (action === "submit_fake" || action === "select_answer") return this.participate(this.host, payload);
    if (this.screen === "intro" && action === "start_whatis") {
      this.screen = "fake";
    } else if (this.screen === "fake" && action === "reveal") {
      this.startVoting();
    } else if (action === "close_voting" && this.canCloseVoting(this.activePlayers)) {
      this.closeVoting();
    } else if (this.screen === "reveal" && action === "reveal_answer" && answerId === this.nextRevealId) {
      this.revealedAnswers[answerId] = true;
      if (answerId === this.correctId) this.finishRound();
      else this.nextRevealId = this.nextAnswer();
    } else if (this.screen === "results" && action === "next") {
      this.currentIndex++;
      this.loadQuestion(this.questions[this.currentIndex] ? "fake" : "end");
    } else return;
    this.sendState();
  }

  startVoting() {
    const correct = { answer: this.questions[this.currentIndex].answer, author: null, name: "Richtige Antwort" };
    this.answers = Object.fromEntries(shuffle([...Object.values(this.answers), correct]).map(answer => {
      const id = randomUUID();
      if (answer === correct) this.correctId = id;
      return [id, answer];
    }));
    this.screen = "select";
  }

  closeVoting() {
    this.screen = "reveal";
    this.nextRevealId = this.nextAnswer();
    for (const player of this.getScorePlayers()) {
      this.voterNames.set(player.id, player.name);
      this.scores.set(player.id, { correct: this.votes[player.id] === this.correctId ? 2 : 0, bluff: 0 });
    }
    for (const [voter, choice] of Object.entries(this.votes)) {
      const author = this.answers[choice].author;
      if (author !== voter && this.scores.has(author)) this.scores.get(author).bluff++;
    }
  }

  nextAnswer() {
    return Object.keys(this.answers).find(id => id !== this.correctId && !this.revealedAnswers[id]) ?? this.correctId;
  }

  finishRound() {
    this.screen = "results";
    this.nextRevealId = null;
    for (const player of this.getScorePlayers()) {
      const score = this.scores.get(player.id);
      if (score) player.points = (player.points || 0) + score.correct + score.bluff;
    }
    this.io.emit("players_update");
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

  updatePlayers(list) {
    this.players = list;
    this.online = new Set(list.map(p => p.id));
    if (this.screen !== "fake" && this.screen !== "select") return;
    const ids = new Set(this.getScorePlayers().map(p => p.id));
    this.votes = Object.fromEntries(Object.entries(this.votes).filter(([id]) => ids.has(id)));
    if (this.screen === "fake") this.answers = Object.fromEntries(Object.entries(this.answers).filter(([id]) => ids.has(id)));
  }
};
