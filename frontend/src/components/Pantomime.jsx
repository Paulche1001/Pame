import useDrinkCountdown from "../lib/useDrinkCountdown";
import "./pantomime.css";

function Countdown({ state }) {
  const seconds = useDrinkCountdown(state);
  return <strong className="pantomime-clock" role="timer" data-urgent={seconds <= 10}>{seconds} s</strong>;
}

export default function Pantomime({ state, send, sipText }) {
  const { phase, actor, selected, word, guessed, canSkip, canStart } = state;
  if (phase === "skipped") return <p className="drink-wait" role="status">Die Runde wurde übersprungen.</p>;
  if (phase === "result") {
    return (
      <section className="pantomime drink-result" role="status">
        <p>{guessed ? "Erraten!" : "Zeit abgelaufen!"}</p>
        <h2>{word}</h2>
        {guessed ? <p><strong>Der Sieger</strong> verteilt {sipText}.</p>
          : <p><strong>{actor}</strong> trinkt {sipText}.</p>}
      </section>
    );
  }

  return (
    <section className="pantomime">
      <p className="pantomime-actor"><strong>{actor}</strong> spielt vor</p>
      {selected && <div>
        <p className="muted">Dein Begriff</p>
        <h2>{word}</h2>
      </div>}
      {phase === "ready" && <>
        <p className="muted">{selected ? "Spiele ohne Worte oder Geräusche." : "Ruft eure Vermutungen in den Raum!"}</p>
        {selected ? <button className="btn btn-game" disabled={!canStart} onClick={() => send("pantomime_start")}>Start</button>
          : <p className="muted">Warten auf den Start …</p>}
      </>}
      {phase === "playing" && <>
        <Countdown state={state} />
        {selected ? <button className="btn btn-game" onClick={() => send("pantomime_guessed")}>Erraten</button>
          : <p className="muted">Ruft eure Vermutungen in den Raum!</p>}
      </>}
      {canSkip && <button className="btn btn-quiet" onClick={() => send("pantomime_skip")}>Aussetzen</button>}
    </section>
  );
}
