import Scoreboard from "./Scoreboard";
import { display, euro, status } from "../lib/quizpoker";

export function Standings({ state, children }) {
  return <Scoreboard title={state.screen === "end" ? "Quizpoker · Endstand" : "Zwischenstand"}
    players={state.seats.map(p => ({ ...p, name: p.name + (p.id === state.viewer ? " (du)" : ""), points: p.balance }))}
    renderScore={p => {
      const change = p.balance - state.config.credit;
      return <div className="qp-score" data-mine={p.id === state.viewer}><strong>{euro(p.balance)}</strong>
        <span className={change < 0 ? "qp-minus" : change ? "qp-plus" : "muted"}>{change > 0 && "+"}{euro(change)}</span>
        <small>{p.wins} {p.wins === 1 ? "Frage gewonnen" : "Fragen gewonnen"}</small></div>;
    }}>{children}</Scoreboard>;
}

export default function Results({ state }) {
  const { question, seats, revealOrder, hiddenWinner } = state;
  const done = state.screen === "results";
  const rows = revealOrder.map(id => seats.find(p => p.id === id));
  const values = rows.map(r => Number(r.guess));
  if (done) values.push(Number(question.answer));
  const min = Math.min(...values), max = Math.max(...values);
  const position = value => min === max ? 50 : 100 * ((Number(value) - min) / (max - min));
  const lanes = [];
  const points = rows.map((row,i) => {
    const x = position(row.guess);
    const mine = row.id === state.viewer;
    if (mine) return { row, x, mine, i };
    let lane = 0;
    while (lanes[lane]?.some(other => Math.abs(other - x) < 16)) lane++;
    (lanes[lane] ||= []).push(x);
    return { row, x, mine, i, lane };
  });
  // Keep the labelled point above all other lanes, even for exact ties.
  const height = 16 + lanes.length * 31 + (points.some(p => p.mine) ? 58 : 0);
  const winners = seats.filter(p => p.winner);
  return <section className="qp-results">
    {done && <div className="qp-answer"><p>Richtige Antwort</p><h2>{display(question.answer)} {question.unit}</h2>
      {winners.map(p => <p key={p.id} className="qp-plus"><strong>{p.name} gewinnt {euro(p.gain)}</strong></p>)}</div>}
    {!!rows.length && <div className="qp-axis" aria-hidden="true" style={{ height }}>
      {done && <i style={{ left: position(question.answer) + "%" }} />}
      {points.map(({ row, x, mine, i, lane }) => <span key={row.id} data-mine={mine} data-folded={row.folded} data-win={!!row.winner}
        style={{ left: x + "%", bottom: 10 + (lane ?? lanes.length)*31, "--dot": "hsl(" + (i*137 % 360) + " 75% 78%)" }}>
        {i+1}{mine && <b>Du</b>}
      </span>)}
    </div>}
    {hiddenWinner && <p>{seats.find(p => p.id === hiddenWinner)?.name} hält die Schätzung geheim.</p>}
    <ol>{rows.map((r,i) => <li className="qp-row" key={r.id} data-mine={r.id === state.viewer} data-folded={r.folded} data-win={!!r.winner}>
      <div><strong>{i+1}. {r.name}{r.id === state.viewer && " (du)"}</strong><small>{status(r,state)}</small><small>Einsatz {euro(r.total)}</small></div>
      <div><strong>{display(r.guess)} {question.unit}</strong>
        {done && <><small>Abweichung {display(r.distance)} {question.unit}</small><small>Gewinn {euro(r.gain)}</small></>}</div>
    </li>)}</ol>
    {done && state.pots.map((pot,i) => <p key={i} className="qp-breakdown">
      {pot.refund ? "Zurück an " + seats.find(p => p.id === pot.owner).name + " · " + euro(pot.amount) :
        <>{i === 0 ? "Hauptpot" : "Nebenpot " + i} · {pot.payouts.map(p => seats.find(s => s.id === p.id).name + " " + euro(p.amount)).join(" · ")}</>}
    </p>)}
  </section>;
}
