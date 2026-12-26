import WhatIsIntro from "../components/WhatIsIntro";
import WhatIsPlayer from "./WhatIsPlayer";

export default function WhatIsAdmin({ gameState, socket, toggleLeaderboard, timer }) {
  if (!gameState) return <p>Warte …</p>;
  if (gameState.screen === "intro") {
    return <WhatIsIntro totalQuestions={gameState.totalQuestions} socket={socket} isAdmin />;
  }

  const { hostId, screen, submittedCount, voteCount, players } = gameState;
  const writing = screen === "fake";
  const leave = () => {
    if (window.confirm("Willst du das Spiel wirklich verlassen?")) {
      socket.emit("admin_action", { action: "lobby" });
    }
  };

  return (
    <WhatIsPlayer gameState={gameState} socket={socket} playerId={hostId} timer={timer} isAdmin>
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-secondary" onClick={() => toggleLeaderboard(true)}>Rangliste</button>
        {timer === null && (
          <button className="btn btn-success" onClick={() => socket.emit("admin_start_timer", 5)}>
            Timer starten
          </button>
        )}
        <button className="btn btn-danger" onClick={leave}>Verlassen</button>
      </div>
      <p className="muted" role="status">
        {writing ? submittedCount : voteCount} von {players.length} haben {writing ? "geantwortet" : "abgestimmt"}.
      </p>
      <button className="btn btn-game" onClick={() => socket.emit("admin_action", { action: writing ? "reveal" : "next" })}>
        {writing ? "Abstimmung starten" : "Nächste Frage"}
      </button>
    </WhatIsPlayer>
  );
}
