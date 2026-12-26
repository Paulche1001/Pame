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
    this.hasStarted = false;
    this.name = "whatis";
    this.loadQuestion(false);
  }
  start() { this.sendState(); }
  getScorePlayers() { return [...this.players, this.host]; }
  loadQuestion(send = true) {
    this.answers = {};
    this.votes = {};
    this.revealedAnswers = {};
    this.revealed = false;
    this.scored = false;
    this.correctId = null;
    if (send) this.sendState();
  }
  getState({ role, playerId } = {}) {
    const q = this.questions[this.currentIndex];
    const viewerId = role === "admin" ? this.host.id : playerId;
    const answers = Object.fromEntries(Object.entries(this.answers)
      .filter(([, a]) => this.revealed || a.author === viewerId)
      .map(([id, a]) => [id, this.revealedAnswers[id] || !this.revealed ? a : { answer: a.answer }]));
    const votes = Object.fromEntries(Object.entries(this.votes)
      .filter(([id, choice]) => id === viewerId || this.revealedAnswers[choice]));
    return {
      mode: q ? "whatis" : null, screen: !this.hasStarted ? "intro" : !q ? "end" : this.revealed ? "select" : "fake",
      totalQuestions: this.questions.length,
      question: this.hasStarted ? q?.quest ?? null : null,
      answers,
      votes,
      ...(role === "admin" && {
        hostId: this.host.id,
        submittedCount: Object.keys(this.answers).length,
        voteCount: Object.keys(this.votes).length,
      }),
      revealedAnswers: this.revealedAnswers,
      correctAnswerId: this.revealedAnswers[this.correctId] ? this.correctId : null,
      players: this.getScorePlayers(),
    };
  }
  sendState() { this.io.emit("game_state"); }
  onPlayerAction(_, { action, playerId, value }) {
    const player = this.players.find(p => p.id === playerId);
    if (!player) return;
    this.participate(player, action, value);
  }
  participate(player, action, value) {
    if (!this.hasStarted || !this.questions[this.currentIndex]) return;
    const playerId = player.id;
    if (action === "submit_fake" && !this.revealed && typeof value === "string" && value.trim()) {
      this.answers[playerId] = { answer: value.trim().slice(0, 1000), author: playerId, name: player.name };
      this.sendState();
    }
    if (action === "select_answer" && this.revealed && Object.keys(this.revealedAnswers).length === 0 && Object.hasOwn(this.answers, value)) {
      this.votes[playerId] = value;
      this.sendState();
    }
  }
  onAdminAction({ action, answerId, value }) {
    if (action === "submit_fake" || action === "select_answer") {
      return this.participate(this.host, action, value);
    }
    if (action === "start_whatis") {
      if (!this.hasStarted) {
        this.hasStarted = true;
        this.sendState();
      }
      return;
    }
    if (!this.hasStarted) return;
    const q = this.questions[this.currentIndex];
    if (!q) return;
    if (action === "reveal" && !this.revealed) {
      this.revealed = true;
      // Opaque option IDs keep the correct answer and authors hidden during voting.
      const entries = Object.values(this.answers);
      const correct = { answer: q.answer, author: null, name: "Richtige Antwort" };
      entries.push(correct);
      this.answers = Object.fromEntries(shuffle(entries).map(answer => {
        const id = randomUUID();
        if (answer === correct) this.correctId = id;
        return [id, answer];
      }));
      this.sendState();
    }
    if (action === "reveal_answer" && this.revealed && Object.hasOwn(this.answers, answerId)) {
      this.revealedAnswers[answerId] = true;
      this.sendState();
    }
    if (action === "next") {
      this.calculatePoints();
      this.currentIndex++;
      this.loadQuestion();
    }
  }
  calculatePoints() {
    if (this.scored) return;
    this.scored = true;
    const participants = this.getScorePlayers();
    for (const p of participants) {
      const vote = this.votes[p.id];
      if (vote === this.correctId && vote) p.points = (p.points || 0) + 2;
      else {
        const authorId = this.answers[vote]?.author;
        const author = participants.find(p => p.id === authorId);
        if (author && authorId !== p.id) author.points = (author.points || 0) + 1;
      }
    }
    this.io.emit("players_update");
  }
  updatePlayers(list) {
    this.players = list;
    const ids = new Set(this.getScorePlayers().map(p => p.id));
    this.votes = Object.fromEntries(Object.entries(this.votes).filter(([id]) => ids.has(id)));
    if (!this.revealed) this.answers = Object.fromEntries(Object.entries(this.answers).filter(([id]) => ids.has(id)));
  }
};
