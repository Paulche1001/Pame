import SLFPlayer from "./SLFPlayer";

export default function SLFAdmin({ gameState, socket, toggleLeaderboard }) {
  if (!gameState) return <p>Warte …</p>;
  return <SLFPlayer gameState={gameState} playerId={gameState.hostId} socket={socket}
    toggleLeaderboard={toggleLeaderboard} admin />;
}
