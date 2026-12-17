import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { SettingsContext } from "../lib/settings";
import { display, euro, moneyField, parseMoney, validNumber, status } from "../lib/quizpoker";
import { Numeric, Setup, Writing } from "./QuizpokerSetup";
import Results, { Standings } from "./QuizpokerResults";
import "./quizpoker.css";

function AdminMenu({ state, send, showRank }) {
  const menu = useContext(SettingsContext);
  const [amount, setAmount] = useState(moneyField(state.nextAnte ?? state.config.ante));
  const cents = parseMoney(amount);
  if (!menu?.target) return null;
  function act(action, data) {
    menu.close();
    send(action, data);
  }
  return createPortal(<section className="qp-menu stack">
    <h3>Quizpoker</h3>
    <button className="btn btn-primary" onClick={() => act(state.paused ? "resume" : "pause")}>{state.paused ? "Spiel fortsetzen" : "Spiel pausieren"}</button>
    <button className="btn btn-secondary" onClick={() => { menu.close(); showRank(); }}>Zwischenstand anzeigen</button>
    {!state.paused && <>
      <label className="field">Grundeinsatz ab der nächsten Frage (€)
        <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} />
      </label>
      {cents === null && <small>Gib einen positiven Betrag oder 0 mit höchstens zwei Nachkommastellen ein.</small>}
      <button className="btn btn-secondary" disabled={cents === null} onClick={() => act("ante",{ amount: cents })}>Grundeinsatz ändern</button>
    </>}
    <button className="btn btn-danger" onClick={() => {
      if (window.confirm("Partie beenden? Einsätze einer offenen Frage werden zurückerstattet.")) act("stop");
    }}>Spiel vorzeitig beenden</button>
  </section>, menu.target);
}

function Bet({ state, me, send, close }) {
  const ref = useRef(null);
  const [raw, setRaw] = useState("");
  const { min, max } = state.moves;
  const target = parseMoney(raw);
  const valid = target !== null && target >= min && target <= max;
  useEffect(() => {
    const dialog = ref.current;
    const viewport = window.visualViewport;
    const resize = () => {
      dialog.style.setProperty("--bet-height", (viewport?.height || window.innerHeight) + "px");
      dialog.style.setProperty("--bet-top", (viewport?.offsetTop || 0) + "px");
    };
    resize();
    viewport?.addEventListener("resize", resize);
    viewport?.addEventListener("scroll", resize);
    dialog.showModal();
    return () => {
      viewport?.removeEventListener("resize", resize);
      viewport?.removeEventListener("scroll", resize);
      dialog.close();
    };
  }, []);
  return <dialog ref={ref} className="settings-dialog qp-dialog" aria-label="Einsatz" onCancel={close}>
    <form className="stack" onSubmit={e => { e.preventDefault(); if (valid) send(state.high ? "raise" : "bet", { target }); }}>
      <h3>{state.high ? "Einsatz erhöhen" : "Einsatz setzen"}</h3>
      <p>Aktueller Einsatz {euro(state.high)}<br/>Dein bisheriger Einsatz {euro(me.bet)}<br/>Verfügbares Guthaben {euro(me.balance)}</p>
      <label className="field">{state.high ? "Erhöhen auf (€)" : "Einsatz (€)"}
        <input autoFocus inputMode="decimal" value={raw} onChange={e => setRaw(e.target.value)} />
      </label>
      <small>Mindestens {euro(min)} · Höchstens {euro(max)}</small>
      {valid ? <p>Du zahlst zusätzlich {euro(target - me.bet)}.{target === max && " Du gehst All-in."}</p> :
        raw && <p role="alert" className="qp-minus">{target === null ? "Gib einen Betrag mit höchstens zwei Nachkommastellen ein." : "Der Einsatz liegt außerhalb des erlaubten Bereichs."}</p>}
      <div className="qp-controls"><button type="button" className="btn btn-quiet" onClick={close}>Abbrechen</button><button className="btn btn-game" disabled={!valid}>Bestätigen</button></div>
    </form>
  </dialog>;
}

function Controls({ state: s, send, me }) {
  const [guess, setGuess] = useState("");
  const [dialog, setDialog] = useState(false);
  const player = s.seats.find(p => p.id === s.turn);
  const winner = s.seats.find(p => p.playing && !p.folded);
  const { moves, question: q } = s;
  const control = (action, text, style = "game") => <button className={"btn btn-" + style} onClick={() => send(action)}>{text}</button>;
  function moderate(action, text) {
    if (s.moderator) return control(action, text);
    return s.masterName ? <p>{s.moderatorName} moderiert …</p> : null;
  }
  switch (s.screen) {
    case "prepare": return moderate("publish","Frage veröffentlichen");
    case "participation": {
      if (s.turn !== s.viewer) return <p>{player.name} entscheidet gerade über die Teilnahme.</p>;
      const cost = Math.min(s.config.ante, me.balance);
      return <>
        <button className="btn btn-secondary" onClick={() => send("sitOut")}>Aussetzen</button>
        <button className="btn btn-game" onClick={() => send("join")}>
          <span>Mitspielen{cost > 0 && <> · <span className="qp-call">{euro(cost)}</span></>}{cost === me.balance && " (All-in)"}</span>
        </button>
      </>;
    }
    case "estimate":
      if (!me?.playing || me.estimated || me.folded) return <p>{me?.sittingOut && "Du setzt diese Frage aus. "}Warten auf die übrigen Schätzungen …</p>;
      return <form className="qp-guess" onSubmit={e => { e.preventDefault(); if (validNumber(guess)) send("estimate",{ value: guess }); }}>
        <Numeric label="Deine Schätzung" placeholder="Deine Schätzung" value={guess} onChange={setGuess} unit={q.unit} />
        {guess && !validNumber(guess) && <small>Gib eine Zahl mit Komma oder Punkt ein.</small>}
        <button className="btn btn-game" disabled={!validNumber(guess)}>Schätzung abgeben</button>
      </form>;
    case "betting":
      if (!moves) return <p>{player?.name} ist am Zug …</p>;
      return <>
        {control("fold","Aussteigen","danger")}
        {moves.call ? control("call", <span>{moves.call === me.balance ? "All-in mitgehen" : "Mitgehen"} <span className="qp-call">{euro(moves.call)}</span></span>) : control("check","Schieben")}
        {moves.min !== null && <button className="btn btn-secondary" onClick={() => setDialog(true)}>{s.high ? "Erhöhen" : "Setzen"}</button>}
        {dialog && moves.min !== null && <Bet state={s} me={me} send={send} close={() => setDialog(false)} />}
      </>;
    case "hint": return moderate("hint","Hinweis " + (q.hints.length + 1) + " aufdecken");
    case "choice": return winner.id === s.viewer ? <><p>Du gewinnst den Pot!</p>{control("show","Schätzung zeigen","secondary")}{control("hide","Schätzung geheim halten")}</> : <p>{winner.name} gewinnt und entscheidet, ob die Schätzung sichtbar wird.</p>;
    case "reveal": return moderate("reveal","Nächste Schätzung aufdecken");
    case "solution": return moderate("solution","Lösung aufdecken");
    case "results": return s.leader ? control("next",s.finished ? "Zur Siegerehrung" : "Weiter") : <p>Die Spielleitung setzt die Partie fort.</p>;
  }
}

function LastAction({ state }) {
  const last = state.last;
  if (!last) return null;
  const text = { check: "hat geschoben", fold: "ist ausgestiegen", call: "ist mit " + euro(last.cost) + " mitgegangen",
    raise: "hat auf " + euro(last.target) + " erhöht", bet: "hat " + euro(last.cost) + " gesetzt" };
  return <p className="qp-last" role="status">{state.seats.find(p => p.id === last.id).name} {text[last.action]}.</p>;
}

function ActionBar({ state, me, children }) {
  const bar = useRef(null);
  const deciding = state.screen === "participation" && state.turn === state.viewer;
  useLayoutEffect(() => {
    const element = bar.current;
    const viewport = window.visualViewport;
    // Reserve the actual height, including wrapped buttons and the safe area.
    const resize = () => {
      if (getComputedStyle(element).position !== "fixed") {
        element.style.bottom = "";
        element.parentElement.style.height = "";
        return;
      }
      const bottom = viewport && viewport.scale === 1
        ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0;
      element.style.bottom = bottom + "px";
      element.parentElement.style.height = (element.offsetHeight + bottom) + "px";
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    viewport?.addEventListener("resize", resize);
    viewport?.addEventListener("scroll", resize);
    resize();
    return () => {
      observer.disconnect();
      viewport?.removeEventListener("resize", resize);
      viewport?.removeEventListener("scroll", resize);
    };
  }, []);
  return <div className="qp-bar-space">
    <footer ref={bar} className="qp-bar" data-turn={deciding || Boolean(state.moves)}>
      {deciding && <div className="qp-current">Guthaben: <strong>{euro(me.balance)}</strong> · Grundeinsatz: <strong>{euro(state.config.ante)}</strong></div>}
      {state.screen === "betting" && <div className="qp-current">Aktueller Einsatz: <strong>{euro(state.high)}</strong></div>}
      <div className="qp-controls">{children}</div>
    </footer>
  </div>;
}

function Seat({ player, state, index }) {
  const mine = player.id === state.viewer;
  const estimated = state.screen === "estimate" && player.playing && player.estimated;
  return <li className="qp-row" data-mine={mine} data-turn={player.id === state.turn}
    data-folded={player.folded} data-out={!player.balance && !player.allIn}>
    <span className="qp-avatar" aria-hidden="true" style={{ "--hue": (index * 137 + 265) % 360 }}>
      {Array.from(player.name)[0]}
    </span>
    <strong className="qp-name">{player.name}{mine && " (du)"}</strong>
    <strong className="qp-money">{euro(player.balance)}</strong>
    <small className="qp-status">
      {estimated && <span className="qp-plus" aria-hidden="true">✓ </span>}
      {status(player,state)}{!player.connected && " · Offline"}
    </small>
    <small className="qp-money">Gesetzt: <span>{euro(player.total)}</span></small>
  </li>;
}

function Table({ state: s, send }) {
  const me = s.seats.find(p => p.id === s.viewer);
  const q = s.question;
  const hints = q?.hints || [];
  const result = s.screen === "results";
  const resolving = ["reveal","solution","results"].includes(s.screen);
  return <>
    <div className="qp-line"><span>Frage {display(s.number)}{s.limit && "/" + display(s.limit)}</span>
      {(s.roundNumber > 0 || s.screen === "participation") && <span className="qp-ante">Grundeinsatz {euro(s.config.ante)}</span>}
      <span>{s.skipped ? "Übersprungen" : s.screen === "participation" ? "Teilnahme" : s.roundNumber ? "Setzrunde " + s.roundNumber + "/4" : "Grundeinsatz " + euro(s.config.ante)}</span></div>
    <div className="qp-layout">
      <div className="qp-stage">
        {s.masterName && <small className="muted">Quizmaster · {s.masterName}</small>}
        {q ? <h3 className="qp-question">{q.question}</h3> : <p>Die nächste Frage wird vorbereitet …</p>}
        {s.skipped && <p className="qp-hint">Weniger als zwei Personen wollten mitspielen. Die Frage wurde übersprungen und alle Grundeinsätze wurden erstattet.</p>}
        {s.ownGuess !== null && <p className="qp-own">Deine Schätzung: <strong>{display(s.ownGuess)} {q.unit}</strong></p>}
        {!!hints.length && <div className="qp-hint"><strong className="qp-hint-title">
          <svg aria-hidden="true" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" viewBox="0 0 24 24">
            <path d="M9 17c0-3-4-4-4-8a7 7 0 1 1 14 0c0 4-4 5-4 8H9ZM10 20h4m-3 2h2" />
          </svg>
          Hinweis {hints.length}</strong><p>{hints.at(-1)}</p>
          {hints.length > 1 && <details><summary>Vorherige Hinweise anzeigen ({hints.length - 1})</summary>
            {hints.slice(0,-1).map((text,i) => <p key={i}>{i+1}. {text}</p>)}</details>}</div>}
        {q?.privateHints && !result && <div className="qp-hint"><strong>Nur für dich · Lösung {display(q.answer)} {q.unit}</strong>
          {q.privateHints.map((text,i) => <p key={i}>{i+1}. {text} {i < hints.length && "✓"}</p>)}</div>}
        {resolving && <Results state={s} />}
        {!result && <LastAction state={s} />}
        <ActionBar state={s} me={me}>
          <Controls key={s.screen + (s.turn || "")} state={s} send={send} me={me} />
        </ActionBar>
      </div>
      <aside className="qp-side">
        {result ? <Standings state={s} /> : <>
          <ul className="qp-seats" aria-label="Spielerübersicht">
            {s.seats.map((player,index) => <Seat key={player.id} player={player} state={s} index={index} />)}
          </ul>
          {s.pots.filter(p => !p.refund).length > 1 && <details className="qp-breakdown">
            <summary>Haupt- und Nebenpots</summary>
            {s.pots.map((p,i) => <p key={i}>{p.refund ? "Offen" : i ? "Nebenpot " + i : "Hauptpot"} · {euro(p.amount)}</p>)}
          </details>}
        </>}
      </aside>
    </div>
  </>;
}

export default function Quizpoker({ state, socket, admin = false }) {
  const [rank, setRank] = useState(false);
  const { screen, sessionId, version, missing, leader } = state;
  function send(action, data = {}) {
    socket.emit(admin ? "admin_action" : "player_action", { action, sessionId, version, ...data });
  }
  if (screen === "intro") return <section className="qp"><Setup state={state} send={send} admin={admin} /></section>;
  if (screen === "end") return <section className="qp"><Standings state={state}>
    {admin && <div className="qp-controls"><button className="btn btn-quiet" onClick={() => send("lobby")}>Lobby</button>
      <button className="btn btn-game" onClick={() => send("restart")}>Weitere Partie</button></div>}
  </Standings></section>;
  const fallback = screen === "fallback";
  return <section className="qp">
    {admin && <AdminMenu state={state} send={send} showRank={() => setRank(true)} />}
    {state.paused && <div className="qp-answer"><h2>Spiel pausiert</h2>
      {admin ? <button className="btn btn-game" onClick={() => send("resume")}>Spiel fortsetzen</button> : <p>Die Spielleitung setzt die Partie fort.</p>}</div>}
    {rank && <Standings state={state}><button className="btn btn-secondary" onClick={() => setRank(false)}>Zurück zum Spiel</button></Standings>}
    <div hidden={state.paused || rank} className="qp-table">
      {state.nextAnte !== null && <p role="status" className="qp-hint">Der Grundeinsatz beträgt ab der nächsten Frage {euro(state.nextAnte)}.</p>}
      {state.hostAway && <p className="notice">Spielleitung offline. {leader ? "Du kannst die Partie vorübergehend weiterführen." : "Die Runde kann weitergespielt werden."}</p>}
      {missing && <div className="notice"><p>{missing.name} ist nicht mehr verbunden.</p>
        {leader && <button className="btn btn-secondary" onClick={() => send("skip",{ missing: missing.id })}>Ohne {missing.name} fortfahren</button>}</div>}
      {screen === "writing" ? <Writing state={state} send={send} /> : fallback || screen === "exhausted" ?
        <div className="stack">
          <h3>{fallback ? "Für die übrigen eigenen Fragen fehlen zwei Ratende neben dem Quizmaster." : "Alle vorbereiteten Fragen wurden gespielt."}</h3>
          {leader ? <><button className="btn btn-game" onClick={() => send(fallback ? "preset" : "more")}>{fallback ? "Mit vordefinierten Fragen fortfahren" : "Weitere Fragen erstellen"}</button>
            <button className="btn btn-quiet" onClick={() => send("finish")}>Spiel beenden</button></> : <p>Die Spielleitung entscheidet, wie es weitergeht.</p>}
        </div> : <Table key={state.number} state={state} send={send} />}
    </div>
  </section>;
}
