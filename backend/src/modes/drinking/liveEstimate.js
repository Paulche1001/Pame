const { finiteAnswer } = require("../../utils");

class LiveEstimate {
  constructor(question, actor, players) {
    this.question = question;
    this.actor = actor;
    this.estimators = new Map(players.filter(p => p.id !== actor.id).map(p => [p.id, p.name]));
    this.estimates = new Map();
    this.phase = "estimate";
    this.online = new Set(players.map(p => p.id));
    this.actual = null;
    this.ranking = [];
  }

  update(present, online) {
    if (this.finished) return;
    this.online = online;
    if (!present.has(this.actor.id)) {
      this.phase = "aborted";
      return;
    }
    for (const id of this.estimators.keys()) {
      if (!present.has(id)) {
        this.estimators.delete(id);
        this.estimates.delete(id);
      }
    }
    if (!this.estimators.size) {
      this.phase = "aborted";
      return;
    }
    this.checkReady();
  }

  get finished() { return this.phase === "results" || this.phase === "aborted"; }
  get activeEstimators() {
    return [...this.estimators.keys()].filter(id => this.online.has(id) || this.estimates.has(id));
  }

  checkReady() {
    if (this.phase !== "estimate") return;
    const active = this.activeEstimators;
    if (active.length && active.every(id => this.estimates.has(id))) {
      this.phase = "perform";
      this.startedAt = Date.now();
    }
  }

  act(id, { action, value }) {
    if (this.finished || !this.online.has(id)) return;
    if (id === this.actor.id && action === "abort_live") {
      this.phase = "aborted";
      return;
    }
    if (this.phase === "estimate" && action === "live_estimate" && this.estimators.has(id)) {
      if (!finiteAnswer(value) || Number(value) < 0 || this.estimates.has(id)) return;
      if (this.question.unit === "%" && Number(value) > 100) return;
      this.estimates.set(id, Number(value));
      this.checkReady();
    }
    if (this.phase !== "perform" || id !== this.actor.id) return;
    if (action === "finish_live" && this.question.type === "timer") {
      this.finish(Math.max(0, Date.now() - this.startedAt) / 1000);
    }
    if (action === "submit_live" && this.question.type === "number" && finiteAnswer(value)) {
      const actual = Number(value);
      if (actual < 0 || (this.question.unit === "%" && actual > 100)) return;
      this.finish(actual);
    }
  }

  finish(actual) {
    this.actual = actual;
    this.phase = "results";
    this.ranking = [...this.estimates].map(([id, estimate]) => ({
      id, name: this.estimators.get(id), estimate,
      // Decimal input such as 0.1 and 0.3 around 0.2 must tie.
      diff: Number(Math.abs(actual - estimate).toPrecision(15)),
    })).sort((a, b) => a.diff - b.diff);
  }

  view(id) {
    const actor = id === this.actor.id;
    const state = {
      phase: this.phase, actor: this.actor.name, isActor: actor,
      spectator: !actor && !this.estimators.has(id),
    };
    if (this.phase === "aborted") return state;
    if (this.phase === "estimate" && actor) return state;
    if (this.phase === "perform") {
      if (!actor) return state;
      return {
        ...state, type: this.question.type, task: this.question.task, unit: this.question.unit,
        ...(this.question.type === "timer" && { elapsedMs: Math.max(0, Date.now() - this.startedAt) }),
      };
    }
    const questionParts = this.question.question.split("[player]");
    const question = questionParts.join(this.actor.name);
    if (this.phase === "results") {
      const winners = this.ranking.filter(row => row.diff === this.ranking[0].diff).map(row => row.name);
      return { ...state, question, questionParts, unit: this.question.unit, actual: this.actual, ranking: this.ranking, winners };
    }
    return {
      ...state, question, questionParts, unit: this.question.unit, submitted: this.estimates.size,
      total: this.activeEstimators.length, ownEstimate: this.estimates.get(id) ?? null,
    };
  }
}

module.exports = LiveEstimate;
