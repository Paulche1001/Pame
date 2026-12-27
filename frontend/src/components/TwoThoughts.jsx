import { useEffect, useState } from "react";
import "./twoThoughts.css";

function Countdown({ deadline, serverNow }) {
  const [seconds, setSeconds] = useState(() => Math.ceil((deadline - serverNow) / 1000));
  useEffect(() => {
    const end = performance.now() + deadline - serverNow;
    const tick = () => setSeconds(Math.max(0, Math.ceil((end - performance.now()) / 1000)));
    tick();
    const timer = setInterval(tick, 50);
    return () => clearInterval(timer);
  }, [deadline, serverNow]);
  return <strong className="thoughts-count" role={seconds ? "timer" : "status"} key={seconds}>{seconds || "Jetzt antworten!"}</strong>;
}

export default function TwoThoughts({ state, participantName, admin, send, sipText }) {
  const { names, category, phase, selected } = state;
  return (
    <section className="thoughts">
      <div className="thoughts-players">
        {names.map(name => <strong key={name} data-self={name === participantName}>{name}</strong>)}
      </div>
      <h2>{category}</h2>
      {phase === "countdown" && <>
        <Countdown deadline={state.deadline} serverNow={state.serverNow} />
        <p className="muted">{selected ? "Überlegt euch eine Antwort." : "Die beiden überlegen sich eine Antwort."}</p>
      </>}
      {phase === "answer" && <>
        <strong className="thoughts-count" role="status">Jetzt antworten!</strong>
        {admin ? (
          <div className="thoughts-actions">
            <button className="btn btn-success" onClick={() => send("evaluate_pair", { same: true })}>Gleiche Antwort</button>
            <button className="btn btn-secondary" onClick={() => send("evaluate_pair", { same: false })}>Unterschiedliche Antworten</button>
          </div>
        ) : <p className="muted">{selected ? "Sagt eure Antwort gleichzeitig!" : "Die Spielleitung wertet aus."}</p>}
      </>}
      {phase === "same" && <p className="thoughts-result" role="status">Gleiche Antwort!</p>}
      {phase === "different" && <p className="thoughts-result" role="status">Unterschiedliche Antworten! Beide trinken jeweils {sipText}.</p>}
      {phase === "cancelled" && <p role="status">Die Runde wurde abgebrochen, weil jemand den Raum verlassen hat.</p>}
    </section>
  );
}
