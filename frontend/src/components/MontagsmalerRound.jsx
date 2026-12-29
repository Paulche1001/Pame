import { useCallback, useEffect, useState } from "react";
import DrawingCanvas from "./DrawingCanvas";
import Scoreboard from "./Scoreboard";
import { drawingDifficulties, drawingTime } from "../lib/montagsmaler";
import MontagsmalerPlay from "./MontagsmalerPlay";
import MontagsmalerIntro from "./MontagsmalerIntro";
import MontagsDifficulty from "./MontagsDifficulty";

export default function MontagsmalerRound({ gameState: state, socket, isAdmin = false }) {
  const [seconds, setSeconds] = useState(() => Math.ceil((state.remainingMs || 0) / 1000));
  const emit = useCallback((action, data = {}) => socket.emit(isAdmin ? "admin_action" : "player_action", { ...data, action, sessionId: state.sessionId, drawingId: state.drawingId }), [socket, isAdmin, state.sessionId, state.drawingId]);

  useEffect(() => {
    const received = performance.now();
    const initial = state.deadline === null ? state.remainingMs : Math.max(0, state.deadline - state.serverNow);
    const tick = () => setSeconds(Math.max(0, Math.ceil((initial - (state.deadline === null ? 0 : performance.now() - received)) / 1000)));
    tick();
    if (state.deadline === null) return;
    const timer = setInterval(tick, 200);
    return () => clearInterval(timer);
  }, [state.deadline, state.remainingMs, state.serverNow]);
  const leave = () => { if (window.confirm("Willst du das Spiel wirklich verlassen?")) emit("lobby"); };

  if (state.screen === "intro") return <MontagsmalerIntro state={state} socket={socket} isAdmin={isAdmin} emit={emit} />;

  if (state.screen === "selection") return <div className="round-content montags-selection">
    <div className="montags-status"><p>{state.isDrawer ? "Wähle deinen Begriff" : `${state.drawer?.name} wählt gerade einen Begriff aus …`}</p><strong className={seconds <= 10 ? "montags-countdown montags-countdown--urgent" : "montags-countdown"}>{drawingTime(seconds)}</strong></div>
    {state.paused && <p className="notice" role="status">{state.waitingForPlayers ? "Warten auf mindestens zwei aktive Spieler …" : "Der Zeichner verbindet sich erneut …"}</p>}
    {state.isDrawer && <div className="montags-choices">{state.choices.map(choice => <button key={choice.id} className="btn btn-secondary montags-choice" data-difficulty={choice.difficulty} disabled={state.paused} onClick={() => emit("choose_word", { wordId: choice.id })}><strong>{choice.word}</strong><span className="montags-choice-meta"><MontagsDifficulty difficulty={choice.difficulty} /> · bis zu {drawingDifficulties[choice.difficulty].maxPoints} Punkte</span></button>)}</div>}
    {isAdmin && <button className="btn btn-quiet" onClick={leave}>Verlassen</button>}
  </div>;

  if (state.screen === "results") return <div className="round-content montags-results">
    <header><p className="eyebrow">{state.reason}</p><h3>{state.word || "Zug übersprungen"}</h3><p className="muted montags-result-meta"><MontagsDifficulty difficulty={state.difficulty} /> Gezeichnet von {state.drawer?.name}</p><p>{state.correct.length} von {state.guesserCount} {state.guesserCount === 1 ? "Spieler hat" : "Spielern haben"} richtig geraten.</p><p className="montags-success">+{state.drawerPoints} {state.drawerPoints === 1 ? "Punkt" : "Punkte"} für {state.drawer?.name}</p></header>
    <div className="montags-result-canvas"><DrawingCanvas drawing={state.drawing} socket={socket} enabled={false} /></div>
    <section><h3>Richtig geraten</h3>{state.correct.length ? <ol className="answer-list">{state.correct.map(player => <li key={player.id}><span>{player.rank}. {player.name}</span><strong>+{player.points} {player.points === 1 ? "Punkt" : "Punkte"}</strong></li>)}</ol> : <p className="muted">Diesmal hat niemand den Begriff erraten.</p>}</section>
    <Scoreboard players={state.players} title="Zwischenstand" />
    {state.finalDrawing ? (isAdmin ? <button className="btn btn-game" onClick={() => emit("finish_montags")}>Zur Siegerehrung</button> : <p className="muted" role="status">Die Spielleitung öffnet die Siegerehrung.</p>) : <div className="stack"><p>Nächster Zeichner: <strong>{state.nextDrawer?.name}</strong></p>{state.waitingForPlayers && <p role="status" className="notice">Warten auf mindestens zwei aktive Spieler …</p>}{state.canContinue ? <button className="btn btn-game" onClick={() => emit("continue_montags")}>Weiter</button> : <p role="status" className="muted">Warten auf {state.nextDrawer?.name} …{state.nextDrawer?.connected === false ? " Verbindung wird wiederhergestellt." : ""}</p>}</div>}
    {isAdmin && <button className="btn btn-quiet" onClick={leave}>Verlassen</button>}
  </div>;

  return <MontagsmalerPlay key={state.drawingId} state={state} socket={socket} isAdmin={isAdmin} seconds={seconds} onAction={emit} onLeave={leave} />;
}
