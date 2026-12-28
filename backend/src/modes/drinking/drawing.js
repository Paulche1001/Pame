const MontagsmalerMode = require("../montagsmalerMode");
const words = require("../../questions/montagsmalerWords.json");
const { shuffle } = require("../../utils");

class DrinkingDrawing extends MontagsmalerMode {
  constructor(io, players, host, drawerId) {
    super(io, players.filter(p => p.id !== host.id), { host, drawSeconds: 45, rounds: 1 });
    this.order = [drawerId, ...players.filter(p => p.id !== drawerId).map(p => p.id)];
    this.present = new Set(this.order);
    this.connected = new Set(this.order);
    this.phase = "selection";
    const person = Math.random() < 0.3 ? shuffle(players)[0] : null;
    const word = person ? { id: "person", word: person.name } : words[Math.floor(Math.random() * words.length)];
    this.offers = [word];
  }

  start() { this.chooseWord(this.offers[0].id); }
  get finished() { return this.phase === "results"; }

  update(present, online) {
    if (this.finished) return;
    this.present = present;
    this.connected = online;
    if (!present.has(this.drawerId())) {
      this.finishTurn("Der Maler hat den Raum verlassen.");
    } else if (this.activeStroke && !online.has(this.drawerId())) {
      this.strokeMap.get(this.activeStroke).done = true;
      this.activeStroke = null;
      this.drawingEvent({ op: "replace", strokes: this.strokes });
    }
  }

  correctGuess(id) {
    this.winner = this.roster.get(id).name;
    this.finishTurn("Richtig geraten!");
  }

  finishTurn(reason) {
    if (this.phase !== "drawing" || this.disposed) return;
    this.clearTimers();
    this.phase = "results";
    this.deadline = null;
    this.startedAt = null;
    this.activeStroke = null;
    this.reason = reason;
    this.sendState();
  }

  act(id, payload) {
    if (!this.finished) this.onPlayerAction(null, { ...payload, playerId: id });
  }

  view(id) {
    const state = super.getState({ role: "player", playerId: id });
    const { screen, sessionId, drawingId, isDrawer, isSpectator, drawer, word, hint,
      drawing, chat, feedback, deadline, serverNow, remainingMs, reason } = state;
    return {
      screen, sessionId, drawingId, isDrawer, isSpectator, drawer, word,
      ...(isDrawer && { isPerson: this.word?.id === "person" }),
      hint: hint.map(letter => /\p{N}/u.test(letter) ? "_" : letter),
      drawing, chat, feedback, deadline, serverNow, remainingMs, reason, winner: this.winner, correct: [],
    };
  }
}

module.exports = DrinkingDrawing;
