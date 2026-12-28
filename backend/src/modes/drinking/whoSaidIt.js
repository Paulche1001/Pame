const { randomUUID } = require("node:crypto");
const { shuffle } = require("../../utils");

class WhoSaidIt {
  constructor(question, players, picker) {
    this.question = question.question;
    this.picker = picker;
    this.players = new Map(players.map(({ id, name }) => [id, { id, name }]));
    this.online = new Set(this.players.keys());
    this.answers = new Map();
    this.votes = new Map();
    this.phase = "answer";
  }

  get finished() { return this.phase === "results" || this.phase === "skipped"; }

  update(present, online) {
    if (this.finished) return;
    this.online = new Set([...this.players.keys()].filter(id => present.has(id) && online.has(id)));
    this.checkReady();
  }

  get required() {
    if (this.phase === "answer") return [...this.online];
    return [...this.online].filter(id => this.answers.get(id) && id !== this.target.id);
  }

  act(id, { action, value }) {
    if (this.finished || !this.required.includes(id)) return;
    if (this.phase === "answer") {
      if (this.answers.has(id)) return;
      if (action === "who_pass") this.answers.set(id, null);
      else if (action === "who_answer" && typeof value === "string" && value.length <= 200) {
        const text = value.trim().replace(/\s+/gu, " ");
        if (!text) return;
        this.answers.set(id, text);
      } else return;
    } else {
      if (this.votes.has(id)) return;
      if (action === "who_pass") this.votes.set(id, null);
      else if (action === "who_vote" && this.choices.some(choice => choice.id === value)) {
        this.votes.set(id, value);
      } else return;
    }
    this.checkReady();
  }

  checkReady() {
    const required = this.required;
    const responses = this.phase === "answer" ? this.answers : this.votes;
    if (!required.every(id => responses.has(id))) return;
    if (this.phase === "vote") {
      this.phase = "results";
      return;
    }
    const participants = required.filter(id => this.answers.get(id)).map(id => this.players.get(id));
    if (participants.length < 3) {
      this.phase = "skipped";
      return;
    }
    // Freeze the voting group so a late reconnect cannot add an unlisted answer.
    this.answers = new Map(participants.map(({ id }) => [id, this.answers.get(id)]));
    this.target = this.picker.select(participants);
    const groups = new Map();
    for (const player of shuffle(participants)) {
      const text = this.answers.get(player.id);
      const key = text.normalize("NFC").toLocaleLowerCase("de-DE");
      if (!groups.has(key)) groups.set(key, { id: randomUUID(), text, authors: [] });
      const choice = groups.get(key);
      choice.authors.push(player.name);
      if (player.id === this.target.id) this.correctId = choice.id;
    }
    this.choices = shuffle([...groups.values()]);
    this.phase = "vote";
  }

  view(id) {
    const state = { phase: this.phase, question: this.question, spectator: !this.players.has(id) };
    if (this.phase === "skipped") return state;
    if (this.phase === "results") {
      const right = [], wrong = [];
      for (const [voter, vote] of this.votes) {
        if (!vote) continue;
        const names = vote === this.correctId ? right : wrong;
        names.push(this.players.get(voter).name);
      }
      return {
        ...state, target: this.target.name, right, wrong,
        choices: this.choices.map(choice => ({ ...choice, correct: choice.id === this.correctId })),
      };
    }
    const required = this.required;
    const responses = this.phase === "answer" ? this.answers : this.votes;
    const progress = {
      total: required.length,
      submitted: required.filter(playerId => responses.has(playerId)).length,
      passed: responses.get(id) === null,
    };
    if (this.phase === "answer") return { ...state, ...progress, ownAnswer: this.answers.get(id) };
    const isTarget = this.target.id === id;
    const spectator = !isTarget && !required.includes(id);
    return {
      ...state, ...progress, target: this.target.name, isTarget, spectator,
      ...(isTarget || spectator ? {} : {
        choices: this.choices.map(({ id, text }) => ({ id, text })),
        voted: this.votes.has(id),
      }),
    };
  }
}

module.exports = WhoSaidIt;
