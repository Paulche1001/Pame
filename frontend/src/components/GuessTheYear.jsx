import "./guessTheYear.css";

function YearHints({ hints, hintStep }) {
  return (
    <ol className="year-hints" aria-label="Hinweise">
      {Array.from({ length: 4 }, (_, index) => (
        <li key={index} data-locked={index > hintStep}>
          <span className="year-hint-index">{index + 1}</span>
          {index <= hintStep ? <span>{hints[index]}</span> : (
            <span className="year-locked">
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="5" y="10" width="14" height="11" rx="3" />
                <path d="M8 10V7a4 4 0 0 1 8 0v3" />
              </svg>
              Gesperrt
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

function YearControls({ state, socket, toggleLeaderboard }) {
  const { hintStep, buzzedPlayer, blockedPlayers } = state;
  const resolved = hintStep === 4;
  const send = action => socket.emit("admin_action", action);
  function leave() {
    if (window.confirm("Willst du das Spiel wirklich verlassen?")) send("lobby");
  }
  return (
    <>
      {buzzedPlayer && <p className="year-buzz" role="status">{buzzedPlayer.name} hat gebuzzert!</p>}
      <div className="year-actions">
        {buzzedPlayer ? <>
          <button className="btn btn-success" onClick={() => send("correct")}>✔ Richtig</button>
          <button className="btn btn-danger" onClick={() => send("wrong")}>✘ Falsch</button>
        </> : resolved ? <>
          <button className="btn btn-game" onClick={() => send("next_hint")}>
            {state.round === state.maxRounds ? "Zum Endstand" : "Nächste Runde"}
          </button>
          <button className="btn btn-secondary" onClick={() => toggleLeaderboard(true)}>Rangliste</button>
        </> : <>
          {hintStep < 3 && <button className="btn btn-game" onClick={() => send("next_hint")}>Nächster Hinweis</button>}
          <button className={hintStep === 3 ? "btn btn-game" : "btn btn-secondary"} onClick={() => send("reveal_year")}>
            Auflösen
          </button>
        </>}
      </div>
      <div className="year-footer">
        {blockedPlayers.length > 0 && !resolved && <span>Gesperrt: {blockedPlayers.length}</span>}
        <button className="btn btn-quiet" onClick={leave}>Verlassen</button>
      </div>
    </>
  );
}

function PlayerControls({ state, playerId, socket }) {
  if (state.hintStep === 4) return null;
  if (state.buzzedPlayer?.id === playerId) {
    return <p className="year-buzz" role="status">Du hast gebuzzert! Nenne das Jahr.</p>;
  }
  if (state.blockedPlayers.includes(playerId)) {
    return <p className="year-blocked" role="status">Du bist für diese Runde gesperrt.</p>;
  }
  if (state.buzzedPlayer) {
    return <p className="year-buzz" role="status">{state.buzzedPlayer.name} hat gebuzzert!</p>;
  }
  return (
    <>
      <button className="btn btn-game" onClick={() => socket.emit("player_action", { action: "buzz" })}>BUZZ!</button>
    </>
  );
}

export default function GuessTheYear({ state, socket, playerId, admin = false, toggleLeaderboard }) {
  const resolved = state.hintStep === 4;
  return (
    <div className="round-content year-round">
      <h1>Welches Jahr wird gesucht?</h1>
      {resolved ? <strong className="year-answer" role="status">{state.title}</strong>
        : admin && <p className="year-preview">Lösung für die Spielleitung · <strong>{state.title}</strong></p>}
      <YearHints hints={state.hints} hintStep={state.hintStep} />
      {admin ? <YearControls state={state} socket={socket} toggleLeaderboard={toggleLeaderboard} />
        : <PlayerControls state={state} playerId={playerId} socket={socket} />}
    </div>
  );
}
