const COUNTDOWN_MS = 10000;

class TwoThoughts {
  constructor(question, pair, onChange) {
    this.category = question.was;
    this.pair = pair.map(({ id, name }) => ({ id, name }));
    this.phase = "countdown";
    this.onChange = onChange;
  }

  start() {
    this.deadline = Date.now() + COUNTDOWN_MS;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.phase = "answer";
      this.onChange();
    }, COUNTDOWN_MS);
    this.timer.unref?.();
  }

  dispose() {
    clearTimeout(this.timer);
    this.timer = null;
  }

  get finished() {
    return this.phase === "same" || this.phase === "different" || this.phase === "cancelled";
  }

  update(present) {
    if (!this.finished && this.pair.some(player => !present.has(player.id))) {
      this.dispose();
      this.phase = "cancelled";
    }
  }

  evaluate(same) {
    if (this.phase !== "answer" || typeof same !== "boolean") return;
    this.phase = same ? "same" : "different";
    if (same) this.winners = this.pair;
  }

  view(id) {
    return {
      category: this.category,
      names: this.pair.map(player => player.name),
      selected: this.pair.some(player => player.id === id),
      phase: this.phase,
      ...(this.phase === "countdown" && { deadline: this.deadline, serverNow: Date.now() }),
    };
  }
}

module.exports = TwoThoughts;
