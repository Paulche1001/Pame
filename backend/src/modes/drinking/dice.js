const crypto = require("node:crypto");

const ROLL_MS = 1500;

class Dice {
  constructor(actor, hostId, onChange) {
    this.actor = actor;
    this.hostId = hostId;
    this.onChange = onChange;
    this.phase = "ready";
  }

  get finished() { return this.phase === "result" || this.phase === "skipped"; }

  update(present) {
    if (this.phase === "ready" && !present.has(this.actor.id)) this.phase = "skipped";
  }

  act(id, { action }) {
    if (this.phase !== "ready") return;
    if (action === "skip_roll" && (id === this.actor.id || id === this.hostId)) {
      this.phase = "skipped";
      return;
    }
    if (action !== "roll_dice" || id !== this.actor.id) return;
    this.value = crypto.randomInt(1, 7);
    this.phase = "rolling";
    this.startedAt = Date.now();
    this.timer = setTimeout(() => {
      this.timer = null;
      this.phase = "result";
      this.onChange();
    }, ROLL_MS);
    this.timer.unref?.();
  }

  dispose() {
    clearTimeout(this.timer);
    this.timer = null;
  }

  view(id) {
    return {
      actor: this.actor.name,
      selected: id === this.actor.id,
      phase: this.phase,
      ...(this.phase === "rolling" && { landing: this.value, durationMs: ROLL_MS, elapsedMs: Date.now() - this.startedAt }),
      ...(this.phase === "result" && { value: this.value }),
    };
  }
}

module.exports = Dice;
