const { shuffle } = require("../../utils");
const names = require("../../questions/drinkingNames.json");
const votes = require("../../questions/drinkingWerWuerde.json");
const estimates = require("../../questions/estimateQuestionsSelbst.json");
const live = require("../../questions/liveEstimateQuestions.json");
const thoughts = require("../../questions/drinking2dumme1gedanke.json");
const neverEver = require("../../questions/drinkingNeverEver.json");
const whoSaidIt = require("../../questions/drinkingWhoSaidIt.json");
const pantomime = require("../../questions/drinkingPantomime.json");
const rules = require("../../questions/drinkingRules.json");

const pools = [
  names, votes, estimates, whoSaidIt, pantomime,
  live.map(question => ({ ...question, id: "live" })),
  [{ id: "drawing" }], thoughts, [{ id: "dice" }], [{ id: "rocketRace" }],
];

function makeDeck() {
  const statements = shuffle(neverEver);
  const count = Math.max(statements.length, ...pools.map(pool => pool.length));
  const bags = pools.map(() => []);
  const deck = [];
  for (let cycle = 0; cycle < count; cycle++) {
    const cards = pools.map((pool, index) => {
      if (!bags[index].length) bags[index] = shuffle(pool);
      return bags[index].pop();
    });
    if (statements.length) cards.push(statements.pop());
    const group = shuffle(cards);
    if (deck.at(-1)?.id === group[0].id) group.push(group.shift());
    deck.push(...group);
  }
  return deck;
}

function between(low, high) {
  return low + Math.floor(Math.random() * (high - low + 1));
}

class RuleSchedule {
  constructor(sipText) {
    this.sipText = sipText;
    this.pool = [];
    this.nextStart = between(3, 6);
    this.active = null;
    this.notice = null;
  }

  advance(completed) {
    this.notice = null;
    if (this.active && completed === this.endAt) {
      this.notice = { type: "ended", title: this.active.title };
      this.active = null;
    }
    if (completed !== this.nextStart) return;
    if (!this.pool.length) this.pool = shuffle(rules);
    const rule = this.pool.pop();
    this.active = { title: rule.title, description: rule.description.replaceAll("[sips]", this.sipText) };
    this.notice = { type: "start", ...this.active };
    this.endAt = completed + between(4, 6);
    this.nextStart = completed + between(8, 12);
  }
}

class ParticipantPicker {
  constructor() {
    this.counts = new Map();
    this.last = null;
  }

  select(players) {
    const options = players.filter(p => p.id !== this.last);
    const candidates = options.length ? options : players;
    const count = player => this.counts.get(player.id) || 0;
    const minimum = Math.min(...candidates.map(count));
    const selected = shuffle(candidates.filter(p => count(p) === minimum))[0];
    this.record(selected);
    return selected;
  }

  selectPair(players) {
    const count = player => this.counts.get(player.id) || 0;
    const pair = shuffle(players).sort((a, b) => count(a) - count(b)).slice(0, 2);
    for (const player of pair) this.record(player);
    return pair;
  }

  record(selected) {
    this.counts.set(selected.id, (this.counts.get(selected.id) || 0) + 1);
    this.last = selected.id;
  }
}

module.exports = { makeDeck, RuleSchedule, ParticipantPicker };
