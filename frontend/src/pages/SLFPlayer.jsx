import { useEffect, useRef, useState } from "react";
import { rankBy } from "../lib/ranking";
import "./slf.css";

const points = { wrong: 0, dup: 1, correct: 2 };

function Intro({ state, admin, send }) {
  const count = state.categories.length;
  return (
    <div className="round-content pixel-intro compact-intro slf-intro">
      <p className="muted">{state.maxRounds} {state.maxRounds === 1 ? "Runde" : "Runden"} · {count} {count === 1 ? "Kategorie" : "Kategorien"}</p>
      <article className="answer-panel slf-example" aria-label="Beispiel">
        <div><span className="muted">Buchstabe</span><strong>B</strong></div>
        <dl>
          <dt>Stadt</dt><dd>Berlin</dd>
          <dt>Land</dt><dd>Belgien</dd>
          <dt>Fluss</dt><dd>Brahmaputra</dd>
        </dl>
      </article>
      <ol className="pixel-intro__rules">
        <li>Ein zufälliger Buchstabe wird ausgelost.</li>
        <li>Fülle die Kategorien aus.</li>
        <li>Sobald jemand fertig ist, bleiben allen noch <strong>{state.graceSeconds} Sekunden</strong>.</li>
        <li>Bewertet gemeinsam eure Antworten.</li>
      </ol>
      <div className="pixel-intro__points" aria-label="Punktevergabe">
        <div><strong>0 Punkte</strong><span>Falsch oder leer</span></div>
        <div><strong>1 Punkt</strong><span>Mehrfach genannt</span></div>
        <div><strong>2 Punkte</strong><span>Einzigartige richtige Antwort</span></div>
      </div>
      {admin ? (
        <div className="pixel-intro__actions">
          <button className="btn btn-secondary" onClick={() => send("lobby")}>Zur Spielauswahl</button>
          <button className="btn btn-game" onClick={() => send("start_slf")}>Start</button>
        </div>
      ) : <p className="pixel-intro__waiting" role="status">Der Spielleiter startet die Runde.</p>}
    </div>
  );
}

function LetterDraw({ animation, serverNow, letter }) {
  const { letters, startAt, durationMs } = animation;
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const start = performance.now() - (serverNow - startAt);
    const tick = () => {
      const elapsed = Math.max(0, performance.now() - start);
      const progress = Math.min(1, elapsed / (durationMs - 300));
      setIndex(Math.floor(letters.length * (1 - (1 - progress) ** 2)));
      if (progress === 1) clearInterval(timer);
    };
    const timer = setInterval(tick, 30);
    tick();
    return () => clearInterval(timer);
  }, [letters, durationMs, startAt, serverNow]);
  const final = index >= letters.length;
  return (
    <div className="slf-draw">
      <p className="muted" role="status">{final ? "Dein Buchstabe" : "Buchstabe wird ausgelost …"}</p>
      <strong className="slf-letter" data-final={final} aria-hidden={!final}>{final ? letter : letters[index]}</strong>
    </div>
  );
}

function Input({ state, playerId, send }) {
  const { categories, submissions, letter, graceRemaining, finishedCount, activeCount } = state;
  const own = submissions[playerId];
  const [answers, setAnswers] = useState(() => own?.answers ?? {});
  const change = (category, value) => {
    const next = { ...answers, [category]: value };
    setAnswers(next);
    send("slf_submit", { answers: next });
  };
  return (
    <>
      <div className="slf-letters">
        <strong className="slf-letter" aria-label={"Buchstabe " + letter}>{letter}</strong>
        {graceRemaining !== null && <strong className="slf-countdown" role="timer"
          data-urgent={graceRemaining <= 3}>{graceRemaining} s</strong>}
      </div>
      <div className="slf-fields">
        {categories.map(cat => (
          <label key={cat}>{cat}
            <input aria-label={cat} value={answers[cat] ?? ""} disabled={own?.finished}
              onChange={event => change(cat, event.target.value)} maxLength={1000}
              autoComplete="off" placeholder={cat + " mit " + letter + " …"} />
          </label>
        ))}
      </div>
      {own?.finished ? <p className="slf-ready" role="status">✓ Du bist fertig.</p>
        : <button className="btn btn-game" onClick={() => send("slf_finish", { answers })}>Fertig</button>}
      <p className="muted slf-progress" role="status">{finishedCount}/{activeCount} fertig</p>
    </>
  );
}

function Review({ state, playerId, admin, send }) {
  const { currentCategory: category, reviewIndex, categories, letter, reviewPlayers, submissions, marks } = state;
  return (
    <>
      <div className="slf-heading">
        <p className="muted">Kategorie {reviewIndex + 1}/{categories.length} · Buchstabe {letter}</p>
        <h1>{category}</h1>
      </div>
      <ul className="slf-cards">
        {reviewPlayers.map(player => {
          const value = submissions[player.id]?.answers[category]?.trim();
          const mark = marks[category][player.id];
          return (
            <li key={player.id} data-self={playerId === player.id}>
              <div className="slf-answer">
                <span>{player.name}{playerId === player.id && " (Du)"}</span>
                <strong>{value || "–"}</strong>
              </div>
              {admin ? (
                <div className="slf-marks" role="group" aria-label={"Bewertung für " + player.name}>
                  {Object.entries(points).map(([grade, value]) => (
                    <button key={grade} className="btn btn-quiet" data-mark={grade} aria-pressed={mark === grade}
                      aria-label={player.name + " · " + value + (value === 1 ? " Punkt" : " Punkte")}
                      onClick={() => send("slf_mark", { category, playerId: player.id, mark: grade })}>{value}</button>
                  ))}
                </div>
              ) : <strong className="slf-grade" data-mark={mark}>{points[mark]} P.</strong>}
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Results({ state, playerId }) {
  const ranking = rankBy(state.roundResults, player => player.roundPoints);
  return (
    <>
      <div className="slf-heading">
        <p className="muted">Buchstabe {state.letter}</p>
        <h1>Rundenergebnis</h1>
      </div>
      <ol className="slf-cards slf-results">
        {ranking.map(player => (
          <li key={player.id} data-top={player.rank === 1} data-self={playerId === player.id}>
            <strong>{player.rank}.</strong>
            <div className="slf-answer">
              <strong>{player.name}{playerId === player.id && " (Du)"}</strong>
              <span>{player.points} Punkte gesamt</span>
            </div>
            <strong className="slf-earned">+{player.roundPoints}</strong>
          </li>
        ))}
      </ol>
    </>
  );
}

function AdminControls({ state, send, toggleLeaderboard }) {
  const { screen, reviewIndex, categories, round, maxRounds } = state;
  const last = reviewIndex === categories.length - 1;
  return (
    <footer className="slf-controls">
      {screen === "input" && <>
        <button className="btn btn-quiet" disabled={!state.canReroll} onClick={() => send("slf_reroll")}>Neu auslosen</button>
        <button className="btn btn-quiet" onClick={() => send("slf_lock")}>Eingabe stoppen</button>
      </>}
      {screen === "review" && <>
        {reviewIndex > 0 && <button className="btn btn-quiet" onClick={() => send("slf_prev_category")}>Zurück</button>}
        <button className="btn btn-game" onClick={() => send(last ? "slf_finalize_round" : "slf_next_category")}>
          {last ? "Rundenergebnis" : "Nächste Kategorie"}
        </button>
      </>}
      {screen === "results" && <button className="btn btn-game" onClick={() => send("slf_next_round")}>
        {round === maxRounds ? "Zum Endstand" : "Nächste Runde"}
      </button>}
      <button className="btn btn-quiet icon-button" aria-label="Rangliste" title="Rangliste" aria-haspopup="dialog"
        onClick={() => toggleLeaderboard(true)}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
          strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M7 3h10v5c0 4-2 7-5 7s-5-3-5-7V3Zm0 2H3v2a5 5 0 0 0 5 5m9-7h4v2a5 5 0 0 1-5 5m-6 3v4m-4 2h8m-6-2h4" />
        </svg>
      </button>
      <button className="btn btn-quiet slf-leave" onClick={() => {
        if (window.confirm("Willst du das Spiel wirklich verlassen?")) send("lobby");
      }}>Verlassen</button>
    </footer>
  );
}

export default function SLFPlayer({ gameState: state, socket, playerId, admin = false, toggleLeaderboard }) {
  const areaRef = useRef(null);
  const { screen, roundId, reviewIndex } = state;
  const canType = screen === "input" && !state.submissions[playerId]?.finished;
  useEffect(() => {
    const area = areaRef.current;
    const viewport = window.visualViewport;
    if (!canType || !area || !viewport) return;
    let fullHeight = window.innerHeight;
    let open = false;
    const update = () => {
      const focused = area.contains(document.activeElement);
      if (!focused && !open) fullHeight = window.innerHeight;
      open = viewport.scale < 1.1 && viewport.height < fullHeight - 100 && (focused || open);
      area.dataset.keyboard = String(open);
      if (open) {
        area.style.setProperty("--slf-height", viewport.height + "px");
        area.style.setProperty("--slf-top", viewport.offsetTop + "px");
        if (focused && document.activeElement.matches("input")) document.activeElement.scrollIntoView({ block: "nearest" });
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
  }, [canType]);

  const send = (action, data) => socket.emit(admin ? "admin_action" : "player_action", { action, roundId, reviewIndex, ...data });
  if (screen === "intro") return <Intro state={state} admin={admin} send={send} />;
  return (
    <div className="round-content slf-round" ref={areaRef} data-phase={screen}>
      <div className="slf-scroll" key={screen + reviewIndex}>
        <section className="slf-content">
          {screen === "draw" && <LetterDraw animation={state.animation} serverNow={state.serverNow} letter={state.letter} />}
          {screen === "input" && <Input state={state} playerId={playerId} send={send} />}
          {screen === "review" && <Review state={state} playerId={playerId} admin={admin} send={send} />}
          {screen === "results" && <Results state={state} playerId={playerId} />}
        </section>
      </div>
      {admin && <AdminControls state={state} send={send} toggleLeaderboard={toggleLeaderboard} />}
    </div>
  );
}
