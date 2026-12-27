import { useLayoutEffect, useRef, useState } from "react";
import { formatEstimate } from "../lib/estimate";
import "./estimateRound.css";

function position(value, { min, max }) {
  if (min === max) return 50;
  const span = max - min;
  const fraction = Number.isFinite(span)
    ? (value - min) / span
    : (value / 2 - min / 2) / (max / 2 - min / 2);
  return fraction * 100;
}

function NumberLine({ guesses, range, correctAnswer, unit }) {
  const track = useRef(null);
  const [width, setWidth] = useState(280);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(track.current);
    return () => observer.disconnect();
  }, []);

  // Stack nearby guesses in the same column so that even identical values stay visible.
  const columns = [];
  for (const guess of guesses) {
    const left = position(guess, range);
    const previous = columns.at(-1);
    if (previous && (left - previous.left) * width / 100 < 24) previous.values.push(guess);
    else columns.push({ left, values: [guess] });
  }
  const solved = correctAnswer !== null;
  return (
    <div className="estimate-line">
      <div className="estimate-track" ref={track} aria-label="Schätzungen auf dem Zahlenstrahl">
        {columns.map(({ left, values }) => (
          <span className="estimate-dots" key={left} style={{ left: left + "%" }}
            title={values.map(formatEstimate).join(" · ")}
            aria-label={values.map(formatEstimate).join(", ")}>
            {values.length > 3 && <b>{values.length}</b>}
            {values.slice(0, 3).map((_, index) => <i key={index} />)}
          </span>
        ))}
        {solved && <span className="estimate-marker" style={{ left: position(correctAnswer, range) + "%" }} />}
      </div>
      <div className="estimate-scale">
        <span>{formatEstimate(range.min)}</span>
        {unit && <span>{unit}</span>}
        <span>{formatEstimate(range.max)}</span>
      </div>
    </div>
  );
}

function Ranking({ results, playerId }) {
  const list = useRef(null);
  const [expanded, setExpanded] = useState(false);
  const [capacity, setCapacity] = useState(4);
  useLayoutEffect(() => {
    const panel = list.current;
    const update = () => {
      const row = panel.querySelector("li");
      if (!row) return;
      const gap = parseFloat(getComputedStyle(panel).rowGap);
      const available = panel.parentElement.clientHeight;
      setCapacity(Math.floor((available + gap) / (row.offsetHeight + gap)));
    };
    const observer = new ResizeObserver(update);
    observer.observe(panel.parentElement);
    update();
    return () => observer.disconnect();
  }, [results.length]);

  const compact = results.length > Math.max(4, capacity);
  const visible = compact && !expanded
    ? results.filter((entry, index) => index < 3 || entry.id === playerId)
    : results;
  const medals = ["", "🥇", "🥈", "🥉"];
  return (
    <section className="estimate-ranking" aria-label="Ergebnisse">
      <ul ref={list} className="estimate-rows" data-expanded={expanded}>
        {visible.map(({ id, name, rank, answer, points }) => (
          <li key={id} data-self={id === playerId}>
            <span className="estimate-rank" aria-label={`Platz ${rank}`}>{medals[rank] || rank + "."}</span>
            <div className="estimate-person">
              <strong>{name}{id === playerId && " (du)"}</strong>
              <span>{formatEstimate(answer)}</span>
            </div>
            <strong className="estimate-points">+{points} {points === 1 ? "Punkt" : "Punkte"}</strong>
          </li>
        ))}
      </ul>
      {compact && <button className="btn btn-quiet estimate-expand" aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}>
        {expanded ? "Weniger anzeigen" : `Alle ${results.length} Ergebnisse anzeigen`}
      </button>}
    </section>
  );
}

export default function EstimateRound({ state, playerId, children }) {
  const { question, questionNumber, totalQuestions, submittedCount, players, unit, revealPhase, correctAnswer } = state;
  const ranking = revealPhase === "ranking";
  return (
    <div className="estimate-round" data-phase={revealPhase || "question"}>
      <progress className="estimate-progress" aria-label="Fragenfortschritt" value={questionNumber} max={totalQuestions} />
      <h1 className="estimate-question">{question}</h1>
      {!revealPhase ? (
        <>
          <p className="estimate-status" role="status">{submittedCount} von {players.length} abgegeben</p>
          {children}
        </>
      ) : (
        <>
          <div className="estimate-solution" aria-live="polite">
            {correctAnswer === null ? <p>Die Schätzungen</p> : (
              <div className="estimate-answer">
                <span>Richtige Antwort:</span>
                <strong>{formatEstimate(correctAnswer)}{unit && " " + unit}</strong>
              </div>
            )}
          </div>
          <NumberLine guesses={state.guesses} range={state.range} correctAnswer={correctAnswer} unit={unit} />
          {ranking && <>
            {state.results.length > 0
              ? <Ranking results={state.results} playerId={playerId} />
              : <p className="estimate-status">Keine Schätzungen abgegeben.</p>}
            {!playerId && children}
          </>}
        </>
      )}
    </div>
  );
}
