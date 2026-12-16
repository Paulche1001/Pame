import { useCallback, useEffect, useState } from "react";
import DrawingCanvas from "./DrawingCanvas";
import Scoreboard from "./Scoreboard";
import { drawingDifficulties, drawingTime } from "../lib/montagsmaler";
import MontagsmalerPlay from "./MontagsmalerPlay";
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

  if (state.screen === "intro") return <div className="round-content pixel-intro montags-intro">
    <header><h3>So wird gespielt</h3><p className="muted">Zeichnen, raten und gemeinsam Punkte sammeln</p></header>
    <p>Ein Spieler zeichnet einen Begriff, während alle anderen versuchen, ihn zu erraten. Je schneller du richtig liegst, desto mehr Punkte bekommst du. Auch der Zeichner erhält Punkte für richtig erratene Begriffe.</p>
    <ol className="pixel-intro__rules">
      <li><strong>Wähle einen von drei Begriffen: leicht, mittel oder schwer.</strong> Du hast 15 Sekunden Zeit. Danach wird automatisch gewählt. Schwerere Begriffe bringen dem Zeichner mehr Punkte.</li>
      <li><strong>Zeichne, die anderen raten im Chat.</strong> Buchstabenhinweise helfen euch im Laufe der Zeit.</li>
      <li><strong>Alle zeichnen einmal pro Runde.</strong> Die Reihenfolge bleibt über alle Runden gleich. Die Spielleitung spielt mit.</li>
    </ol>
    <div className="montags-settings">
      <label className="field" htmlFor="montags-rounds">Rundenanzahl
        {isAdmin ? <select id="montags-rounds" value={state.rounds} onChange={event => emit("configure_montags", { rounds: Number(event.target.value) })}>{[1, 2, 3, 4, 5].map(round => <option key={round} value={round}>{round} {round === 1 ? "Runde" : "Runden"}</option>)}</select> : <strong>{state.rounds} {state.rounds === 1 ? "Runde" : "Runden"}</strong>}
      </label>
      <label className="field" htmlFor="montags-time">Zeichenzeit <strong>{drawingTime(state.drawSeconds)} Minuten</strong>
        {isAdmin && <input id="montags-time" aria-label="Zeichenzeit" type="range" min={20} max={300} step={10} value={state.drawSeconds} onChange={event => emit("configure_montags", { drawSeconds: Number(event.target.value) })} />}
      </label>
    </div>
    <p className="montags-summary">{state.activeCount} aktive Spieler × {state.rounds} {state.rounds === 1 ? "Runde" : "Runden"} = <strong>{state.totalDrawings} Zeichnungen</strong><br />Maximal <strong>{drawingTime(state.totalDrawings * state.drawSeconds)}</strong> reine Zeichenzeit (Minuten:Sekunden).</p>
    <div className="pixel-intro__points montags-points"><div><strong>3 / 2 / 1 Punkte</strong><span>Erster / Zweiter / alle weiteren richtigen Tipps, bei jeder Schwierigkeit</span></div><div><strong>0 bis 5 Punkte</strong><span>Für den Zeichner, je nach Schwierigkeit und richtigen Tipps</span></div></div>
    <details className="montags-scoring"><summary>Punkte für den Zeichner</summary><p>Niemand richtig: immer 0 Punkte. Sonst gilt für weniger als die Hälfte / mindestens die Hälfte / alle richtig:</p><ul><li>Leicht: 1 / 2 / 3 Punkte</li><li>Mittel: 2 / 3 / 4 Punkte</li><li>Schwer: 3 / 4 / 5 Punkte</li></ul><p>Der Zeichner zählt dabei nicht mit. Buchstabenhinweise richten sich nach Wortlänge und Zeichenzeit; bei bis zu drei Buchstaben wird keiner aufgedeckt.</p></details>
    {state.waitingForPlayers && <p role="status" className="notice">Mindestens zwei aktive Spieler einschließlich Spielleitung werden benötigt.</p>}
    {isAdmin ? <div className="pixel-intro__actions"><button className="btn btn-secondary" onClick={() => emit("lobby")}>Zur Spielauswahl</button><button className="btn btn-game" disabled={state.waitingForPlayers} onClick={() => emit("start_montags")}>Start</button></div> : <p className="pixel-intro__waiting" role="status">Der Spielleiter startet die Runde.</p>}
  </div>;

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
