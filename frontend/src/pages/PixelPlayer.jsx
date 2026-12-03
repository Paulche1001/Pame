import PixelImage from "../components/PixelImage";
import PixelIntro from "../components/PixelIntro";

export default function PixelPlayer({ gameState, socket, playerId }) {
  if (gameState.screen === "intro") return <PixelIntro totalImages={gameState.totalImages} />;
  const { image, imageStep, pixelReveal, buzzedPlayer, blockedPlayers } = gameState;
  const iAmBlocked = blockedPlayers?.includes(playerId);
  const iAmBuzzed = buzzedPlayer?.id === playerId;
  return <div className="round-content">
    <PixelImage src={image} reveal={pixelReveal} resolved={imageStep === 3} credit={imageStep === 3 ? gameState.imageCredit : undefined} />
    {iAmBuzzed && <p role="status" className="text-green-400 font-bold">Du hast gebuzzert! Das Bild pausiert.</p>}
    {buzzedPlayer && !iAmBuzzed && <p role="status">{buzzedPlayer.name} hat gebuzzert! Das Bild pausiert.</p>}
    {iAmBlocked && <p className="text-red-300 font-bold">Du bist für dieses Bild gesperrt.</p>}
    {!buzzedPlayer && !iAmBlocked && imageStep < 3 && <button className="btn btn-game" onClick={() => socket.emit("player_action", { action: "buzz", playerId })}>BUZZ!</button>}
  </div>;
}
