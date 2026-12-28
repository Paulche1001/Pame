const crypto = require("node:crypto");

const ROCKETS = ["Nova", "Orbit", "Komet", "Blitz"];
const COUNTDOWN_MS = 3000;
const RACE_MS = 12000;

function leg(seconds, from, to) {
  const speeds = Array.from({ length: seconds }, () => crypto.randomInt(5, 16));
  const total = speeds.reduce((sum, speed) => sum + speed, 0);
  let travelled = 0;
  return speeds.map(speed => {
    travelled += speed;
    return from + (to - from) * (travelled / total);
  });
}

function flightPaths(winner) {
  const seconds = RACE_MS / 1000;
  const checkpoint = crypto.randomInt(6, 9);
  const leader = ROCKETS[crypto.randomInt(ROCKETS.length)];
  return ROCKETS.map(rocket => {
    const leading = rocket === leader;
    const middle = checkpoint / seconds + (leading ? 0.1 : -crypto.randomInt(1, 11) / 100);
    const finish = rocket === winner ? 1 : crypto.randomInt(leading ? 90 : 76, 98) / 100;
    return [0, ...leg(checkpoint, 0, middle), ...leg(seconds - checkpoint, middle, finish)];
  });
}

class RocketRace {
  constructor(players, onChange) {
    this.onChange = onChange;
    this.phase = "betting";
    this.online = new Set(players.map(player => player.id));
    this.bets = new Map();
  }

  get finished() {
    return this.phase === "skipped" || this.phase === "results";
  }

  update(present, online) {
    if (this.phase !== "betting") return;
    this.online = online;
    for (const id of this.bets.keys()) {
      if (!present.has(id)) this.bets.delete(id);
    }
    this.checkReady();
  }

  act(id, payload, players) {
    if (this.phase !== "betting" || !this.online.has(id) || this.bets.has(id)) return;
    const { action, rocket, stake } = payload;
    if (action === "race_pass") {
      this.bets.set(id, null);
    } else if (action === "race_bet" && ROCKETS.includes(rocket) && Number.isInteger(stake) && stake >= 1 && stake <= 10) {
      this.bets.set(id, { name: players.find(player => player.id === id).name, rocket, stake });
    } else return;
    this.checkReady();
  }

  checkReady() {
    if (!this.online.size || [...this.online].some(id => !this.bets.has(id))) return;
    if (![...this.bets.values()].some(Boolean)) {
      this.phase = "skipped";
      return;
    }
    this.phase = "racing";
    this.winner = ROCKETS[crypto.randomInt(ROCKETS.length)];
    this.paths = flightPaths(this.winner);
    this.startAt = Date.now() + COUNTDOWN_MS;
    this.timer = setTimeout(() => this.finish(), COUNTDOWN_MS + RACE_MS);
    this.timer.unref?.();
  }

  finish() {
    if (this.phase !== "racing") return;
    this.timer = null;
    this.phase = "results";
    this.onChange();
  }

  dispose() {
    clearTimeout(this.timer);
    this.timer = null;
  }

  view(id) {
    const state = { phase: this.phase, rockets: ROCKETS, ownBet: this.bets.get(id) };
    if (this.phase === "betting") {
      const submitted = [...this.online].filter(playerId => this.bets.has(playerId)).length;
      return { ...state, submitted, total: this.online.size };
    }
    if (this.phase === "skipped") return state;
    const bets = [...this.bets.values()].filter(Boolean);
    if (this.phase === "racing") {
      return { ...state, bets, paths: this.paths, startAt: this.startAt, durationMs: RACE_MS, serverNow: Date.now() };
    }
    return { ...state, bets, winner: this.winner };
  }
}

module.exports = RocketRace;
