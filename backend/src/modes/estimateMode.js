const { shuffle, integer, finiteAnswer } = require("../utils");
const questions = require("../questions/estimateQuestions.json");

const solutionDelay = 1800;
const rankingDelay = 4000;
const pointsByRank = [0, 3, 2, 1];

function rankAnswers(answers, correct) {
  const results = Object.entries(answers).map(([id, entry]) => ({
    id, ...entry, deviation: Math.abs(entry.answer - correct),
  })).sort((a, b) => a.deviation - b.deviation);
  let rank = 0;
  return results.map((entry, index) => {
    if (index === 0 || entry.deviation !== results[index - 1].deviation) rank = index + 1;
    return { ...entry, rank, points: pointsByRank[rank] ?? 0 };
  });
}

function numberRange(guesses, correct) {
  const min = Math.min(correct, guesses[0] ?? correct);
  const max = Math.max(correct, guesses.at(-1) ?? correct);
  // Keep the solution within the scale without using it as an exact endpoint.
  const span = max - min || Math.abs(correct) || 1;
  const step = 10 ** Math.floor(Math.log10(span / 4));
  if (!step || !Number.isFinite(step)) return { min, max };
  const lower = (Math.floor(min / step) - 1) * step;
  const upper = (Math.ceil(max / step) + 1) * step;
  return {
    min: Number.isFinite(lower) ? lower : min,
    max: Number.isFinite(upper) ? upper : max,
  };
}

module.exports = class EstimateMode {
  constructor(io, players, options = {}) {
    this.io = io;
    this.players = players;
    const sets = options.sets || { classic: questions };
    const selected = Object.hasOwn(sets, options.setKey) ? sets[options.setKey] : Object.values(sets)[0];
    this.questions = shuffle(selected || questions).slice(0, integer(options.questionCount ?? 10, 10, 1, (selected || questions).length));
    this.currentIndex = 0;
    this.hasStarted = false;
    this.answers = {};
    this.revealed = false;
    this.revealPhase = null;
    this.revealTimer = null;
    this.results = [];
  }
  start() { this.sendState(); }
  dispose() {
    clearTimeout(this.revealTimer);
    this.revealTimer = null;
  }
  updatePlayers(list) {
    this.players = list;
    if (this.revealed) return;
    const ids = new Set(list.map(p => p.id));
    this.answers = Object.fromEntries(Object.entries(this.answers).filter(([id]) => ids.has(id)));
  }
  getState({ role, playerId } = {}) {
    const q = this.questions[this.currentIndex];
    const showRanking = this.revealPhase === "ranking";
    const showSolution = showRanking || this.revealPhase === "solution";
    const adminQuestion = role === "admin" && !this.revealed;
    const answers = adminQuestion || showRanking ? this.answers :
      Object.fromEntries(Object.entries(this.answers).filter(([id]) => !this.revealed && id === playerId));
    return {
      screen: !this.hasStarted ? "intro" : !q ? "end" : this.revealed ? "results" : "question",
      mode: q ? "estimate" : null,
      totalQuestions: this.questions.length,
      questionNumber: this.hasStarted && q ? this.currentIndex + 1 : 0,
      question: this.hasStarted ? q?.question ?? null : null,
      unit: this.hasStarted ? q?.unit ?? null : null,
      correctAnswer: this.hasStarted && (adminQuestion || showSolution) ? q?.answer ?? null : null,
      submittedCount: Object.keys(this.answers).length,
      answers,
      revealPhase: this.revealPhase,
      ...(this.revealed && {
        guesses: this.guesses,
        range: this.range,
        ...(showRanking && { results: this.results }),
      }),
      revealed: this.revealed,
      players: this.players,
    };
  }
  sendState() { this.io.emit("game_state"); }
  reveal(correct) {
    this.revealed = true;
    this.results = rankAnswers(this.answers, correct);
    this.guesses = this.results.map(entry => entry.answer).sort((a, b) => a - b);
    this.range = numberRange(this.guesses, correct);
    for (const result of this.results) {
      const player = this.players.find(p => p.id === result.id);
      if (player) player.points = (player.points || 0) + result.points;
    }
    this.revealPhase = "guesses";
    const deadline = Date.now() + rankingDelay;
    this.revealTimer = setTimeout(() => {
      this.revealPhase = "solution";
      this.sendState();
      this.revealTimer = setTimeout(() => {
        this.revealTimer = null;
        this.revealPhase = "ranking";
        this.io.emit("players_update");
        this.sendState();
      }, Math.max(0, deadline - Date.now()));
    }, solutionDelay);
    this.sendState();
  }
  onPlayerAction(_, { action, playerId, value }) {
    if (!this.hasStarted || action !== "answer" || this.revealed || !this.questions[this.currentIndex] || !finiteAnswer(value)) return;
    const player = this.players.find(p => p.id === playerId);
    if (!player) return;
    this.answers[playerId] = { name: player.name, answer: Number(value) };
    this.sendState();
  }
  onAdminAction({ action }) {
    if (action === "start_estimate") {
      if (!this.hasStarted) {
        this.hasStarted = true;
        this.sendState();
      }
      return;
    }
    if (!this.hasStarted) return;
    const q = this.questions[this.currentIndex];
    if (!q) return;
    if (action === "reveal" && !this.revealed) this.reveal(q.answer);
    if (action === "next" && this.revealPhase === "ranking") {
      this.currentIndex++;
      this.answers = {};
      this.revealed = false;
      this.revealPhase = null;
      this.results = [];
      this.sendState();
    }
  }
};
