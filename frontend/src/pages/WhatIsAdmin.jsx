import WhatIsPlayer from "./WhatIsPlayer";

export default function WhatIsAdmin({ gameState, socket, toggleLeaderboard, timer }) {
  return <WhatIsPlayer gameState={gameState} socket={socket} playerId={gameState?.hostId}
    timer={timer} isAdmin toggleLeaderboard={toggleLeaderboard} />;
}
