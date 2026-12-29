const { randomUUID } = require("node:crypto");
const { shuffle, integer } = require("../utils");
const words = require("../questions/montagsmalerWords.json");
const { COLORS, WIDTHS, DIFFICULTIES, hintFractions, drawerScore, matchesAnswer, containsAnswer } = require("../montagsmalerUtils");

module.exports = class MontagsmalerMode {
  constructor(io, players, options = {}) {
    this.io = io;
    this.name = "montagsmaler";
    this.host = options.host || { id: "host:local", name: options.adminName || "Spielleitung", points: 0 };
    this.players = players;
    this.roster = new Map([...players, this.host].map(player => [player.id, player]));
    this.present = new Set(this.roster.keys());
    this.connected = new Set(options.connectedPlayerIds || players.map(player => player.id));
    if (options.hostConnected !== false) this.connected.add(this.host.id);
    this.rounds = 2;
    this.drawSeconds = 90;
    this.configure(options);
    this.disposed = false;
    this.reset();
  }
  configure({ rounds, drawSeconds }) {
    this.rounds = integer(rounds ?? this.rounds, this.rounds, 1, 5);
    this.drawSeconds = Math.round(integer(drawSeconds ?? this.drawSeconds, this.drawSeconds, 20, 300) / 10) * 10;
  }
  reset() {
    this.clearTimers();
    this.sessionId = randomUUID();
    this.phase = "intro";
    this.order = [];
    this.currentIndex = 0;
    this.usedWords = new Set();
    this.resetTurn();
  }
  resetTurn() {
    this.drawingId = randomUUID();
    this.offers = [];
    this.word = null;
    this.strokes = [];
    this.strokeMap = new Map();
    this.activeStroke = null;
    this.pointCount = 0;
    this.revision = 0;
    this.chat = [];
    this.correct = new Map();
    this.feedback = new Map();
    this.guessBuckets = new Map();
    this.drawBucket = { count: 0, at: Date.now() };
    this.turnGuessers = [];
    this.hintPositions = [];
    this.hintsRevealed = 0;
    this.elapsedMs = 0;
    this.startedAt = null;
    this.deadline = null;
    this.paused = false;
    this.reason = "";
    this.drawerPoints = 0;
    this.resultGuesserCount = null;
  }
  start() { this.sendState(); }
  sendState() { if (!this.disposed) this.io.emit("game_state"); }
  getScorePlayers() { return [...this.roster.values()]; }
  drawerId() { return this.order[this.currentIndex % this.order.length] || null; }
  activeIds() { return [...this.roster.keys()].filter(id => this.present.has(id) && this.connected.has(id) && (!this.order.length || this.order.includes(id))); }
  nextIndex() {
    for (let index = this.currentIndex + 1; index < this.order.length * this.rounds; index++) {
      if (this.present.has(this.order[index % this.order.length])) return index;
    }
    return null;
  }
  elapsed() { return this.elapsedMs + (this.startedAt === null ? 0 : Math.max(0, Date.now() - this.startedAt)); }
  clearTimers() {
    clearTimeout(this.phaseTimer);
    for (const timer of this.hintTimers || []) clearTimeout(timer);
    this.phaseTimer = null;
    this.hintTimers = [];
  }
  schedule() {
    this.clearTimers();
    if (this.disposed || this.paused || !["selection", "drawing"].includes(this.phase)) return;
    const id = this.drawingId;
    const phase = this.phase;
    const duration = phase === "selection" ? 15000 : this.drawSeconds * 1000;
    this.startedAt = Date.now();
    this.deadline = Date.now() + Math.max(0, duration - this.elapsedMs);
    this.phaseTimer = setTimeout(() => {
      if (this.disposed || this.drawingId !== id || this.phase !== phase) return;
      if (phase === "selection") this.chooseRandomWord();
      else this.finishTurn("Zeit abgelaufen");
    }, Math.max(0, duration - this.elapsedMs));
    this.phaseTimer.unref?.();
    if (phase === "drawing") {
      for (const [index, fraction] of hintFractions(this.word.word).entries()) {
        const timer = setTimeout(() => {
          if (this.disposed || this.drawingId !== id || this.phase !== "drawing" || this.paused) return;
          this.hintsRevealed = Math.max(this.hintsRevealed, Math.min(index + 1, this.hintPositions.length));
          this.sendState();
        }, Math.max(0, Math.round(duration * fraction) - this.elapsedMs));
        timer.unref?.();
        this.hintTimers.push(timer);
      }
    }
  }
  beginSelection(index) {
    this.clearTimers();
    this.currentIndex = index;
    this.resetTurn();
    this.phase = "selection";
    this.offers = DIFFICULTIES.map(difficulty => {
      const pool = words.filter(entry => entry.difficulty === difficulty);
      let unused = pool.filter(entry => !this.usedWords.has(entry.id));
      if (!unused.length) {
        for (const entry of pool) this.usedWords.delete(entry.id);
        unused = pool;
      }
      return unused[Math.floor(Math.random() * unused.length)];
    });
    this.schedule();
    this.reconcile();
    this.sendState();
  }
  chooseRandomWord() { this.chooseWord(this.offers[Math.floor(Math.random() * this.offers.length)]?.id); }
  chooseWord(id) {
    if (this.phase !== "selection" || this.paused) return;
    const selected = this.offers.find(entry => entry.id === id);
    if (!selected) return;
    this.clearTimers();
    this.word = selected;
    this.usedWords.add(selected.id);
    this.offers = [];
    this.phase = "drawing";
    this.elapsedMs = 0;
    this.startedAt = null;
    this.turnGuessers = this.order.filter(playerId => playerId !== this.drawerId() && this.present.has(playerId));
    const letters = Array.from(selected.word);
    const positions = letters.flatMap((letter, index) => /\p{L}/u.test(letter) ? [index] : []);
    this.hintPositions = shuffle(positions).slice(0, hintFractions(selected.word).length);
    this.schedule();
    this.sendState();
  }
  finishTurn(reason = "Alle haben richtig geraten") {
    if (!["selection", "drawing"].includes(this.phase)) return;
    this.clearTimers();
    this.elapsedMs = this.elapsed();
    this.startedAt = null;
    this.deadline = null;
    this.paused = false;
    this.activeStroke = null;
    this.phase = "results";
    this.reason = reason;
    const eligible = this.turnGuessers.filter(id => this.connected.has(id) || this.correct.has(id));
    const solved = this.correct.size;
    this.resultGuesserCount = eligible.length;
    this.drawerPoints = drawerScore(this.word?.difficulty, solved, eligible.length);
    const drawer = this.roster.get(this.drawerId());
    if (drawer) drawer.points = (drawer.points || 0) + this.drawerPoints;
    this.io.emit("players_update");
    this.sendState();
  }
  reconcile() {
    if (this.disposed || this.phase === "intro" || this.phase === "end") return;
    if (["selection", "drawing"].includes(this.phase)) {
      if (!this.present.has(this.drawerId())) { this.finishTurn("Zeichner hat den Raum verlassen – Zug übersprungen"); return; }
      const shouldPause = !this.connected.has(this.drawerId()) || this.activeIds().length < 2;
      if (shouldPause && !this.paused) {
        this.elapsedMs = this.elapsed();
        this.startedAt = null;
        this.deadline = null;
        this.paused = true;
        this.clearTimers();
        if (this.activeStroke) {
          this.strokeMap.get(this.activeStroke).done = true;
          this.activeStroke = null;
          this.drawingEvent({ op: "replace", strokes: this.strokes });
        }
      } else if (!shouldPause && this.paused) { this.paused = false; this.schedule(); }
      if (this.phase === "drawing" && !this.paused) {
        const activeGuessers = this.turnGuessers.filter(id => this.connected.has(id) && this.present.has(id));
        if (activeGuessers.length && activeGuessers.every(id => this.correct.has(id))) this.finishTurn();
      }
    }
  }
  updatePlayers(list) {
    this.players = list;
    this.present = new Set([...list.map(player => player.id), ...(this.present.has(this.host.id) ? [this.host.id] : [])]);
    for (const player of list) {
      const previous = this.roster.get(player.id);
      if (previous && previous !== player) player.points = previous.points || 0;
      this.roster.set(player.id, player);
    }
    this.reconcile();
  }
  setPresence({ playerIds, hostConnected }) {
    this.connected = new Set(playerIds);
    if (hostConnected) { this.connected.add(this.host.id); this.present.add(this.host.id); }
    this.reconcile();
    this.sendState();
  }
  expireHost() { this.present.delete(this.host.id); this.reconcile(); this.sendState(); }
  getState({ role, playerId } = {}) {
    const viewer = role === "admin" ? this.host.id : playerId;
    const drawerId = this.drawerId();
    const isDrawer = viewer === drawerId;
    const nextIndex = this.nextIndex();
    const nextId = nextIndex === null ? null : this.order[nextIndex % this.order.length];
    const revealedPositions = new Set(this.hintPositions.slice(0, this.hintsRevealed));
    const hint = this.word ? Array.from(this.word.word).map((letter, index) => /\p{L}/u.test(letter) && !revealedPositions.has(index) ? "_" : letter) : [];
    return {
      mode: "montagsmaler", screen: this.phase, sessionId: this.sessionId, drawingId: this.drawingId,
      rounds: this.rounds, drawSeconds: this.drawSeconds,
      round: this.order.length ? Math.floor(this.currentIndex / this.order.length) + 1 : 0,
      maxRounds: this.rounds, currentIndex: this.currentIndex, drawingNumber: this.currentIndex + 1,
      totalDrawings: (this.order.length || this.activeIds().length) * this.rounds,
      activeCount: this.activeIds().length, serverNow: Date.now(), deadline: this.deadline,
      remainingMs: this.phase === "selection" ? Math.max(0, 15000 - this.elapsed()) : Math.max(0, this.drawSeconds * 1000 - this.elapsed()),
      paused: this.paused, waitingForPlayers: this.activeIds().length < 2,
      participants: this.getScorePlayers().map(player => ({ id: player.id, name: player.name, points: player.points || 0, connected: this.connected.has(player.id), playing: !this.order.length || this.order.includes(player.id) })),
      order: this.order, viewerId: viewer, isDrawer, isSpectator: this.order.length > 0 && !this.order.includes(viewer),
      drawer: drawerId ? { id: drawerId, name: this.roster.get(drawerId)?.name || "Spielleitung" } : null,
      choices: this.phase === "selection" && isDrawer ? this.offers.map(entry => ({ ...entry })) : [],
      word: this.word && (isDrawer || this.phase === "results" || this.phase === "end") ? this.word.word : null,
      difficulty: this.word && (isDrawer || this.phase === "results" || this.phase === "end") ? this.word.difficulty : null,
      hint: this.phase === "drawing" ? hint : [],
      drawing: { id: this.drawingId, revision: this.revision, strokes: this.strokes },
      chat: this.chat, correct: [...this.correct].map(([id, value]) => ({ id, name: this.roster.get(id)?.name, ...value })),
      guessed: this.correct.has(viewer), guesserCount: this.resultGuesserCount ?? this.turnGuessers.filter(id => this.connected.has(id) || this.correct.has(id)).length,
      feedback: this.feedback.get(viewer) || "", drawerPoints: this.drawerPoints, reason: this.reason,
      nextDrawer: nextId ? { id: nextId, name: this.roster.get(nextId)?.name, connected: this.connected.has(nextId) } : null,
      canContinue: this.phase === "results" && viewer === nextId && this.connected.has(nextId) && this.activeIds().length >= 2,
      finalDrawing: this.phase === "results" && nextIndex === null,
    };
  }
  onAdminAction(payload) {
    if (payload.sessionId !== this.sessionId || this.disposed) return;
    if (payload.action === "configure_montags" && this.phase === "intro") {
      this.configure(payload);
      this.sendState();
    } else if (payload.action === "start_montags" && this.phase === "intro") {
      const active = this.activeIds();
      if (active.length < 2) throw new Error("Montagsmaler benötigt mindestens zwei aktive Spieler einschließlich Spielleitung.");
      this.order = shuffle(active);
      this.beginSelection(0);
    } else if (payload.action === "finish_montags" && this.phase === "results" && this.nextIndex() === null) {
      this.phase = "end";
      this.sendState();
    } else if (payload.action === "restart_montags" && this.phase === "end") {
      this.configure(payload);
      this.reset();
      this.sendState();
    } else this.onPlayerAction(null, { ...payload, playerId: this.host.id });
  }
  onPlayerAction(_, payload) {
    const { action, playerId, drawingId, sessionId } = payload;
    if (this.disposed || sessionId !== this.sessionId || drawingId !== this.drawingId || !this.connected.has(playerId) || !this.present.has(playerId) || !this.order.includes(playerId)) return;
    if (action === "continue_montags" && this.phase === "results") {
      const next = this.nextIndex();
      if (next !== null && this.order[next % this.order.length] === playerId && this.activeIds().length >= 2) this.beginSelection(next);
      return;
    }
    if (this.paused) return;
    if (this.deadline !== null && Date.now() >= this.deadline) {
      if (this.phase === "selection") this.chooseRandomWord();
      else if (this.phase === "drawing") this.finishTurn("Zeit abgelaufen");
      return;
    }
    if (playerId === this.drawerId()) {
      if (action === "choose_word") this.chooseWord(payload.wordId);
      if (this.phase === "drawing") {
        if (action === "draw_stroke") this.draw(payload.stroke);
        if (action === "undo_drawing" && this.strokes.length) {
          const removed = this.strokes.pop();
          this.pointCount -= removed.points.length;
          this.strokeMap.delete(removed.id);
          this.activeStroke = null;
          this.drawingEvent({ op: "undo", id: removed.id });
        }
        if (action === "clear_drawing") {
          this.strokes = []; this.strokeMap.clear(); this.pointCount = 0; this.activeStroke = null;
          this.drawingEvent({ op: "clear" });
        }
      }
    } else if (action === "guess_word" && this.phase === "drawing" && this.turnGuessers.includes(playerId) && !this.correct.has(playerId)) this.guess(playerId, payload.value);
  }
  drawingEvent(data) { this.io.emit("drawing_update", { ...data, drawingId: this.drawingId, revision: ++this.revision }); }
  draw(stroke) {
    if (!stroke || typeof stroke !== "object" || typeof stroke.id !== "string" || !/^[a-zA-Z0-9-]{1,64}$/.test(stroke.id) || !Array.isArray(stroke.points) || stroke.points.length > 48 || !Number.isInteger(stroke.from) || stroke.from < 0 || !COLORS.includes(stroke.color) || !WIDTHS.includes(stroke.width) || typeof stroke.done !== "boolean") return;
    if (stroke.points.some(point => !Array.isArray(point) || point.length !== 2 || point.some(value => typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1))) return;
    const now = Date.now();
    if (now - this.drawBucket.at >= 1000) this.drawBucket = { count: 0, at: now };
    if (++this.drawBucket.count > 80) return;
    let saved = this.strokeMap.get(stroke.id);
    if (!saved) {
      if (stroke.from !== 0 || !stroke.points.length || this.activeStroke || this.strokes.length >= 600) return;
      saved = { id: stroke.id, color: stroke.color, width: stroke.width, points: [], done: false };
      this.strokeMap.set(saved.id, saved);
      this.strokes.push(saved);
      this.activeStroke = saved.id;
    }
    if (saved.done || saved.id !== this.activeStroke || saved.points.length !== stroke.from || saved.color !== stroke.color || saved.width !== stroke.width) return;
    if (this.pointCount + stroke.points.length > 30000) {
      this.drawingEvent({ op: "replace", strokes: this.strokes });
      throw new Error("Die Zeichenfläche ist voll. Bitte mache Striche rückgängig oder lösche sie.");
    }
    saved.points.push(...stroke.points);
    saved.done = stroke.done;
    this.pointCount += stroke.points.length;
    if (stroke.done) this.activeStroke = null;
    this.drawingEvent({ op: "stroke", stroke: { id: saved.id, color: saved.color, width: saved.width, from: stroke.from, points: stroke.points, done: stroke.done } });
  }
  guess(playerId, value) {
    if (typeof value !== "string") return;
    const text = value.normalize("NFKC").replace(/[\p{Cc}\p{Cf}]/gu, "").trim();
    if (!text || text.length > 120) return;
    const now = Date.now();
    const bucket = this.guessBuckets.get(playerId) || { tokens: 6, at: now };
    bucket.tokens = Math.min(6, bucket.tokens + (now - bucket.at) * 0.003);
    bucket.at = now;
    this.guessBuckets.set(playerId, bucket);
    if (bucket.tokens < 1) {
      if (this.feedback.get(playerId) !== "Kurz durchatmen – gleich kannst du weiter raten.") {
        this.feedback.set(playerId, "Kurz durchatmen – gleich kannst du weiter raten."); this.sendState();
      }
      return;
    }
    bucket.tokens--;
    this.feedback.delete(playerId);
    if (matchesAnswer(text, this.word.word)) this.correctGuess(playerId);
    else if (containsAnswer(text, this.word.word)) this.feedback.set(playerId, "Bitte gib nur deinen Tipp ein.");
    else this.chat.push({ id: randomUUID(), type: "guess", playerId, name: this.roster.get(playerId)?.name, text });
    this.chat = this.chat.slice(-80);
    this.sendState();
  }
  correctGuess(playerId) {
    const rank = this.correct.size + 1;
    const points = rank === 1 ? 3 : rank === 2 ? 2 : 1;
    const player = this.roster.get(playerId);
    player.points = (player.points || 0) + points;
    this.correct.set(playerId, { rank, points });
    this.chat.push({ id: randomUUID(), type: "success", playerId, name: player.name });
    this.io.emit("players_update");
    this.reconcile();
  }
  dispose() { this.disposed = true; this.clearTimers(); this.strokes = []; this.strokeMap.clear(); this.chat = []; }
};
