import { useCallback, useEffect, useState } from "react";
import DrinkingRound from "./DrinkingRound";
import MontagsmalerPlay from "./MontagsmalerPlay";
import LiveEstimate from "./LiveEstimate";
import TwoThoughts from "./TwoThoughts";
import DiceRound from "./DiceRound";
import RocketRace from "./RocketRace";
import WhoSaidIt from "./WhoSaidIt";
import "./drinkingGame.css";

const miniTitles = {
  drawing: "Montagsmaler", live: "Live-Schätzfragen", "2d1g": "2 Dumme, 1 Gedanke",
  rocketRace: "Rocket Race", whoSaidIt: "Wer hat’s gesagt?",
};

function RuleNotice({ notice, admin, send }) {
  return (
    <section className="round-content drink-notice">
      <div role="status">
        <p className="eyebrow">{notice.type === "start" ? "Neue Regel" : "Regel aufgehoben"}</p>
        <h1>{notice.title}</h1>
        {notice.description && <p>{notice.description}</p>}
      </div>
      {admin ? <button className="btn btn-game" onClick={() => send("continue_rule")}>Weiter</button>
        : <p className="muted">Warten auf die Spielleitung …</p>}
    </section>
  );
}

function ActiveRule({ rule }) {
  return (
    <details className="drink-rule">
      <summary>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 3h14v18H5zM9 8h6M9 12h6M9 16h3" />
        </svg>
        {rule.title}
      </summary>
      <p>{rule.description}</p>
    </details>
  );
}

function SipAward({ winners, sipText }) {
  if (!winners?.length) return null;
  return (
    <p className="drink-award">
      <strong>{winners.join(", ")}</strong> {winners.length === 1 ? "darf" : "dürfen gemeinsam"} {sipText} verteilen.
    </p>
  );
}

function DrinkingDrawing({ state, send, socket, rule, onLeave }) {
  const [seconds, setSeconds] = useState(() => Math.ceil(state.remainingMs / 1000));
  useEffect(() => {
    const initial = Math.max(0, state.deadline - state.serverNow);
    const started = performance.now();
    const update = () => setSeconds(Math.max(0, Math.ceil((initial - (performance.now() - started)) / 1000)));
    update();
    const timer = setInterval(update, 200);
    return () => clearInterval(timer);
  }, [state.deadline, state.serverNow]);
  const onAction = useCallback((action, data) => {
    send(action, { ...data, sessionId: state.sessionId, drawingId: state.drawingId });
  }, [send, state.sessionId, state.drawingId]);

  return <MontagsmalerPlay state={state} socket={socket} seconds={seconds} onAction={onAction}
    isAdmin={!!onLeave} onLeave={onLeave} mini rule={rule} />;
}

export default function DrinkingGame({ gameState, socket, participantName, admin = false }) {
  const { mini, questKind, roundId, sips, playerEstimates } = gameState;
  const [answer, setAnswer] = useState(() => playerEstimates?.[participantName] ?? "");
  const submitted = Object.hasOwn(playerEstimates || {}, participantName);
  const send = useCallback((action, data) => {
    socket.emit(admin ? "admin_action" : "player_action", { ...data, action, roundId });
  }, [socket, admin, roundId]);
  const leave = admin ? () => {
    if (window.confirm("Willst du das Spiel wirklich verlassen?")) send("lobby");
  } : undefined;
  const next = () => send("next_question");
  const rule = gameState.rule && <ActiveRule rule={gameState.rule} />;
  const sipText = sips + (sips === 1 ? " Schluck" : " Schlücke");

  if (gameState.ruleNotice) return <RuleNotice notice={gameState.ruleNotice} admin={admin} send={send} />;
  if (questKind === "drawing" && !gameState.voted) {
    return <DrinkingDrawing state={mini} send={send} socket={socket} rule={rule} onLeave={leave} />;
  }

  return (
    <div className={mini ? "round-content drink-round drink-mini" : "round-content drink-round"}>
      {rule}
      <div className="drink-body">
        {questKind === "neverEver" ? (
          <section className="drink-never-ever">
            <h1>Ich hab noch nie …</h1>
            <p className="drink-statement">{gameState.taskName}</p>
            <p className="muted">Wer das schon gemacht hat, trinkt {sipText}.</p>
          </section>
        ) : (
          <h1 className="question-text drink-heading">
            {questKind === "dice" ? <><strong>{mini.actor}</strong> würfelt!</> : mini ? miniTitles[questKind] : gameState.taskParts?.map((part, index) =>
              typeof part === "string" ? part : <strong key={index}>{part.name}</strong>
            ) ?? gameState.taskName}
          </h1>
        )}
        {!mini ? (
          <DrinkingRound gameState={gameState} participantName={participantName}
            answer={answer} submitted={submitted} onAnswerChange={setAnswer}
            onSubmit={() => send("schaetz_wert", { value: Number(answer) })}
            onSelect={value => send("select_player", { value })}
            onReveal={admin ? () => send("reveal_question") : undefined} onNext={next} />
        ) : <>
          {questKind === "drawing" ? (
            <div className="drink-result" role="status">
              <p>{mini.reason}</p>
              <p className="drink-result__answer">{mini.word}</p>
              {mini.winner ? <SipAward winners={[mini.winner]} sipText={sipText} /> : <p><strong>{mini.drawer.name}</strong> trinkt {sipText}.</p>}
            </div>
          ) : questKind === "2d1g" ? (
            <TwoThoughts state={mini} participantName={participantName} admin={admin} send={send} sipText={sipText} />
          ) : questKind === "dice" ? (
            <DiceRound state={mini} admin={admin} send={send} sipText={sipText} onNext={next} />
          ) : questKind === "rocketRace" ? (
            <RocketRace state={mini} send={send} />
          ) : questKind === "whoSaidIt" ? (
            <WhoSaidIt state={mini} send={send} sipText={sipText} participantName={participantName} />
          ) : <LiveEstimate state={mini} send={send} sipText={sipText} />}
          {questKind === "live" && <SipAward winners={mini.winners} sipText={sipText} />}
          {questKind === "2d1g" && mini.phase === "same" && <SipAward winners={mini.names} sipText={sipText} />}
          {admin && gameState.voted && questKind !== "dice" && <footer className="drink-actions">
            <button className="btn btn-game" onClick={next}>Nächste Aufgabe</button>
          </footer>}
        </>}
      </div>
      {leave && <button className="btn btn-quiet drink-leave" onClick={leave}>Verlassen</button>}
    </div>
  );
}
