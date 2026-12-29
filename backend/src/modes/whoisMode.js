const BuzzerMode = require("./buzzerMode");
module.exports = class WhoIsMode extends BuzzerMode {
  constructor(io, players, questions, variant = "whois_emojis", options = {}) {
    super(io, players, questions, "whois", options);
    this.variant = variant;
    this.hasStarted = false;
  }

  getState(viewer) {
    if (!this.hasStarted) {
      return {
        mode: this.name, screen: "intro", variant: this.variant,
        round: 0, maxRounds: this.questions.length,
        hintStep: 0, hint: null, hints: [], title: null,
        buzzedPlayer: null, blockedPlayers: [],
      };
    }
    const state = super.getState(viewer);
    if (this.variant !== "guesstheyear" || state.screen === "end") return state;
    return { ...state, round: this.currentIndex + 1, maxRounds: this.questions.length };
  }

  onPlayerAction(socket, payload) {
    if (this.hasStarted) super.onPlayerAction(socket, payload);
  }

  onAdminAction(payload) {
    if (!this.hasStarted) {
      if (payload.action !== "start_whois") return;
      this.hasStarted = true;
      this.sendState();
      return;
    }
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
