import DrinkingGame from "../components/DrinkingGame";

export default function DrinkingAdmin({ gameState, socket }) {
  return <DrinkingGame gameState={gameState} socket={socket} participantName={gameState.adminName} admin />;
}
