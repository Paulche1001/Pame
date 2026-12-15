import Scoreboard from "../components/Scoreboard";
export default function EndAdmin({ gameState, socket }) {
  if (!gameState) return <p role="status">Lade Spielstand …</p>;
  return <Scoreboard title="Punktestand" players={gameState.players || []}>{gameState.mode === "montagsmaler" && <button className="btn btn-game" onClick={() => socket.emit("admin_action", { action: "restart_montags", sessionId: gameState.sessionId })}>Weitere Partie</button>}<button className="btn btn-primary" onClick={() => socket.emit("admin_action", { action: "lobby" })}>Lobby</button></Scoreboard>;
}
