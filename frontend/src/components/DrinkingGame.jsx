import { useCallback, useEffect, useState } from "react";
import DrinkingRound from "./DrinkingRound";
import MontagsmalerPlay from "./MontagsmalerPlay";
import LiveEstimate from "./LiveEstimate";
import TwoThoughts from "./TwoThoughts";
import "./drinkingGame.css";

const miniTitles = { drawing: "Montagsmaler", live: "Live-Schätzfragen", "2d1g": "2 Dumme, 1 Gedanke" };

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

function Distribution({ distribution, sips, send, admin }) {
  if (!distribution) return null;
  const { winners, recipients, canGive, assignments, remaining, version, skipped } = distribution;
  const sipText = sips === 1 ? "1 Schluck" : sips + " Schlücke";
  const shared = winners.length > 1;
  return (
    <section className="drink-distribution">
      <p><strong>{winners.join(", ")}</strong> {shared ? "teilen sich" : "darf"} {sipText} {shared ? "zum Verteilen." : "verteilen."}</p>
      {assignments.length > 0 && <ul className="drink-ranking">
        {assignments.map(({ name, count }) => <li key={name}><span>{name}</span><strong>{count} {count === 1 ? "Schluck" : "Schlücke"}</strong></li>)}
      </ul>}
      {remaining > 0 && <p className="muted" role="status">Noch {remaining} {remaining === 1 ? "Schluck" : "Schlücke"} zu verteilen.</p>}
      {skipped && <p className="muted" role="status">{assignments.length ? "Restliche Verteilung übersprungen." : "Verteilung übersprungen."}</p>}
      {canGive && remaining > 0 && (
        <div className="drink-recipients">
          {recipients.map(({ id, name }) => (
            <button key={id} className="btn btn-secondary" onClick={() => send("give_sip", { targetId: id, version })}>
              {name} +1
            </button>
          ))}
        </div>
      )}
      {(admin || canGive) && remaining > 0 && (
        <button className="btn btn-quiet" onClick={() => send("skip_sips", { version })}>Verteilung überspringen</button>
      )}
    </section>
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
  const { mini, questKind, roundId, sips, distribution, playerEstimates } = gameState;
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
        <h1 className="question-text drink-heading">
          {mini ? miniTitles[questKind] : gameState.taskParts?.map((part, index) =>
            typeof part === "string" ? part : <strong key={index}>{part.name}</strong>
          ) ?? gameState.taskName}
        </h1>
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
              {!distribution && <p><strong>{mini.drawer.name}</strong> trinkt {sipText}.</p>}
            </div>
          ) : questKind === "2d1g" ? (
            <TwoThoughts state={mini} participantName={participantName} admin={admin} send={send} sipText={sipText} />
          ) : <LiveEstimate state={mini} send={send} sipText={sipText} />}
          <Distribution distribution={distribution} sips={sips} send={send} admin={admin} />
          {admin && gameState.voted && !distribution?.remaining && <footer className="drink-actions">
            <button className="btn btn-game" onClick={next}>Nächste Aufgabe</button>
          </footer>}
        </>}
      </div>
      {leave && <button className="btn btn-quiet drink-leave" onClick={leave}>Verlassen</button>}
    </div>
  );
}
