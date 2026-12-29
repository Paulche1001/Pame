import { useState } from "react";
import Scoreboard from "../components/Scoreboard";
import MontagsmalerSetup from "../components/MontagsmalerSetup";

export default function EndAdmin({ gameState, socket }) {
  const [showSetup, setShowSetup] = useState(false);
  if (!gameState) return <p role="status">Lade Spielstand …</p>;
  return <>
    <Scoreboard title="Punktestand" players={gameState.players || []}>
      {gameState.mode === "montagsmaler" && <button className="btn btn-game" onClick={() => setShowSetup(true)}>Weitere Partie</button>}
      <button className="btn btn-primary" onClick={() => socket.emit("admin_action", { action: "lobby" })}>Lobby</button>
    </Scoreboard>
    {showSetup && gameState.mode === "montagsmaler" && (
      <MontagsmalerSetup playerCount={gameState.participants.filter(player => player.connected).length}
        initialRounds={gameState.rounds} initialSeconds={gameState.drawSeconds}
        onClose={() => setShowSetup(false)}
        onStart={options => {
          socket.emit("admin_action", { action: "restart_montags", sessionId: gameState.sessionId, ...options });
          setShowSetup(false);
        }} />
    )}
  </>;
}
