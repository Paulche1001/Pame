const DURATION_MS = 60_000;

class Pantomime {
  constructor(question, actor, players, hostId, onChange) {
    this.word = question.was;
    this.actor = actor;
    this.hostId = hostId;
    this.onChange = onChange;
    this.phase = "ready";
    this.guessers = players.filter(player => player.id !== actor.id).map(player => player.id);
    this.online = new Set(players.map(player => player.id));
  }

  get finished() {
    return this.phase === "result" || this.phase === "skipped";
  }

  get hasGuesser() {
    return this.guessers.some(id => this.online.has(id));
  }

  update(present, online) {
    if (this.finished) return;
    this.online = online;
    this.guessers = this.guessers.filter(id => present.has(id));
    if (!present.has(this.actor.id) || !this.guessers.length) this.skip();
  }

  canSkip(id) {
    if (this.finished) return false;
    if (id === this.hostId && !this.online.has(this.actor.id)) return true;
    return id === this.actor.id && (this.phase === "ready" || !this.hasGuesser);
  }

  act(id, { action }) {
    if (this.finished || !this.online.has(id)) return;
    if (action === "pantomime_skip" && this.canSkip(id)) return this.skip();
    if (id !== this.actor.id) return;

    if (this.phase === "ready" && action === "pantomime_start" && this.hasGuesser) {
      this.phase = "playing";
      this.deadline = Date.now() + DURATION_MS;
      this.timer = setTimeout(() => {
        this.finish();
        this.onChange();
      }, DURATION_MS);
      this.timer.unref?.();
    } else if (this.phase === "playing" && action === "pantomime_guessed") {
      this.finish(Date.now() < this.deadline);
    }
  }

  finish(guessed = false) {
    this.dispose();
    this.guessed = guessed;
    this.phase = "result";
  }

  skip() {
    this.dispose();
    this.phase = "skipped";
  }

  dispose() {
    clearTimeout(this.timer);
    this.timer = null;
  }

  view(id) {
    const selected = id === this.actor.id;
    const state = { phase: this.phase, actor: this.actor.name, selected, canSkip: this.canSkip(id) };
    if (this.phase === "skipped") return state;
    if (this.phase === "result") return { ...state, word: this.word, guessed: this.guessed };
    if (selected) state.word = this.word;
    if (this.phase === "ready") state.canStart = selected && this.hasGuesser;
    if (this.phase === "playing") {
      state.deadline = this.deadline;
      state.serverNow = Date.now();
    }
    return state;
  }
}

module.exports = Pantomime;
