import { useEffect, useState } from "react";
import GameSymbol from "../components/GameSymbol";
import "./imposter.css";

function Intro({ state, admin, send }) {
  const ready = state.allPlayer.length >= 3;
  return (
    <div className="round-content pixel-intro compact-intro imposter-intro">
      <p className="muted">{state.allPlayer.length} Mitspielende · {state.imposterCount} Imposter</p>
      <div className="imposter-examples" aria-label="Beispiel">
        <div className="imposter-crew">
          <strong>Crewmate</strong>
          <span>Geheimes Wort</span>
          <b>Pizza</b>
        </div>
        <div className="imposter-traitor">
          <strong>Imposter</strong>
          <span>{state.helpWords ? "Hilfswort" : "Ohne Hilfswort"}</span>
          <b>{state.helpWords ? "Ofen" : "?"}</b>
        </div>
      </div>
      <ol className="pixel-intro__rules">
        <li>Sieh dir deine Rolle heimlich an.</li>
        <li>Gebt reihum Hinweise, ohne das Wort zu verraten.</li>
        <li>Stimmt ab, wer ein Imposter ist.</li>
      </ol>
      {!ready && <p role="status">Ihr braucht mindestens drei Mitspielende.</p>}
      {admin ? (
        <div className="pixel-intro__actions">
          <button className="btn btn-secondary" onClick={() => send("lobby")}>Zur Spielauswahl</button>
          <button className="btn btn-game" disabled={!ready} onClick={() => send("start_imposter")}>Start</button>
        </div>
      ) : <p className="pixel-intro__waiting" role="status">Der Spielleiter startet die Runde.</p>}
    </div>
  );
}

function RoleCard({ state, name, out }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const hide = () => setOpen(false);
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);
  const { isImposter, word, helpWord, firstPlayer } = state;
  const starts = firstPlayer === name;
  return (
    <>
      <button className="imposter-card" aria-expanded={open}
        aria-label={open ? "Rolle verbergen" : "Rolle anzeigen"} onClick={() => setOpen(!open)}>
        <span className="imposter-face imposter-cover" aria-hidden={open}>
          <GameSymbol type="imposter" />
          <strong>Deine Rolle</strong>
          <span>Zum Aufdecken antippen</span>
        </span>
        <span className={"imposter-face " + (isImposter ? "imposter-traitor" : "imposter-crew")} aria-hidden={!open}>
          <strong>{isImposter ? "Du bist Imposter" : "Du bist Crewmate"}</strong>
          <span>{isImposter ? (helpWord ? "Dein Hilfswort" : "Kein Hilfswort") : "Dein geheimes Wort"}</span>
          {(word || helpWord) && <b>{word || helpWord}</b>}
          <small>Zum Verbergen antippen</small>
        </span>
      </button>
      <p className="imposter-first" data-self={starts && !out}>
        {out ? "Du bist ausgeschieden." : starts ? "Du fängst an!" : firstPlayer ? firstPlayer + " fängt an!" : "Entscheidet, wer anfängt."}
      </p>
    </>
  );
}

function Avatar({ name }) {
  const initials = name.split(/\s+/).slice(0, 2).map(part => [...part][0]).join("");
  return <span className="imposter-avatar" aria-hidden="true">{initials}</span>;
}

function VoteBar({ result, candidate }) {
  const count = Object.hasOwn(result.counts, candidate) ? result.counts[candidate] : 0;
  return (
    <span className="imposter-count">
      <span className="imposter-track" aria-hidden="true">
        <span style={{ width: (100 * count / result.maxVotes) + "%" }} />
      </span>
      <strong aria-label={count + (count === 1 ? " Stimme" : " Stimmen")}>{count}</strong>
    </span>
  );
}

function Voting({ state, name, out, send }) {
  const { allPlayer, kicked, selectedPlayers, voteCount, activeCount, problemMessage, result } = state;
  const choice = Object.hasOwn(selectedPlayers, name) ? selectedPlayers[name] : null;
  const candidates = allPlayer.filter(candidate => !kicked.includes(candidate));
  return (
    <>
      <h1>{out ? "Du bist ausgeschieden." : "Wer ist der Imposter?"}</h1>
      <p className="muted" role="status">{voteCount}/{activeCount} haben abgestimmt</p>
      {problemMessage && <p className="imposter-note" role="alert">{problemMessage}.</p>}
      <div className="imposter-list">
        {candidates.map(candidate => (
          <button className="imposter-row" key={candidate} disabled={out} aria-pressed={choice === candidate}
            onClick={() => send("select_player", candidate)}>
            <Avatar name={candidate} />
            <span className="imposter-name">{candidate}{candidate === name && " (Du)"}</span>
            {result?.maxVotes > 0 && <VoteBar result={result} candidate={candidate} />}
            {choice === candidate && <span aria-hidden="true">✓</span>}
          </button>
        ))}
      </div>
      <p className="imposter-status" role="status">
        {out ? "Warte auf die Auswertung." : choice ? "Stimme abgegeben. Warte auf die Auswertung." : "Tippe auf einen Namen, um abzustimmen."}
      </p>
    </>
  );
}

function Results({ state, name }) {
  const { result, imposterWin, crewmatesWin, imposters, word } = state;
  const eliminated = result.winners[0];
  return (
    <>
      {imposterWin || crewmatesWin ? (
        <div className={"imposter-winner " + (imposterWin ? "imposter-traitor" : "imposter-crew")}>
          <h1>{imposterWin ? "Imposter gewinnen!" : "Crewmates gewinnen!"}</h1>
          <p>Imposter · <strong>{imposters.join(", ")}</strong></p>
          <p>Geheimes Wort · <strong>{word}</strong></p>
        </div>
      ) : <h1>{eliminated === name ? "Du bist ausgeschieden." : eliminated + " scheidet aus."}</h1>}
      <ul className="imposter-list" aria-label="Stimmen">
        {result.candidates.map(candidate => (
          <li className="imposter-row" key={candidate} data-out={candidate === eliminated}>
            <Avatar name={candidate} />
            <span className="imposter-name">{candidate}{candidate === name && " (Du)"}</span>
            <VoteBar result={result} candidate={candidate} />
          </li>
        ))}
      </ul>
    </>
  );
}

function Controls({ state, send }) {
  const { screen, imposterWin, crewmatesWin, players, voteCount } = state;
  const voting = screen === "selection_screen";
  const finished = imposterWin || crewmatesWin;
  const canRestart = players.length >= 2;
  return (
    <footer className="imposter-controls">
      {screen === "imposter_screen" && <button className="btn btn-game" onClick={() => send("start_selection")}>Abstimmung</button>}
      {voting && <button className="btn btn-game" disabled={!voteCount} onClick={() => send("vote_imposter")}>Abstimmung auswerten</button>}
      {(voting || screen === "results") && <>
        {!finished && <button className={voting ? "btn btn-quiet" : "btn btn-game"} onClick={() => send("keep_playing")}>Weiter</button>}
        <button className={finished ? "btn btn-game" : "btn btn-quiet"} disabled={!canRestart} onClick={() => send("next_round")}>Nächste Runde</button>
        {!canRestart && <p className="muted">Für die nächste Runde braucht ihr drei Mitspielende.</p>}
      </>}
      <button className="btn btn-quiet imposter-leave" onClick={() => {
        if (window.confirm("Willst du das Spiel wirklich verlassen?")) send("lobby");
      }}>Verlassen</button>
    </footer>
  );
}

export default function ImposterPlayer({ gameState: state, socket, playerId, admin = false }) {
  const name = admin ? state.adminName : state.players.find(player => player.id === playerId)?.name;
  const send = (action, value) => socket.emit(admin ? "admin_action" : "player_action", { action, value });
  if (state.screen === "intro") return <Intro state={state} admin={admin} send={send} />;
  const out = state.kicked?.includes(name);
  return (
    <div className="round-content imposter-round">
      <div className="imposter-scroll">
        <section className="imposter-content">
          {state.screen === "waiting" && <p role="status">Du spielst ab der nächsten Runde mit.</p>}
          {state.screen === "imposter_screen" && <RoleCard state={state} name={name} out={out} />}
          {state.screen === "selection_screen" && <Voting state={state} name={name} out={out} send={send} />}
          {state.screen === "results" && <Results state={state} name={name} />}
        </section>
      </div>
      {admin && <Controls state={state} send={send} />}
    </div>
  );
}
