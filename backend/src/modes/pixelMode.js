const BuzzerMode = require("./buzzerMode");
module.exports = class PixelMode extends BuzzerMode {
  constructor(io, players, options = {}) {
    super(io, players, require("../questions/pixelPictures.json"), "pixel", options);
    this.hasStarted = false;
    this.durationMs = 30000;
    this.elapsedMs = 0;
    this.startedAt = null;
    this.revealTimeout = null;
    this.disposed = false;
  }
  elapsed() {
    return Math.min(this.durationMs, this.elapsedMs + (this.startedAt === null ? 0 : Math.max(0, Date.now() - this.startedAt)));
  }
  pauseReveal() {
    this.elapsedMs = this.elapsed();
    this.startedAt = null;
    clearTimeout(this.revealTimeout);
    this.revealTimeout = null;
  }
  resumeReveal() {
    if (!this.hasStarted || this.disposed || this.startedAt !== null || this.buzzedPlayer || this.step === this.finalStep || !this.questions[this.currentIndex]) return;
    const remaining = this.durationMs - this.elapsedMs;
    if (remaining <= 0) { this.resolveImage(); return; }
    this.startedAt = Date.now();
    this.revealTimeout = setTimeout(() => this.resolveImage(), remaining);
    this.revealTimeout.unref?.();
  }
  resolveImage() {
    if (!this.hasStarted || this.disposed || !this.questions[this.currentIndex]) return;
    this.pauseReveal();
    this.elapsedMs = this.durationMs;
    this.step = this.finalStep;
    this.sendState();
  }
  start() {
    this.sendState();
  }
  getState(viewer = {}) {
    const state = this.hasStarted ? super.getState(viewer) : {
      mode: "pixel", screen: "intro", players: this.players,
      image: null, imageCredit: null, title: null, imageStep: 0,
      buzzedPlayer: null, blockedPlayers: [],
    };
    return { ...state, currentImage: this.hasStarted ? Math.min(this.currentIndex + 1, this.questions.length) : 0, totalImages: this.questions.length, pixelReveal: {
      durationMs: this.durationMs,
      elapsedMs: this.elapsed(),
      running: this.startedAt !== null,
    } };
  }
  updatePlayers(list) {
    const wasBuzzed = Boolean(this.buzzedPlayer);
    super.updatePlayers(list);
    if (wasBuzzed && !this.buzzedPlayer) this.resumeReveal();
  }
  onPlayerAction(_, { action, playerId }) {
    if (!this.hasStarted || action !== "buzz" || !this.questions[this.currentIndex] || this.step === this.finalStep || this.buzzedPlayer || this.blockedPlayers.has(playerId)) return;
    const player = this.players.find(entry => entry.id === playerId);
    if (!player) return;
    if (this.elapsed() >= this.durationMs) { this.resolveImage(); return; }
    this.pauseReveal();
    this.buzzedPlayer = player;
    this.sendState();
  }
  onAdminAction({ action }) {
    if (action === "start_pixel") {
      if (!this.hasStarted && !this.disposed) {
        this.hasStarted = true;
        this.resumeReveal();
        this.sendState();
      }
      return;
    }
    if (!this.hasStarted) return;
    if (!this.questions[this.currentIndex]) return;
    if (action === "wrong" && this.buzzedPlayer) {
      this.blockedPlayers.add(this.buzzedPlayer.id);
      this.buzzedPlayer = null;
      this.resumeReveal();
      this.sendState();
    }
    if (action === "correct" && this.buzzedPlayer) {
      this.pauseReveal();
      const points = this.elapsedMs < 10000 ? 3 : this.elapsedMs < 20000 ? 2 : 1;
      this.buzzedPlayer.points = (this.buzzedPlayer.points || 0) + points;
      this.buzzedPlayer = null;
      this.elapsedMs = this.durationMs;
      this.step = this.finalStep;
      this.io.emit("players_update");
      this.sendState();
    }
    if (action === "reveal_image" && !this.buzzedPlayer && this.step < this.finalStep) this.resolveImage();
    if (action === "next_image" && this.step === this.finalStep) {
      this.pauseReveal();
      this.currentIndex++;
      this.step = 0;
      this.elapsedMs = 0;
      this.buzzedPlayer = null;
      this.blockedPlayers.clear();
      this.resumeReveal();
      this.sendState();
    }
  }
  dispose() {
    this.pauseReveal();
    this.disposed = true;
  }
};
