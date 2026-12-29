import { Fragment, useEffect, useRef, useState } from "react";
import { formatEstimate } from "../lib/estimate";

function Stopwatch({ elapsedMs }) {
  const [elapsed, setElapsed] = useState(elapsedMs);
  useEffect(() => {
    const start = performance.now() - elapsedMs;
    const tick = () => setElapsed(performance.now() - start);
    tick();
    const timer = setInterval(tick, 100);
    return () => clearInterval(timer);
  }, [elapsedMs]);
  return <strong className="drink-stopwatch" role="timer">{(elapsed / 1000).toFixed(1).replace(".", ",")} s</strong>;
}

function NumberEntry({ label, unit, onSubmit }) {
  const [value, setValue] = useState("");
  const valid = value !== "" && Number.isFinite(Number(value)) && Number(value) >= 0;
  return (
    <form className="drink-estimate" onSubmit={event => {
      event.preventDefault();
      if (valid) onSubmit(Number(value));
    }}>
      <label className="field">{label}
        <span className="drink-number">
          <input type="number" inputMode="decimal" min="0" max={unit === "%" ? 100 : undefined} step="any" value={value}
            onChange={event => setValue(event.target.value)} />
          <span>{unit}</span>
        </span>
      </label>
      <button className="btn btn-game" disabled={!valid}>Absenden</button>
    </form>
  );
}

function LiveQuestion({ state }) {
  if (!state.questionParts) return state.question;
  return state.questionParts.map((text, index) => (
    <Fragment key={index}>{index > 0 && <strong>{state.actor}</strong>}{text}</Fragment>
  ));
}

function LiveResults({ state }) {
  return (
    <>
      <div className="drink-result" role="status">
        <p><LiveQuestion state={state} /></p>
        <p className="drink-result__answer">{formatEstimate(state.actual)} {state.unit}</p>
      </div>
      <ol className="drink-ranking live-ranking">
        {state.ranking.map(({ id, name, estimate }) => (
          <li key={id}>
            <strong>{name}</strong>
            <span>{formatEstimate(estimate)}</span>
          </li>
        ))}
      </ol>
    </>
  );
}

function AbortTask({ send, sipText }) {
  const dialog = useRef(null);
  const close = () => dialog.current.close();
  return (
    <>
      <button className="btn btn-quiet" aria-haspopup="dialog" onClick={() => dialog.current.showModal()}>
        Aufgabe abbrechen
      </button>
      <dialog ref={dialog} className="settings-dialog live-abort-dialog" aria-labelledby="abort-title"
        aria-describedby="abort-hint" onClick={event => { if (event.target === event.currentTarget) close(); }}>
        <div className="stack">
          <h2 id="abort-title">Aufgabe abbrechen?</h2>
          <p id="abort-hint">Wenn du abbrichst, trinkst du <strong>{sipText}</strong>.</p>
          <div className="live-abort-actions">
            <button className="btn btn-game" onClick={close}>Weiterspielen</button>
            <button className="btn btn-danger" onClick={() => {
              close();
              send("abort_live");
            }}>Jetzt abbrechen</button>
          </div>
        </div>
      </dialog>
    </>
  );
}

export default function LiveEstimate({ state, send, sipText }) {
  const { phase, isActor, actor, unit, type, task, submitted, total, ownEstimate } = state;
  if (phase === "aborted") {
    return <p className="drink-result" role="status">Aufgabe abgebrochen. <strong>{actor}</strong> trinkt {sipText}.</p>;
  }
  if (phase === "results") return <LiveResults state={state} />;
  if (isActor) {
    return (
      <div className="drink-actor">
        <h2>{phase === "estimate" ? "Mach dich bereit!" : task}</h2>
        {phase === "perform" && (type === "timer" ? <>
          <Stopwatch elapsedMs={state.elapsedMs} />
          <button className="btn btn-game" onClick={() => send("finish_live")}>Fertig</button>
        </> : <NumberEntry label="Dein Ergebnis" unit={unit} onSubmit={value => send("submit_live", { value })} />)}
        <AbortTask send={send} sipText={sipText} />
      </div>
    );
  }
  if (phase === "perform") return <p className="drink-wait" role="status"><strong>{actor}</strong> führt die Aufgabe aus …</p>;
  return (
    <>
      <h2 className="question-text"><LiveQuestion state={state} /></h2>
      <p className="drink-progress" role="status">{submitted} von {total} abgegeben</p>
      {state.spectator ? <p className="muted">Du spielst ab der nächsten Runde mit.</p>
        : ownEstimate !== null ? <p className="drink-wait">Dein Tipp ist dabei. Warte auf <strong>{actor}</strong>.</p>
        : <NumberEntry label="Deine Schätzung" unit={unit} onSubmit={value => send("live_estimate", { value })} />}
    </>
  );
}
