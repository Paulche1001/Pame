import ImposterPlayer from "./ImposterPlayer";

export default function ImposterAdmin({ gameState, socket }) {
  return <ImposterPlayer gameState={gameState} socket={socket} admin />;
}
