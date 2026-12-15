import { useCallback, useEffect, useRef, useState } from "react";
import DrawingCanvas from "./DrawingCanvas";
import Scoreboard from "./Scoreboard";
import { brushWidths, drawingColors, drawingTime } from "../lib/montagsmaler";

function ToolIcon({ type }) {
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {type === "pen" && <><path d="m4 16 12-12 4 4L8 20H4Z" /><path d="m13 7 4 4" /></>}
    {type === "eraser" && <><path d="m4 13 9-9 7 7-9 9H8Z" /><path d="m8 9 7 7M11 20h10" /></>}
    {type === "undo" && <><path d="M4 10h10a6 6 0 0 1 0 12" /><path d="m9 5-5 5 5 5" /></>}
    {type === "clear" && <><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7" /></>}
  </svg>;
}

export default function MontagsmalerRound({ gameState: state, socket, isAdmin = false }) {
  const [color, setColor] = useState(drawingColors[0][1]);
  const [width, setWidth] = useState(brushWidths[1]);
  const [eraser, setEraser] = useState(false);
  const [guess, setGuess] = useState("");
  const [seconds, setSeconds] = useState(() => Math.ceil((state.remainingMs || 0) / 1000));
  const inputRef = useRef(null);
  const chatRef = useRef(null);
  const areaRef = useRef(null);
  const lastMessageId = state.chat.at(-1)?.id;
  const emit = useCallback((action, data = {}) => socket.emit(isAdmin ? "admin_action" : "player_action", { ...data, action, sessionId: state.sessionId, drawingId: state.drawingId }), [socket, isAdmin, state.sessionId, state.drawingId]);
  const sendStroke = useCallback(stroke => emit("draw_stroke", { stroke }), [emit]);

  useEffect(() => {
    const received = performance.now();
    const initial = state.deadline === null ? state.remainingMs : Math.max(0, state.deadline - state.serverNow);
    const tick = () => setSeconds(Math.max(0, Math.ceil((initial - (state.deadline === null ? 0 : performance.now() - received)) / 1000)));
    tick();
    if (state.deadline === null) return;
    const timer = setInterval(tick, 200);
    return () => clearInterval(timer);
  }, [state.deadline, state.remainingMs, state.serverNow]);
  useEffect(() => {
    if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight;
  }, [lastMessageId]);
  useEffect(() => {
    const viewport = window.visualViewport;
    const resize = () => {
      if (!areaRef.current) return;
      const keyboard = document.activeElement === inputRef.current && (window.matchMedia("(max-width: 600px)").matches || (viewport && window.innerHeight - viewport.height > 100));
      areaRef.current.dataset.keyboard = keyboard ? "true" : "false";
      areaRef.current.style.setProperty("--drawing-viewport", `${viewport?.height || window.innerHeight}px`);
      if (keyboard && document.activeElement === inputRef.current) inputRef.current.scrollIntoView({ block: "nearest" });
    };
    viewport?.addEventListener("resize", resize);
    window.addEventListener("resize", resize);
    resize();
    return () => { viewport?.removeEventListener("resize", resize); window.removeEventListener("resize", resize); };
  }, []);
  const canGuess = state.screen === "drawing" && !state.isDrawer && !state.isSpectator && !state.guessed && !state.paused;
  const leave = () => { if (window.confirm("Willst du das Spiel wirklich verlassen?")) emit("lobby"); };

  if (state.screen === "intro") return <div className="round-content pixel-intro montags-intro">
    <header><h3>So wird gespielt</h3><p className="muted">Zeichnen, raten und gemeinsam Punkte sammeln</p></header>
    <p>Ein Spieler zeichnet einen Begriff, während alle anderen versuchen, ihn zu erraten. Je schneller du richtig liegst, desto mehr Punkte bekommst du. Auch der Zeichner erhält Punkte für richtig erratene Begriffe.</p>
    <ol className="pixel-intro__rules">
      <li><strong>Wähle einen von drei Begriffen.</strong> Du hast 15 Sekunden Zeit. Danach wird automatisch gewählt.</li>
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
    <div className="pixel-intro__points montags-points"><div><strong>3 / 2 / 1 Punkte</strong><span>Erster / Zweiter / alle weiteren richtigen Tipps</span></div><div><strong>0 bis 3 Punkte</strong><span>Für den Zeichner, je nachdem, wie viele richtig liegen</span></div></div>
    <details className="montags-scoring"><summary>Punkte für den Zeichner</summary><p>Niemand richtig: 0 Punkte. Weniger als die Hälfte: 1 Punkt. Mindestens die Hälfte: 2 Punkte. Alle richtig: 3 Punkte. Der Zeichner zählt dabei nicht mit.</p></details>
    {state.waitingForPlayers && <p role="status" className="notice">Mindestens zwei aktive Spieler einschließlich Spielleitung werden benötigt.</p>}
    {isAdmin ? <div className="pixel-intro__actions"><button className="btn btn-secondary" onClick={() => emit("lobby")}>Zur Spielauswahl</button><button className="btn btn-game" disabled={state.waitingForPlayers} onClick={() => emit("start_montags")}>Start</button></div> : <p className="pixel-intro__waiting" role="status">Der Spielleiter startet die Runde.</p>}
  </div>;

  if (state.screen === "selection") return <div className="round-content montags-selection">
    <div className="montags-status"><p>{state.isDrawer ? "Wähle deinen Begriff" : `${state.drawer?.name} wählt gerade einen Begriff aus …`}</p><strong className={seconds <= 10 ? "montags-countdown montags-countdown--urgent" : "montags-countdown"}>{drawingTime(seconds)}</strong></div>
    {state.paused && <p className="notice" role="status">{state.waitingForPlayers ? "Warten auf mindestens zwei aktive Spieler …" : "Der Zeichner verbindet sich erneut …"}</p>}
    {state.isDrawer && <div className="montags-choices">{state.choices.map(choice => <button key={choice.id} className="btn btn-game" disabled={state.paused} onClick={() => emit("choose_word", { wordId: choice.id })}>{choice.word}</button>)}</div>}
    {isAdmin && <button className="btn btn-quiet" onClick={leave}>Verlassen</button>}
  </div>;

  if (state.screen === "results") return <div className="round-content montags-results">
    <header><p className="eyebrow">{state.reason}</p><h3>{state.word || "Zug übersprungen"}</h3><p className="muted">Gezeichnet von {state.drawer?.name} · {state.drawerPoints} {state.drawerPoints === 1 ? "Punkt" : "Punkte"}</p></header>
    <div className="montags-result-canvas"><DrawingCanvas drawing={state.drawing} socket={socket} enabled={false} /></div>
    <section><h3>Richtig geraten</h3>{state.correct.length ? <ol className="answer-list">{state.correct.map(player => <li key={player.id}><span>{player.rank}. {player.name}</span><strong>+{player.points} {player.points === 1 ? "Punkt" : "Punkte"}</strong></li>)}</ol> : <p className="muted">Diesmal hat niemand den Begriff erraten.</p>}</section>
    <Scoreboard players={state.players} title="Zwischenstand" />
    {state.finalDrawing ? (isAdmin ? <button className="btn btn-game" onClick={() => emit("finish_montags")}>Zur Siegerehrung</button> : <p className="muted" role="status">Die Spielleitung öffnet die Siegerehrung.</p>) : <div className="stack"><p>Nächster Zeichner: <strong>{state.nextDrawer?.name}</strong></p>{state.waitingForPlayers && <p role="status" className="notice">Warten auf mindestens zwei aktive Spieler …</p>}{state.canContinue ? <button className="btn btn-game" onClick={() => emit("continue_montags")}>Weiter</button> : <p role="status" className="muted">Warten auf {state.nextDrawer?.name} …{state.nextDrawer?.connected === false ? " Verbindung wird wiederhergestellt." : ""}</p>}</div>}
    {isAdmin && <button className="btn btn-quiet" onClick={leave}>Verlassen</button>}
  </div>;

  return <div className="montags-play" ref={areaRef}>
    <div className="montags-status"><div><p>{state.isDrawer ? <>Dein Begriff: <strong>{state.word}</strong></> : <>Zeichner: <strong>{state.drawer?.name}</strong></>}</p><p className="muted montags-small">{state.correct.length}/{state.guesserCount} haben richtig geraten</p></div><strong role="timer" aria-label="Verbleibende Zeichenzeit" className={seconds <= 10 ? "montags-countdown montags-countdown--urgent" : "montags-countdown"}>{state.paused ? "Pause" : `Noch ${drawingTime(seconds)}`}</strong></div>
    {state.paused && <p role="status" className="notice">{state.waitingForPlayers ? "Warten auf mindestens zwei aktive Spieler …" : "Der Zeichner verbindet sich erneut …"}</p>}
    {!state.isDrawer && <p className="montags-hint" aria-label={`Buchstabenhinweis: ${state.hint.join(" ")}`}>{state.hint.map((letter, index) => <span key={index}>{letter === " " ? "\u00a0" : letter}</span>)}</p>}
    <div className="montags-board"><DrawingCanvas drawing={state.drawing} socket={socket} enabled={state.isDrawer && !state.paused} color={eraser ? "#ffffff" : color} width={width} onStroke={sendStroke} /></div>
    {state.isDrawer && <section className="montags-tools" aria-label="Zeichenwerkzeuge">
      <div className="montags-colors" aria-label="Zeichenfarbe">{drawingColors.map(([name, value]) => <button key={value} type="button" className="montags-swatch" aria-label={name} title={name} aria-pressed={!eraser && color === value} onClick={() => { setColor(value); setEraser(false); }}><span style={{ backgroundColor: value }} /></button>)}</div>
      <div className="montags-toolrow">{brushWidths.map((value, index) => <button key={value} type="button" className="btn btn-quiet montags-tool" aria-label={["Dünner Pinsel", "Mittlerer Pinsel", "Dicker Pinsel"][index]} aria-pressed={width === value} onClick={() => setWidth(value)}><span className="montags-brush" style={{ width: 5 + index * 6, height: 5 + index * 6 }} /></button>)}<button className="btn btn-quiet montags-tool" aria-label="Stift" title="Stift" aria-pressed={!eraser} onClick={() => setEraser(false)}><ToolIcon type="pen" /></button><button className="btn btn-quiet montags-tool" aria-label="Radiergummi" title="Radiergummi" aria-pressed={eraser} onClick={() => setEraser(true)}><ToolIcon type="eraser" /></button><button className="btn btn-quiet montags-tool" aria-label="Rückgängig" title="Rückgängig" disabled={!state.isDrawer || state.paused} onClick={() => emit("undo_drawing")}><ToolIcon type="undo" /></button><button className="btn btn-quiet montags-tool" aria-label="Zeichenfläche löschen" title="Zeichenfläche löschen" onClick={() => { if (window.confirm("Die gesamte Zeichnung löschen?")) emit("clear_drawing"); }}><ToolIcon type="clear" /></button></div>
    </section>}
    {state.isSpectator && <p className="muted montags-small">Du schaust zu und kannst bei der nächsten Partie mitzeichnen.</p>}
    <section className="montags-chat" aria-label="Gemeinsamer Chat"><div ref={chatRef} className="montags-messages" role="log" aria-live="polite" aria-relevant="additions">{!state.chat.length && <p className="muted montags-small">{state.isDrawer ? "Hier erscheinen die Tipps deiner Mitspieler." : "Was könnte das sein? Schreib deinen Tipp!"}</p>}{state.chat.map(message => message.type === "success" ? <p key={message.id} className="montags-success">✓ {message.name} hat den Begriff erraten!</p> : <p key={message.id}><strong>{message.name}:</strong> {message.text}</p>)}</div>
      {!state.isDrawer && !state.isSpectator && <form className="montags-guess" onSubmit={event => { event.preventDefault(); if (!canGuess || !guess.trim()) return; emit("guess_word", { value: guess }); setGuess(""); inputRef.current?.focus({ preventScroll: true }); }}><label className="sr-only" htmlFor="montags-guess">Dein Rateversuch</label><input id="montags-guess" ref={inputRef} value={guess} onChange={event => setGuess(event.target.value)} onFocus={() => { if (areaRef.current && window.matchMedia("(max-width: 600px)").matches) areaRef.current.dataset.keyboard = "true"; }} onBlur={() => { if (areaRef.current) areaRef.current.dataset.keyboard = "false"; }} disabled={!canGuess} maxLength={120} autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="send" placeholder={state.guessed ? "Richtig geraten!" : "Dein Tipp …"} /><button className="btn btn-game" disabled={!canGuess || !guess.trim()} type="submit">Senden</button></form>}
    </section>
    {state.guessed && <p className="montags-success" role="status">Richtig! Du hast den Begriff erraten. Schau weiter zu.</p>}
    {state.feedback && <p role="status" className="muted montags-small">{state.feedback}</p>}
    {isAdmin && <button className="btn btn-quiet montags-leave" onClick={leave}>Verlassen</button>}
  </div>;
}
