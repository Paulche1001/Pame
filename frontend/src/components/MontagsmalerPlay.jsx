import { useCallback, useRef, useState } from "react";
import DrawingCanvas from "./DrawingCanvas";
import MontagsDifficulty from "./MontagsDifficulty";
import useMontagsViewport from "../lib/useMontagsViewport";
import { brushWidths, drawingColors, drawingTime } from "../lib/montagsmaler";

function ToolIcon({ type }) {
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {type === "pen" && <><path d="m4 16 12-12 4 4L8 20H4Z" /><path d="m13 7 4 4" /></>}
    {type === "eraser" && <><path d="m4 13 9-9 7 7-9 9H8Z" /><path d="m8 9 7 7M11 20h10" /></>}
    {type === "undo" && <><path d="M4 10h10a6 6 0 0 1 0 12" /><path d="m9 5-5 5 5 5" /></>}
    {type === "clear" && <><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7" /></>}
  </svg>;
}

function RecentGuesses({ messages, limit, isDrawer, feedback }) {
  const count = Math.max(0, limit - (feedback ? 1 : 0));
  const visible = count ? messages.slice(-count) : [];
  return <div className="montags-recent" style={{ "--recent-count": limit }} role="log" aria-label="Letzte Rateversuche" aria-live="polite" aria-relevant="additions text">
    {!visible.length && !feedback && <p className="muted">{isDrawer ? "Hier erscheinen die Tipps deiner Mitspieler." : "Was könnte das sein? Schreib deinen Tipp!"}</p>}
    {visible.map(message => <p key={message.id} className={message.type === "success" ? "montags-success" : ""} title={message.type === "success" ? `${message.name} hat den Begriff erraten!` : `${message.name}: ${message.text}`}>
      {message.type === "success" ? <>✓ <strong>{message.name}</strong> hat den Begriff erraten!</> : <><strong>{message.name}:</strong> {message.text}</>}
    </p>)}
    {feedback && <p className="muted" key="feedback">{feedback}</p>}
  </div>;
}

function DrinkDrawingPrompt({ state }) {
  let prompt = "Zeichne diesen Begriff";
  if (state.isPerson) {
    prompt = state.word === state.drawer.name ? "Zeichne dich selbst" : "Zeichne diese Person aus eurer Runde";
  }
  return <>
    Du bist der Maler!
    <span className="drink-prompt">{prompt}</span>
    <strong className="drink-word">{state.word}</strong>
  </>;
}

export default function MontagsmalerPlay({ state, socket, isAdmin, seconds, onAction, onLeave, mini = false, rule }) {
  const [color, setColor] = useState(drawingColors[0][1]);
  const [width, setWidth] = useState(brushWidths[1]);
  const [eraser, setEraser] = useState(false);
  const [guess, setGuess] = useState("");
  const draft = useRef("");
  const composing = useRef(false);
  const sendPointer = useRef(null);
  const pointerHandled = useRef(false);
  const inputRef = useRef(null);
  const areaRef = useRef(null);
  const boardRef = useRef(null);
  const canType = !state.isDrawer && !state.isSpectator && !state.guessed;
  const canGuess = canType && !state.paused;
  const keyboardOpen = useMontagsViewport({ areaRef, boardRef, inputRef, canType, isDrawer: state.isDrawer });
  const sendStroke = useCallback(stroke => onAction("draw_stroke", { stroke }), [onAction]);
  const ownPoints = state.correct.find(player => player.id === state.viewerId)?.points || 0;
  const limit = state.isDrawer ? 2 : keyboardOpen && !state.guessed ? 1 : 3;
  const submitGuess = event => {
    event.preventDefault();
    const value = draft.current.trim();
    if (!canGuess || !value || (event.type === "submit" && composing.current)) return;
    // Clear the draft synchronously so repeated click/submit events cannot send it twice.
    draft.current = "";
    composing.current = false;
    setGuess("");
    onAction("guess_word", { value });
  };
  const beginSend = event => {
    sendPointer.current = null;
    pointerHandled.current = false;
    if (event.button !== 0 || event.isPrimary === false || document.activeElement !== inputRef.current) return;
    // Keep the keyboard open. Some mobile browsers then omit the compatibility click.
    event.preventDefault();
    sendPointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
  };
  const finishSend = event => {
    const pointer = sendPointer.current;
    sendPointer.current = null;
    if (!pointer || pointer.id !== event.pointerId) return;
    pointerHandled.current = true;
    event.preventDefault();
    const box = event.currentTarget.getBoundingClientRect();
    if (Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > 12 || event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) return;
    submitGuess(event);
  };
  const clickSend = event => {
    // A pointer activation was already handled, even if a delayed click arrives.
    if (pointerHandled.current && event.detail > 0) { event.preventDefault(); return; }
    submitGuess(event);
  };

  return <div className="montags-play" ref={areaRef} data-role={state.isDrawer ? "drawer" : "guesser"}>
    {rule}
    <div className="montags-status">
      <div className="montags-identity">
        <p className="montags-round">{mini ? "Montagsmaler" : `Runde ${state.round}/${state.rounds} · ${state.correct.length}/${state.guesserCount} richtig`}</p>
        <p className="montags-drawer-name" title={state.isDrawer ? state.word : state.drawer?.name}>
          {state.isDrawer && mini ? <DrinkDrawingPrompt state={state} />
            : state.isDrawer ? <>Dein Begriff: <strong>{state.word}</strong> <MontagsDifficulty difficulty={state.difficulty} /></>
            : mini ? <><strong>{state.drawer?.name}</strong> malt</>
            : <>Zeichner: <strong>{state.drawer?.name}</strong></>}
        </p>
      </div>
      <strong role="timer" aria-label="Verbleibende Zeichenzeit" className={seconds <= 10 ? "montags-countdown montags-countdown--urgent" : "montags-countdown"}>{state.paused ? "Pause" : <><span className="montags-clock-prefix">Noch </span>{drawingTime(seconds)}</>}</strong>
    </div>
    {state.paused && <p role="status" className="notice montags-pause">{state.waitingForPlayers ? "Warten auf mindestens zwei aktive Spieler …" : "Der Zeichner verbindet sich erneut …"}</p>}
    {!state.isDrawer && <p className="montags-hint" aria-label={`Buchstabenhinweis: ${state.hint.join(" ")}`}>{state.hint.map((letter, index) => <span key={index}>{letter === " " ? "\u00a0" : letter}</span>)}</p>}
    <div className="montags-board" ref={boardRef}><DrawingCanvas drawing={state.drawing} socket={socket} enabled={state.isDrawer && !state.paused} color={eraser ? "#ffffff" : color} width={width} onStroke={sendStroke} /></div>
    {state.isDrawer && <section className="montags-tools" aria-label="Zeichenwerkzeuge">
      <div className="montags-colors" aria-label="Zeichenfarbe">{drawingColors.map(([name, value]) => <button key={value} type="button" className="montags-swatch" aria-label={name} title={name} aria-pressed={!eraser && color === value} onClick={() => { setColor(value); setEraser(false); }}><span style={{ backgroundColor: value }} /></button>)}</div>
      <div className="montags-toolrow">{brushWidths.map((value, index) => <button key={value} type="button" className="btn btn-quiet montags-tool" aria-label={["Dünner Pinsel", "Mittlerer Pinsel", "Dicker Pinsel"][index]} aria-pressed={width === value} onClick={() => setWidth(value)}><span className="montags-brush" style={{ width: 5 + index * 6, height: 5 + index * 6 }} /></button>)}<button className="btn btn-quiet montags-tool" aria-label="Stift" title="Stift" aria-pressed={!eraser} onClick={() => setEraser(false)}><ToolIcon type="pen" /></button><button className="btn btn-quiet montags-tool" aria-label="Radiergummi" title="Radiergummi" aria-pressed={eraser} onClick={() => setEraser(true)}><ToolIcon type="eraser" /></button><button className="btn btn-quiet montags-tool" aria-label="Rückgängig" title="Rückgängig" disabled={state.paused} onClick={() => onAction("undo_drawing")}><ToolIcon type="undo" /></button><button className="btn btn-quiet montags-tool" aria-label="Zeichenfläche löschen" title="Zeichenfläche löschen" onClick={() => { if (window.confirm("Die gesamte Zeichnung löschen?")) onAction("clear_drawing"); }}><ToolIcon type="clear" /></button></div>
    </section>}
    {state.isSpectator && <p className="muted montags-spectator">Du schaust zu und kannst bei der nächsten {mini ? "Runde" : "Partie"} mitzeichnen.</p>}
    <RecentGuesses messages={state.chat} limit={limit} isDrawer={state.isDrawer} feedback={state.feedback} />
    {!state.isDrawer && !state.isSpectator && <div className="montags-entry">
      <form className="montags-guess" hidden={state.guessed} onSubmit={submitGuess}>
        <label className="sr-only" htmlFor="montags-guess">Dein Rateversuch</label>
        <input id="montags-guess" ref={inputRef} value={guess} onChange={event => { draft.current = event.target.value; setGuess(event.target.value); }} onKeyDown={event => { if (event.key === "Enter" && !composing.current && !event.nativeEvent.isComposing && event.keyCode !== 229) submitGuess(event); }} onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }} disabled={!canGuess} maxLength={120} autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="send" placeholder="Dein Tipp …" />
        <button className="btn btn-game" type="submit" disabled={!canGuess || !guess.trim()} onPointerDown={beginSend} onPointerUp={finishSend} onPointerCancel={() => { sendPointer.current = null; pointerHandled.current = true; }} onMouseDown={event => { if (event.button === 0 && document.activeElement === inputRef.current) event.preventDefault(); }} onClick={clickSend}>Senden</button>
      </form>
      {state.guessed && <p className="montags-success montags-personal-success" role="status">✓ Du hast den Begriff erraten! +{ownPoints} {ownPoints === 1 ? "Punkt" : "Punkte"}</p>}
    </div>}
    {isAdmin && <button className="btn btn-quiet montags-leave" onClick={onLeave}>Verlassen</button>}
  </div>;
}
