const { randomUUID } = require("node:crypto");
const { shuffle } = require("../utils");
const questions = require("../questions/quizpoker.json");
const { Hand, cents, decimal, customQuestion, mixQuestions, pots } = require("../quizpoker");

function settings(s) {
  if (typeof s?.participate !== "boolean" || !["own","preset"].includes(s.source) ||
      !["fixed","last"].includes(s.ending) || !cents(s.credit, 1) || !cents(s.ante) ||
      !cents(s.count, 1) || !cents(s.perAuthor, 1) || s.perAuthor > 5) return null;
  const { participate, source, ending, credit, ante, count, perAuthor } = s;
  return { participate, source, ending, credit, ante, count, perAuthor };
}

module.exports = class QuizpokerMode {
  constructor(io, players, options = {}) {
    this.name = "quizpoker";
    this.io = io;
    this.players = players;
    this.host = options.host || { id: "host:local", name: options.adminName || "Spielleitung" };
    this.online = new Set(options.connectedPlayerIds || players.map(p => p.id));
    this.online.add(this.host.id);
    this.expired = new Set();
    this.config = { participate: true, source: "preset", ending: "fixed", credit: 10000, ante: 100, count: 10, perAuthor: 2 };
    this.reset();
  }
  reset() {
    this.sessionId = randomUUID();
    this.version = 0;
    this.phase = "intro";
    this.paused = false;
    this.order = [];
    this.currentIndex = 0;
    this.deck = [];
    this.drafts = new Map();
    this.submissions = new Map();
    this.authors = [];
    this.question = this.hand = this.nextAnte = null;
    this.custom = false;
    this.limit = null;
    this.clearReveal();
  }
  clearReveal() {
    this.shown = new Set();
    this.toReveal = [];
    this.secret = null;
    this.hintCount = 0;
  }
  start() { this.send(); }
  send() { if (!this.disposed) this.io.emit("game_state"); }
  dispose() { this.disposed = true; this.reset(); this.players = []; }
  updatePlayers(players) {
    this.players = players;
    for (const seat of this.order) {
      if (seat.id !== this.host.id && !players.some(p => p.id === seat.id)) this.expired.add(seat.id);
    }
  }
  acceptsIdentity(id, token) {
    const seat = this.order.find(p => p.id === id);
    return !seat || seat.token === token;
  }
  setPresence({ playerIds, hostConnected }) {
    this.online = new Set(playerIds);
    if (hostConnected) this.online.add(this.host.id);
    for (const id of this.online) this.expired.delete(id);
    this.send();
  }
  expireHost() { this.expired.add(this.host.id); this.send(); }
  participants() {
    return [...this.players, ...(this.config.participate ? [this.host] : [])].filter(p => this.online.has(p.id));
  }
  // Delegation after the host grace period grants only public phase controls.
  leader() {
    if (!this.expired.has(this.host.id)) return this.host.id;
    return this.order.find(p => this.online.has(p.id))?.id;
  }
  moderator() {
    const author = this.question?.author;
    return author && !this.expired.has(author) ? author : this.leader();
  }
  nameOf(id) { return id === this.host.id ? this.host.name : this.order.find(p => p.id === id)?.name; }
  funded() { return this.order.filter(p => p.balance > 0 && !this.expired.has(p.id)); }
  ready() { return this.authors.every(id => this.submissions.has(id)); }
  create() {
    this.phase = "writing";
    this.drafts.clear();
    this.authors = this.funded().map(p => p.id);
    this.submissions.clear();
    this.limit = this.currentIndex + this.authors.length * this.config.perAuthor;
  }
  begin() {
    const people = this.participants();
    if (people.length < 2 || this.config.ante > this.config.credit || !cents(people.length * this.config.credit)) return false;
    this.order = shuffle(people).map(({ id, name, playerToken }) =>
      ({ id, name, token: playerToken, balance: this.config.credit, wins: 0 }));
    this.custom = this.config.source === "own";
    this.limit = this.config.ending === "fixed" ? this.config.count : null;
    if (this.custom && people.length >= 3) this.create();
    else this.prepare();
    return true;
  }
  prepare() {
    const active = this.funded();
    if (active.length < 2) return this.end();
    if (this.custom) {
      if (active.length < 3) {
        const eligible = this.deck.findIndex(q => !active.some(p => p.id === q.author));
        if (eligible < 0) { this.phase = "fallback"; return; }
        this.question = this.deck.splice(eligible, 1)[0];
      } else if (!this.deck.length) { this.phase = "exhausted"; return; }
      else this.question = this.deck.shift();
    } else {
      if (!this.deck.length) {
        this.deck = shuffle(questions);
        if (this.deck[0].id === this.previousId) this.deck.reverse();
      }
      this.question = this.deck.shift();
      this.previousId = this.question.id;
    }
    this.currentIndex++;
    const offset = (this.currentIndex - 1) % this.order.length;
    const rotated = this.order.slice(offset).concat(this.order.slice(0, offset));
    const seats = rotated.filter(p => active.includes(p) && p.id !== this.question.author);
    this.config.ante = this.nextAnte ?? this.config.ante;
    this.nextAnte = null;
    this.hand = new Hand(seats, this.config.ante);
    this.clearReveal();
    this.phase = "prepare";
  }
  afterEstimates() {
    if (this.hand.live().some(p => p.guess === null)) return;
    this.transition(this.hand.beginRound());
  }
  transition(phase) {
    this.phase = phase;
    if (phase === "reveal") {
      this.toReveal = this.hand.rows.filter(r => r.guess !== null && r.id !== this.secret).map(r => r.id);
      if (!this.toReveal.length) this.phase = "solution";
    }
  }
  settle() {
    this.hand.settle(decimal(this.question.answer));
    for (const p of this.order) {
      const row = this.hand.seat(p.id);
      if (!row) continue;
      p.balance = row.balance;
      if (row.winner) p.wins++;
    }
    this.phase = "results";
  }
  finished() {
    return this.funded().length < 2 || (!this.custom && this.limit !== null && this.currentIndex >= this.limit);
  }
  end() {
    // The persistent balances are committed only by settle(). Dropping an open
    // hand therefore restores every cent including the ante.
    this.phase = "end";
    this.paused = false;
    this.question = this.hand = this.nextAnte = null;
    this.clearReveal();
    this.drafts.clear();
    this.submissions.clear();
    this.authors = [];
    this.deck = [];
  }
  blocked() {
    const missing = id => this.expired.has(id);
    if (this.phase === "writing") return this.authors.find(id => missing(id) && !this.submissions.has(id));
    if (this.phase === "participation" && missing(this.hand.turn)) return this.hand.turn;
    if (this.phase === "estimate") return this.hand.live().find(r => missing(r.id) && r.guess === null)?.id;
    if (this.phase === "betting" && missing(this.hand.turn)) return this.hand.turn;
    if (this.phase === "choice" && missing(this.hand.live()[0].id)) return this.hand.live()[0].id;
  }
  skip(id) {
    if (this.phase === "writing") {
      this.drafts.delete(id);
      this.authors = this.authors.filter(author => author !== id);
      this.limit = this.currentIndex + this.authors.length * this.config.perAuthor;
      if (this.funded().length < 2) this.end();
    } else if (this.phase === "participation") {
      this.phase = this.hand.decide(id, false);
    } else if (this.phase === "estimate") {
      this.hand.seat(id).folded = true;
      if (!this.hand.live().length) this.end();
      else this.afterEstimates();
    } else if (this.phase === "choice") {
      this.secret = id;
      this.transition("reveal");
    } else this.transition(this.hand.play(id, "fold"));
  }
  onAdminAction(payload) { this.handle(this.host.id, payload); }
  onPlayerAction(_, payload) { this.handle(payload.playerId, payload); }
  handle(id, data) {
    if (this.disposed || !this.online.has(id) || data.sessionId !== this.sessionId || data.version !== this.version) return;
    const admin = id === this.host.id;
    const leader = id === this.leader();
    const mod = id === this.moderator();
    const { action } = data;
    const phase = this.phase;
    if (phase === "end") {
      if (!admin || action !== "restart") return;
      this.reset();
    } else if (phase === "intro") {
      if (!admin || !["configure","start"].includes(action)) return;
      const config = settings(data.config);
      if (!config) return;
      this.config = config;
      if (action === "configure") return this.send();
      if (action !== "start" || !this.begin()) return;
    } else if (admin && action === "stop") this.end();
    else if (admin && action === "pause" && !this.paused) this.paused = true;
    else if (admin && action === "resume" && this.paused) this.paused = false;
    else if (this.paused) return;
    else if (admin && action === "ante" && cents(data.amount)) this.nextAnte = data.amount;
    else if (leader && action === "skip" && data.missing && data.missing === this.blocked()) this.skip(data.missing);
    else if (phase === "writing" && action === "draft" && this.authors.includes(id) && !this.submissions.has(id)) {
      const { index, item } = data;
      if (!Number.isInteger(index) || index < 0 || index >= this.config.perAuthor || !Array.isArray(item?.hints) || item.hints.length !== 3) return;
      const fields = [item.question, item.answer, item.unit, ...item.hints];
      if (!fields.every((text,i) => typeof text === "string" && text.length <= [400,64,40,300,300,300][i])) return;
      const draft = this.drafts.get(id) || { list: [] };
      draft.index = index;
      draft.list[index] = { question: item.question, answer: item.answer, unit: item.unit, hints: [...item.hints] };
      this.drafts.set(id,draft);
      return;
    } else if (phase === "writing" && action === "submit" && this.authors.includes(id) && !this.submissions.has(id)) {
      if (!Array.isArray(data.list) || data.list.length !== this.config.perAuthor) return;
      const list = data.list.map(customQuestion);
      if (!list.every(Boolean)) return;
      this.drafts.delete(id);
      this.submissions.set(id, list);
      return this.send();
    } else if (phase === "writing" && action === "deal" && leader && this.ready()) {
      this.deck = mixQuestions(this.submissions, this.previousAuthor);
      this.submissions.clear();
      this.authors = [];
      this.prepare();
    } else if (phase === "prepare" && mod && action === "publish") this.phase = this.hand.nextDecision();
    else if (phase === "participation" && id === this.hand.turn && ["join","sitOut"].includes(action)) {
      this.phase = this.hand.decide(id, action === "join");
    } else if (phase === "estimate" && action === "estimate") {
      const row = this.hand.seat(id);
      const guess = decimal(data.value);
      if (!row?.joined || row.folded || row.guess !== null || guess === null) return;
      row.guess = guess;
      this.afterEstimates();
      if (this.phase === phase) return this.send();
    } else if (phase === "betting") {
      const next = this.hand.play(id, action, data.target);
      if (!next) return;
      this.transition(next);
    } else if (phase === "hint" && mod && action === "hint") {
      this.hintCount++;
      this.transition(this.hand.beginRound());
    } else if (phase === "choice" && this.hand.live()[0].id === id && ["show","hide"].includes(action)) {
      if (action === "hide") this.secret = id;
      this.transition("reveal");
    } else if (phase === "reveal" && mod && action === "reveal") {
      this.shown.add(this.toReveal.shift());
      if (!this.toReveal.length) this.phase = "solution";
    } else if (phase === "solution" && mod && action === "solution") this.settle();
    else if (phase === "results" && leader && action === "next") {
      this.previousAuthor = this.question.author;
      this.question = this.hand = null;
      this.clearReveal();
      if (this.finished()) this.end();
      else this.prepare();
    } else if (phase === "exhausted" && leader && action === "more") {
      if (this.funded().length >= 3) this.create();
      else this.phase = "fallback";
    } else if (phase === "fallback" && leader && action === "preset") {
      this.custom = false;
      this.deck = [];
      this.limit = this.config.ending === "fixed" ? Math.max(this.currentIndex + 1, this.limit || this.config.count) : null;
      this.prepare();
    } else if (["exhausted","fallback"].includes(phase) && leader && action === "finish") this.end();
    else return;
    this.version++;
    this.send();
  }

  getState({ role, playerId } = {}) {
    const id = role === "admin" ? this.host.id : playerId;
    const { phase, question, hand } = this;
    const author = question?.author;
    const master = Boolean(author && author === id);
    const moderator = this.moderator();
    const publicQuestion = question && (phase !== "prepare" || master || (!author && id === moderator && !this.order.some(p => p.id === id)));
    const result = phase === "results";
    const own = hand?.seat(id);
    const missing = this.blocked();
    const participants = this.participants();
    const seats = this.order.map(p => {
      const row = hand?.seat(p.id);
      const visible = this.shown.has(p.id);
      return {
        id: p.id, name: p.name, balance: row?.balance ?? p.balance, wins: p.wins,
        connected: this.online.has(p.id), master: author === p.id, playing: row?.joined === true,
        sittingOut: row?.joined === false,
        total: row?.total || 0, bet: row?.bet || 0, folded: Boolean(row?.folded),
        allIn: Boolean(row && !row.folded && (row.balance - (row.gain || 0) - (row.returned || 0)) === 0),
        action: row?.action, estimated: row?.guess != null,
        ...(visible && { guess: row.guess, ...(result && { distance: row.distance }) }),
        ...(result && row && { gain: row.gain, returned: row.returned, winner: Boolean(row.winner) }),
      };
    });
    return {
      mode: this.name, screen: phase, sessionId: this.sessionId, version: this.version,
      config: { ...this.config }, nextAnte: this.nextAnte, paused: this.paused,
      viewer: id, seats, participantCount: participants.length, number: this.currentIndex, limit: this.limit,
      leader: Boolean(id && id === this.leader()), moderator: Boolean(id && id === moderator),
      moderatorName: this.nameOf(moderator), masterName: this.nameOf(author),
      hostAway: this.expired.has(this.host.id),
      missing: missing && { id: missing, name: this.nameOf(missing) },
      authors: this.authors.map(key => ({ id: key, name: this.nameOf(key), ready: this.submissions.has(key) })),
      draft: this.drafts.get(id),
      question: publicQuestion ? { question: question.question, unit: question.unit,
        hints: question.hints.slice(0, this.hintCount),
        ...(master && { privateHints: question.hints }),
        ...((result || master) && { answer: decimal(question.answer) }),
      } : null,
      ownGuess: own?.guess ?? null, turn: hand?.turn, roundNumber: hand?.round || 0, skipped: !!hand?.skipped,
      high: hand?.high || 0, last: hand?.last, moves: !this.paused && phase === "betting" ? hand.actions(id) : null,
      pot: hand?.rows.reduce((sum,r) => sum + r.total - (r.returned || 0), 0) || 0,
      pots: hand ? hand.awards || pots(hand.rows) : [],
      revealOrder: [...this.shown], hiddenWinner: this.secret, finished: result && this.finished(),
    };
  }
};
