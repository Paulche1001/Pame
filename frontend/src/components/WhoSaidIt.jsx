import { useState } from "react";
import "./whoSaidIt.css";

function Answer({ state, send }) {
  const [text, setText] = useState("");
  if (state.ownAnswer) return <p role="status">Deine Antwort ist abgegeben.</p>;
  return (
    <form className="said-form" onSubmit={event => {
      event.preventDefault();
      if (text.trim()) send("who_answer", { value: text });
    }}>
      <label className="field">
        Deine Antwort
        <input type="text" value={text} onChange={event => setText(event.target.value)}
          autoComplete="off" maxLength={200} placeholder="Antwort eingeben …" />
      </label>
      <button className="btn btn-game" disabled={!text.trim()}>Abgeben</button>
    </form>
  );
}

function Vote({ state, send }) {
  if (state.isTarget) return <p role="status">Die anderen raten, was du geantwortet hast.</p>;
  if (state.voted) return <p role="status">Deine Stimme ist abgegeben.</p>;
  return (
    <div className="said-choices" role="group" aria-label="Antwort auswählen">
      {state.choices.map(({ id, text }) => (
        <button key={id} className="btn btn-secondary" onClick={() => send("who_vote", { value: id })}>
          {text}
        </button>
      ))}
    </div>
  );
}

function Results({ state, sipText, participantName }) {
  const { choices, right, wrong } = state;
  return (
    <>
      <ul className="said-choices">
        {choices.map(({ id, text, authors, correct }) => (
          <li key={id} data-correct={correct}>
            <strong>{text}</strong>
            <span>{authors.join(", ")}</span>
          </li>
        ))}
      </ul>
      <div className="said-results" role="status">
        <p>Richtig geraten <strong>{right.join(", ") || "Niemand"}</strong></p>
        <p>Falsch geraten <strong>{wrong.join(", ") || "Niemand"}</strong></p>
        {wrong.length > 0 && <p className="said-sips">
          {wrong.includes(participantName) ? "Du trinkst" : "Wer falsch lag, trinkt"} {sipText}.
        </p>}
      </div>
    </>
  );
}

export default function WhoSaidIt({ state, send, sipText, participantName }) {
  const { phase, target, submitted, total, passed, spectator, isTarget, voted, ownAnswer } = state;
  if (phase === "skipped") return <p className="drink-wait">Die Runde wurde übersprungen. Es braucht drei Antworten.</p>;
  const waiting = passed || spectator || isTarget || voted || ownAnswer;
  return (
    <section className="said-round">
      <h2>{state.question}</h2>
      {target && <p className="said-target">Was hat <strong>{target}</strong> geantwortet?</p>}
      {phase === "results" ? <Results state={state} sipText={sipText} participantName={participantName} /> : <>
        {passed ? <p>Du setzt aus.</p>
          : spectator ? <p>Du spielst ab der nächsten Runde mit.</p>
          : phase === "answer" ? <Answer state={state} send={send} />
          : <Vote state={state} send={send} />}
        <p className="muted" role="status">{submitted} von {total} abgegeben</p>
        {!waiting && <button className="btn btn-quiet" onClick={() => send("who_pass")}>Aussetzen</button>}
      </>}
    </section>
  );
}
