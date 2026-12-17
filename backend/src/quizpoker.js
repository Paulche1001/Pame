const { shuffle } = require("./utils");

function cents(n, min = 0) {
  return Number.isSafeInteger(n) && n >= min;
}

// Keep decimal strings exact, including ties such as 0.1 and 0.3 around 0.2.
function decimal(raw) {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  const text = String(raw).trim().replace(",", ".");
  if (text.length > 64 || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return null;
  const [whole, fraction = ""] = text.replace(/^[+-]/, "").split(".");
  const digits = fraction.replace(/0+$/, "");
  const value = (whole.replace(/^0+/, "") || "0") + (digits ? "." + digits : "");
  return text.startsWith("-") && value !== "0" ? "-" + value : value;
}

function difference(a, b) {
  const scale = Math.max(...[a,b].map(x => x.split(".")[1]?.length || 0));
  const units = x => {
    const [integer, fraction = ""] = x.split(".");
    return BigInt(integer + fraction.padEnd(scale, "0"));
  };
  const diff = units(a) - units(b);
  const distance = diff < 0n ? -diff : diff;
  const digits = String(distance).padStart(scale + 1, "0");
  const formatted = scale ? digits.slice(0, -scale) + "." + digits.slice(-scale).replace(/0+$/, "") : digits;
  return { value: formatted.replace(/\.$/, ""), key: distance * 10n ** BigInt(64 - scale) };
}

function customQuestion(entry) {
  const valid = (text, max) => typeof text === "string" && text.trim() && text.length <= max;
  if (!valid(entry?.question, 400) || !valid(entry.unit, 40) || !Array.isArray(entry.hints) ||
      entry.hints.length !== 3 || !entry.hints.every(h => valid(h, 300))) return null;
  const answer = decimal(entry.answer);
  return answer === null ? null : { question: entry.question.trim(), answer, unit: entry.unit.trim(), hints: entry.hints.map(h => h.trim()) };
}

function mixQuestions(groups, previous) {
  const queues = [...groups].map(([author, list]) => ({ author, items: shuffle(list) }));
  const deck = [];
  while (queues.some(q => q.items.length)) {
    const candidates = shuffle(queues.filter(q => q.items.length)).sort((a,b) => b.items.length - a.items.length);
    const next = candidates.find(q => q.author !== previous) || candidates[0];
    deck.push({ ...next.items.pop(), author: next.author });
    previous = next.author;
  }
  return deck;
}

// Each contribution layer is contested only by live seats that reached its cap.
// A folded stack still finances the pot. Only a genuinely unmatched layer is returned.
function pots(rows) {
  const levels = [...new Set(rows.map(r => r.total).filter(Boolean))].sort((a,b) => a-b);
  const result = [];
  let previous = 0;
  for (const cap of levels) {
    const contributors = rows.filter(r => r.total >= cap);
    const amount = (cap - previous) * contributors.length;
    previous = cap;
    const eligible = contributors.filter(r => !r.folded).map(r => r.id);
    const refund = contributors.length === 1;
    const last = result.at(-1);
    if (!refund && last && (eligible.length === 0 || last.eligible.length === eligible.length)) last.amount += amount;
    else result.push({ amount, eligible, refund, ...(refund && { owner: contributors[0].id }) });
  }
  return result;
}

class Hand {
  constructor(seats, ante) {
    this.ante = ante;
    this.rows = seats.map(({ id, balance }) => ({
      id, balance, joined: null, total: 0, bet: 0, folded: false, raised: false, action: "", guess: null,
    }));
    this.skipped = false;
    this.round = 0;
    this.high = 0;
    this.turn = null;
    this.last = null;
    this.paid = false;
  }
  seat(id) { return this.rows.find(r => r.id === id); }
  live() { return this.rows.filter(r => r.joined && !r.folded); }
  nextDecision() {
    this.turn = this.rows.find(r => r.joined === null)?.id ?? null;
    if (this.turn) return "participation";
    if (this.live().length >= 2) return "estimate";
    this.skipped = true;
    for (const row of this.rows) {
      row.balance += row.total;
      row.total = 0;
    }
    return "solution";
  }
  decide(id, join) {
    const row = this.seat(id);
    if (!row || id !== this.turn || row.joined !== null) return null;
    row.joined = join;
    if (join) {
      row.total = Math.min(this.ante, row.balance);
      row.balance -= row.total;
    }
    return this.nextDecision();
  }
  able() { return this.live().filter(r => r.balance > 0); }
  beginRound() {
    this.high = 0;
    this.round++;
    for (const row of this.rows) Object.assign(row, { bet: 0, raised: false, action: "" });
    return this.advance();
  }
  advance(after) {
    this.turn = null;
    if (this.live().length === 1) return "choice";
    const able = this.able();
    if (able.length < 2 && !able.some(r => r.bet < this.high)) return "reveal";
    const start = after ? this.rows.indexOf(after) + 1 : 0;
    for (let i = 0; i < this.rows.length; i++) {
      const row = this.rows[(start + i) % this.rows.length];
      if (row.joined && row.balance && !row.folded && (!row.action || row.bet < this.high)) {
        this.turn = row.id;
        return "betting";
      }
    }
    return this.round === 4 ? "reveal" : "hint";
  }
  actions(id) {
    if (!id || id !== this.turn || !this.round || this.paid) return null;
    const row = this.seat(id);
    const call = Math.min(this.high - row.bet, row.balance);
    const max = row.bet + row.balance;
    const min = !row.raised && max > this.high && this.able().length > 1 ? this.high + 1 : null;
    return { call, min, max };
  }
  play(id, action, target) {
    const options = this.actions(id);
    if (!options) return null;
    const row = this.seat(id);
    let cost = 0;
    if (action === "fold") row.folded = true;
    else if (action === "call" && options.call) cost = options.call;
    else if (action === (this.high ? "raise" : "bet") && options.min !== null && cents(target, options.min) && target <= options.max) {
      cost = target - row.bet;
      row.raised = true;
      this.high = target;
    } else if (action !== "check" || options.call) return null;
    row.action = action;
    row.balance -= cost;
    row.total += cost;
    row.bet += cost;
    this.last = { id, action, cost, target: row.bet };
    return this.advance(row);
  }
  settle(answer) {
    if (this.paid) return;
    this.paid = true;
    this.turn = null;
    if (this.skipped) {
      this.awards = [];
      return;
    }
    const distances = new Map();
    for (const r of this.rows) {
      if (r.guess !== null) {
        const diff = difference(r.guess, answer);
        r.distance = diff.value;
        distances.set(r.id, diff.key);
      }
      r.gain = 0;
      r.returned = 0;
    }
    this.awards = pots(this.rows);
    if (!this.awards.some(p => !p.refund)) this.awards.unshift({ amount: 0, eligible: this.live().map(r => r.id), refund: false });
    for (const pot of this.awards) {
      if (pot.refund) {
        const row = this.seat(pot.owner);
        row.balance += pot.amount;
        row.returned += pot.amount;
        continue;
      }
      const candidates = pot.eligible.length ? pot.eligible : this.live().map(r => r.id);
      const best = candidates.map(id => distances.get(id)).reduce((a,b) => a < b ? a : b);
      const winners = candidates.filter(id => distances.get(id) === best);
      const share = Math.floor(pot.amount / winners.length);
      pot.payouts = winners.map((id,i) => {
        const amount = share + Number(i < pot.amount % winners.length);
        const row = this.seat(id);
        row.balance += amount;
        row.gain += amount;
        row.winner = true;
        return { id, amount };
      });
    }
  }
}

module.exports = { Hand, cents, decimal, customQuestion, mixQuestions, pots };
