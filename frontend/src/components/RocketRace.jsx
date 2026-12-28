import { useEffect, useMemo, useState } from "react";
import "./rocketRace.css";

const colors = { Nova: "#ff71be", Orbit: "#6dbbff", Komet: "#69e49f", Blitz: "#ffe066" };
const sips = amount => amount + (amount === 1 ? " Schluck" : " Schlücke");

function Rocket({ name }) {
  return (
    <span className="rocket" style={{ "--rocket-color": colors[name] }} aria-hidden="true">
      <span className="rocket-fins" />
      <span className="rocket-nose" />
      <span className="rocket-flame" />
    </span>
  );
}

function Betting({ state, send }) {
  const { rockets, ownBet, submitted, total } = state;
  const [rocket, setRocket] = useState(null);
  const [stake, setStake] = useState(1);
  const locked = ownBet !== undefined;
  const selected = locked ? ownBet?.rocket : rocket;
  return (
    <section className="race-betting">
      <div className="race-choices" role="group" aria-label="Rakete auswählen">
        {rockets.map(name => (
          <button key={name} disabled={locked} aria-pressed={selected === name} style={{ "--rocket-color": colors[name] }}
            onClick={() => setRocket(name)}>
            <Rocket name={name} />
            {name}
          </button>
        ))}
      </div>
      {locked ? (
        <p role="status">{ownBet ? <>Deine Wette auf <strong>{ownBet.rocket}</strong> · {sips(ownBet.stake)}</> : "Du setzt aus."}</p>
      ) : <>
        <label className="race-stake">
          <span>Einsatz <strong>{sips(stake)}</strong></span>
          <input type="range" min="1" max="10" value={stake} aria-label="Einsatz" aria-valuetext={sips(stake)}
            onChange={event => setStake(Number(event.target.value))} />
        </label>
        <p>Bei Sieg verteilst du <strong>{sips(stake * 2)}</strong>.</p>
        <div className="race-actions">
          <button className="btn btn-game" disabled={!rocket} onClick={() => send("race_bet", { rocket, stake })}>Wette abgeben</button>
          <button className="btn btn-quiet" onClick={() => send("race_pass")}>Aussetzen</button>
        </div>
      </>}
      <p className="muted" role="status">{submitted} von {total} bereit</p>
    </section>
  );
}

function position(path, progress) {
  const segment = progress * (path.length - 1);
  const index = Math.min(Math.floor(segment), path.length - 2);
  return path[index] + (path[index + 1] - path[index]) * (segment - index);
}

function Track({ state }) {
  const { startAt, serverNow, durationMs, rockets, paths, ownBet, bets } = state;
  const totals = useMemo(() => {
    const amounts = Object.fromEntries(rockets.map(name => [name, 0]));
    for (const { rocket, stake } of bets) amounts[rocket] += stake;
    return amounts;
  }, [bets, rockets]);
  const [elapsed, setElapsed] = useState(serverNow - startAt);
  useEffect(() => {
    const start = performance.now() + startAt - serverNow;
    let frame;
    function tick(now) {
      const time = now - start;
      setElapsed(time);
      if (time < durationMs) frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [startAt, serverNow, durationMs]);
  const progress = Math.max(0, Math.min(1, elapsed / durationMs));
  return (
    <section className="race-track" data-flying={elapsed >= 0} aria-label="Rennstrecke">
      <div className="race-finish" />
      {rockets.map((name, index) => (
        <div className="race-lane" key={name} data-own={ownBet?.rocket === name} style={{ "--rocket-color": colors[name] }}>
          <div className="race-flight">
            <div className="race-position" style={{ bottom: `${position(paths[index], progress) * 100}%` }}>
              <Rocket name={name} />
            </div>
          </div>
          <strong>{name}</strong>
          <span className="race-total">{sips(totals[name])}</span>
        </div>
      ))}
      {elapsed < 0 && <strong className="race-count" role="timer">{Math.ceil(-elapsed / 1000)}</strong>}
    </section>
  );
}

function Results({ state }) {
  const { winner, bets, ownBet } = state;
  const orderedBets = [...bets].sort((a, b) => Number(b.rocket === winner) - Number(a.rocket === winner));
  return (
    <section className="race-results">
      <div className="race-winner" style={{ "--rocket-color": colors[winner] }}>
        <Rocket name={winner} />
        <h2>{winner} gewinnt!</h2>
      </div>
      <ul className="drink-ranking">
        {orderedBets.map(({ name, rocket, stake }) => {
          const own = name === ownBet?.name;
          const won = rocket === winner;
          return (
            <li key={name} data-own={own} data-won={won}>
              <span>{name}{own && " (du)"} · <strong style={{ color: colors[rocket] }}>{rocket}</strong></span>
              <strong>{won ? `${sips(stake * 2)} verteilen` : `${sips(stake)} trinken`}</strong>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default function RocketRace({ state, send }) {
  if (state.phase === "betting") return <Betting state={state} send={send} />;
  if (state.phase === "racing") return <Track state={state} />;
  if (state.phase === "results") return <Results state={state} />;
  return <p className="drink-wait">Alle setzen aus.</p>;
}
