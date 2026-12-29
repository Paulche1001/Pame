import { useCallback, useEffect, useRef, useState } from "react";
import "./guessColor.css";

const hsl = ({ h, s, l }) => `hsl(${h} ${s}% ${l}%)`;
const percent = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function Motif({ motif, color }) {
  const path = `/guesscolor/${motif.id}`;
  return (
    <div className="gc-picture" style={{ color }}>
      {motif.format === "layers" ? (
        <div className="gc-layers" style={{ "--mask": `url("${path}-mask.png")` }}>
          <img src={`${path}.png`} alt={motif.name} />
        </div>
      ) : (
        <svg role="img" aria-label={motif.name}>
          <use href={`${path}.svg#art`} width="100%" height="100%" />
        </svg>
      )}
    </div>
  );
}

function Intro({ state, admin, send }) {
  return (
    <div className="round-content pixel-intro compact-intro gc-intro">
      <header>
        <h3>So wird gespielt</h3>
        <p className="muted">{state.maxRounds} {state.maxRounds === 1 ? "Runde" : "Runden"} · je 60 Sekunden</p>
      </header>
      <div className="gc-example" aria-label="Beispiel mit dem Pame-Stern">
        {["Fehlende Farbe", "Dein Tipp", "Original"].map(label => (
          <div key={label}><span aria-hidden="true">✳</span>{label}</div>
        ))}
      </div>
      <ol className="pixel-intro__rules">
        <li><strong>Mische die Farbe</strong> mit den drei Reglern.</li>
        <li><strong>Gib deinen Tipp ab</strong> oder lass die Zeit ablaufen.</li>
        <li>Je näher am <strong>Original</strong>, desto besser dein Platz.</li>
      </ol>
      <div className="pixel-intro__points" aria-label="Punkte je Platzierung">
        <div><span>Platz 1</span><strong>3 Punkte</strong></div>
        <div><span>Platz 2</span><strong>2 Punkte</strong></div>
        <div><span>Platz 3</span><strong>1 Punkt</strong></div>
      </div>
      {admin ? <>
        {!state.canStart && <p className="muted">Warte, bis jemand beitritt.</p>}
        <div className="pixel-intro__actions">
          <button className="btn btn-secondary" onClick={() => send("lobby")}>Zur Spielauswahl</button>
          <button className="btn btn-game" disabled={!state.canStart} onClick={() => send("start_color")}>Start</button>
        </div>
      </> : <p role="status" className="pixel-intro__waiting">Die Spielleitung startet die Runde.</p>}
    </div>
  );
}

function Countdown({ deadline, serverNow }) {
  const [seconds, setSeconds] = useState(Math.ceil((deadline - serverNow) / 1000));
  useEffect(() => {
    const end = Date.now() + deadline - serverNow;
    const tick = () => setSeconds(Math.max(0, Math.ceil((end - Date.now()) / 1000)));
    tick();
    const timer = setInterval(tick, 150);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [deadline, serverNow]);
  return <strong role="timer" className="gc-clock" data-urgent={seconds <= 10}>{seconds} s</strong>;
}

function Mixer({ color, change, flush }) {
  const { h, s } = color;
  const tracks = [
    ["h", "Farbton", 360, "red, yellow, lime, cyan, blue, magenta, red"],
    ["s", "Sättigung", 100, `#808080, hsl(${h} 100% 50%)`],
    ["l", "Helligkeit", 100, `black, hsl(${h} ${s}% 50%), white`],
  ];
  return (
    <div className="gc-mixer">
      {tracks.map(([key, label, max, stops]) => (
        <label key={key}>{label}
          <input type="range" min="0" max={max} value={color[key]}
            style={{ "--track": `linear-gradient(to right, ${stops})` }}
            onChange={event => change({ ...color, [key]: event.target.valueAsNumber })}
            onPointerUp={flush} onBlur={flush} />
        </label>
      ))}
    </div>
  );
}

function Guess({ state, send, admin }) {
  const { mine, motif, submittedCount, total } = state;
  const [color, setColor] = useState(mine?.color);
  const pending = useRef(null);
  const timer = useRef(null);
  const [sending, setSending] = useState(false);
  const submitted = mine?.submitted;
  const status = `${submittedCount} von ${total} abgegeben`;

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = null;
    if (pending.current) send("color_draft", pending.current);
    pending.current = null;
  }, [send]);

  useEffect(() => {
    const hide = () => { if (document.hidden) flush(); };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", flush);
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", flush);
    };
  }, [flush]);

  // Retry the same immutable choice if the connection changes during submission.
  useEffect(() => {
    if (!sending || submitted) return;
    const retry = setTimeout(() => send("submit_color", color), 1200);
    return () => clearTimeout(retry);
  }, [sending, submitted, send, color]);

  function change(next) {
    setColor(next);
    pending.current = next;
    if (timer.current === null) timer.current = setTimeout(flush, 150);
  }

  function submit() {
    setSending(true);
    clearTimeout(timer.current);
    pending.current = null;
    send("submit_color", color);
  }

  return (
    <div className={mine ? "gc-play" : "gc-play gc-watch"}>
      <Countdown deadline={state.deadline} serverNow={state.serverNow} />
      <h3>{motif.name}{motif.area && <small className="gc-area"> · {motif.area}</small>}</h3>
      <Motif motif={motif} color={mine ? hsl(mine.submitted ? mine.color : color) : "#808080"} />
      {mine && !submitted && !sending && <>
        <Mixer color={color} change={change} flush={flush} />
        <button className="btn btn-game" onClick={submit}>Farbe abgeben</button>
      </>}
      {sending && !submitted && <p role="status">Farbe wird übermittelt …</p>}
      {mine && submitted && <div role="status"><strong>Farbe abgegeben</strong><p className="muted">{status}</p></div>}
      {!mine && <>
        <strong>{status}</strong>
        {admin ? <ul className="player-chips">
          {state.submittedNames.map(name => <li className="player-chip" key={name}>{name}</li>)}
        </ul> : <p className="muted">Du spielst ab der nächsten Runde mit.</p>}
      </>}
    </div>
  );
}

function Results({ state, admin, send, onLeaderboard }) {
  const last = state.round === state.maxRounds;
  return (
    <div className="gc-results">
      <div className="gc-reference">
        <h3>{state.motif.name} · Original</h3>
        <Motif motif={state.motif} color={state.original} />
      </div>
      <ol className="gc-grid" aria-live="polite">
        {state.results.slice().reverse().map(result => (
          <li key={result.id} data-rank={result.rank}>
            <div className="gc-caption"><b>{result.rank}.</b><strong>{result.name}</strong></div>
            <Motif motif={state.motif} color={hsl(result.color)} />
            <div className="gc-score">
              <strong>{percent.format(result.similarity)} %</strong>
              <span>+{result.points} {result.points === 1 ? "Punkt" : "Punkte"}</span>
            </div>
          </li>
        ))}
      </ol>
      {state.screen === "results" && admin && (
        <div className="gc-actions">
          {!last && <button className="btn btn-game" disabled={!state.canStart} onClick={() => send("next_color")}>Nächste Runde</button>}
          <button className="btn btn-secondary" onClick={onLeaderboard}>Rangliste</button>
          <button className={last ? "btn btn-game" : "btn btn-quiet"} onClick={() => send("end_color")}>
            {last ? "Zum Endstand" : "Spiel beenden"}
          </button>
        </div>
      )}
    </div>
  );
}

export default function GuessColor({ state, socket, admin = false, onLeaderboard }) {
  const send = useCallback((action, color) => {
    socket.emit(admin ? "admin_action" : "player_action", { action, roundId: state.roundId, color });
  }, [admin, socket, state.roundId]);
  if (state.screen === "intro") return <Intro state={state} admin={admin} send={send} />;
  if (state.screen === "guess") return <Guess state={state} admin={admin} send={send} />;
  return <Results state={state} admin={admin} send={send} onLeaderboard={onLeaderboard} />;
}
