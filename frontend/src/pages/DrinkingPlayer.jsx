import DrinkingGame from "../components/DrinkingGame";

export default function DrinkingPlayer({ gameState, socket, playerId }) {
  const participant = gameState.players?.find(player => player.id === playerId);
  return <DrinkingGame gameState={gameState} socket={socket} participantName={participant?.name} />;
}
