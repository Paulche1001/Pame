import { useEffect, useRef, useState } from "react";
import WhatIsIntro from "../components/WhatIsIntro";
import "./whatIs.css";

function PhaseControls({ state, timer, socket, toggleLeaderboard }) {
  const { screen, submittedCount, voteCount, participantCount, revealedAnswers, answers } = state;
  const writing = screen === "fake";
  const voting = screen === "select";
  const progress = writing ? submittedCount : voting ? voteCount : Object.keys(revealedAnswers).length;
  const total = writing || voting ? participantCount : Object.keys(answers).length;
  const label = writing ? "abgegeben" : voting ? "abgestimmt" : "aufgedeckt";
  return (
    <div className="whatis-toolbar">
      <span role="status">{progress}/{total} {label}</span>
      {timer != null && <strong role="timer">{timer} s</strong>}
      {toggleLeaderboard && <>
        {(writing || voting) && (timer == null
          ? <button className="btn btn-quiet" onClick={() => socket.emit("admin_start_timer", 5)}>Timer starten</button>
          : <button className="btn btn-quiet" onClick={() => socket.emit("admin_stop_timer")}>Timer stoppen</button>)}
        <button className="btn btn-quiet icon-button" aria-label="Rangliste" title="Rangliste" aria-haspopup="dialog"
          onClick={() => toggleLeaderboard(true)}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
            strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M7 3h10v5c0 4-2 7-5 7s-5-3-5-7V3Zm0 2H3v2a5 5 0 0 0 5 5m9-7h4v2a5 5 0 0 1-5 5m-6 3v4m-4 2h8m-6-2h4" />
          </svg>
        </button>
      </>}
    </div>
  );
}

function BluffForm({ send, submitted }) {
  const [input, setInput] = useState("");
  if (submitted) return <p className="whatis-confirmation" role="status">✓ Dein Bluff ist abgegeben.</p>;
  return (
    <form className="whatis-form" onSubmit={event => {
      event.preventDefault();
      if (input.trim()) send("submit_fake", { value: input });
    }}>
      <input aria-label="Deine Antwort" placeholder="Dein Bluff …" enterKeyHint="send" autoComplete="off"
        maxLength={1000} value={input} onChange={event => setInput(event.target.value)} />
      <button type="submit" className="btn btn-game" disabled={!input.trim()}>Bluff abgeben</button>
    </form>
  );
}

function AnswerCard({ state, id, answer, playerId, send }) {
  const voting = state.screen === "select";
  const revealable = state.screen === "reveal" && state.nextRevealId === id;
  const revealed = state.revealedAnswers[id];
  const correct = state.correctAnswerId === id;
  const own = state.ownBluffId === id;
  const picked = state.votes[playerId] === id;
  const className = "answer-option" + (correct ? " answer-option--correct" : "");
  const content = <>
    <span className="whatis-answer">{answer.answer}</span>
    {!revealed && (own || picked || revealable) && <span className="whatis-tags">
      {own && <span>Dein Bluff</span>}
      {picked && <span>Dein Tipp</span>}
      {revealable && <strong>Aufdecken</strong>}
    </span>}
    {revealed && <span className="whatis-revealed">
      <strong>{correct ? "✓ Richtige Antwort" : "von " + answer.name}</strong>
      {own && <span className="whatis-tag">Dein Bluff</span>}
      {picked && <span className="whatis-tag">Dein Tipp</span>}
      {own && <strong className="whatis-points">+{state.bluffPoints} {state.bluffPoints === 1 ? "Punkt" : "Punkte"}</strong>}
      <span className="whatis-voters">{answer.voters.length ? "Gewählt von " + answer.voters.join(", ") : "Keine Stimmen"}</span>
    </span>}
  </>;
  if (voting) return (
    <button className={className} aria-pressed={picked} onClick={() => send("select_answer", { value: id })}>
      {content}
    </button>
  );
  if (revealable) return (
    <button className={className} data-picked={picked} aria-label={"Aufdecken: " + answer.answer}
      onClick={() => send("reveal_answer", { answerId: id })}>{content}</button>
  );
  return <div className={className} data-picked={picked} data-revealed={revealed}>{content}</div>;
}

function PersonalScore({ score }) {
  const total = score.correct + score.bluff;
  return (
    <div className="whatis-score" role="status">
      <strong>+{total} {total === 1 ? "Punkt" : "Punkte"}</strong>
      <p>{score.correct} für die richtige Antwort · {score.bluff} für deinen Bluff</p>
    </div>
  );
}

function HostActions({ state, send }) {
  const { screen, ownBluffId, canCloseVoting } = state;
  return (
    <footer className="whatis-footer">
      {screen === "fake" && <button className={ownBluffId ? "btn btn-game" : "btn btn-secondary"}
        onClick={() => send("reveal")}>Abstimmung starten</button>}
      {screen === "select" && <button className="btn btn-game" disabled={!canCloseVoting}
        onClick={() => send("close_voting")}>Abstimmung beenden</button>}
      {screen === "results" && <button className="btn btn-game" onClick={() => send("next")}>Nächste Frage</button>}
      <button className="btn btn-quiet" onClick={() => {
        if (window.confirm("Willst du das Spiel wirklich verlassen?")) send("lobby");
      }}>Verlassen</button>
    </footer>
  );
}

export default function WhatIsPlayer({ gameState, socket, playerId, timer, isAdmin = false, toggleLeaderboard }) {
  const areaRef = useRef(null);
  const { screen, question, answers, ownBluffId, roundId, nextRevealId, score } = gameState ?? {};
  const writing = screen === "fake";
  const typing = writing && !ownBluffId;
  useEffect(() => {
    const area = areaRef.current;
    const viewport = window.visualViewport;
    if (!typing || !viewport || !area) return;
    let fullHeight = window.innerHeight;
    let keyboardOpen = false;
    const update = () => {
      if (!area.contains(document.activeElement) && !keyboardOpen) fullHeight = window.innerHeight;
      keyboardOpen = viewport.scale < 1.1 && viewport.height < fullHeight - 100
        && (area.contains(document.activeElement) || keyboardOpen);
      area.dataset.keyboard = String(keyboardOpen);
      if (keyboardOpen) {
        area.style.setProperty("--keyboard-height", viewport.height + "px");
        area.style.setProperty("--keyboard-top", viewport.offsetTop + "px");
      }
    };
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    area.addEventListener("focusin", update);
    area.addEventListener("focusout", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
      area.removeEventListener("focusin", update);
      area.removeEventListener("focusout", update);
      delete area.dataset.keyboard;
    };
  }, [typing]);

  useEffect(() => {
    if (nextRevealId || screen === "results") {
      const target = screen === "results" ? ".answer-option--correct" : ".answer-option[aria-label]";
      areaRef.current?.querySelector(target)?.scrollIntoView({ block: "nearest" });
    }
  }, [nextRevealId, screen]);

  if (!gameState) return <p>Warte …</p>;
  if (screen === "intro") return <WhatIsIntro totalQuestions={gameState.totalQuestions} socket={socket} isAdmin={isAdmin} />;
  const send = (action, data) => socket.emit(isAdmin ? "admin_action" : "player_action", { action, roundId, ...data });
  const instruction = writing ? "Erfinde eine überzeugende Antwort" : screen === "select" ? "Welche Antwort ist richtig?" : "Auflösung";
  return (
    <div className="round-content whatis-round" ref={areaRef} data-phase={screen}>
      <PhaseControls state={gameState} timer={timer} socket={socket} toggleLeaderboard={toggleLeaderboard} />
      <div className="whatis-scroll">
        <section className="whatis-content" key={screen === "results" ? "reveal" : screen}>
          <div className="whatis-prompt">
            <p className="muted">{instruction}</p>
            <h1>{question}</h1>
          </div>
          {writing ? <BluffForm send={send} submitted={!!ownBluffId} /> : (
            <div className="whatis-answers">
              {Object.entries(answers).map(([id, answer]) => (
                <AnswerCard key={id} state={gameState} id={id} answer={answer} playerId={playerId} send={send} />
              ))}
            </div>
          )}
        </section>
      </div>
      {score && <PersonalScore score={score} />}
      {isAdmin && <HostActions state={gameState} send={send} />}
    </div>
  );
}
