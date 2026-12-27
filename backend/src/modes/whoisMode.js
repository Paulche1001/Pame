const BuzzerMode = require("./buzzerMode");
module.exports = class WhoIsMode extends BuzzerMode {
  constructor(io, players, questions, variant = "whois_emojis", options = {}) {
    super(io, players, questions, "whois", options);
    this.variant = variant;
  }

  getState(viewer) {
    const state = super.getState(viewer);
    if (this.variant !== "guesstheyear" || state.screen === "end") return state;
    return { ...state, round: this.currentIndex + 1, maxRounds: this.questions.length };
  }

  onAdminAction(payload) {
    if (this.variant === "guesstheyear") {
      if (this.buzzedPlayer && payload.action === "next_hint") return;
      if (payload.action === "reveal_year") {
        if (this.buzzedPlayer || this.step >= this.finalStep) return;
        this.step = this.finalStep;
        this.sendState();
        return;
      }
    }
    super.onAdminAction(payload);
  }
};
