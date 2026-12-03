import PixelImage from "../components/PixelImage";
import PixelIntro from "../components/PixelIntro";

export default function PixelAdmin({ gameState, socket, toggleLeaderboard }) {
  if (!gameState) return <p>Warte auf Spielstart …</p>;
  if (gameState.screen === "intro") return <PixelIntro totalImages={gameState.totalImages} socket={socket} isAdmin />;
  const { title, imageStep, image, pixelReveal, buzzedPlayer, blockedPlayers } = gameState;
  const resolved = imageStep === 3;

  return <div className="round-content">
    <div className="round-actions">
      <button className="btn btn-quiet" onClick={() => { if (window.confirm("Willst du das Spiel wirklich verlassen?")) socket.emit("admin_action", { action: "lobby" }); }}>Verlassen</button>
      {resolved && <button className="btn btn-secondary" onClick={() => toggleLeaderboard(true)}>Rangliste</button>}
    </div>
    <p className="answer-preview">Gesuchtes Motiv: <strong>{title}</strong></p>
    <PixelImage src={image} reveal={pixelReveal} resolved={resolved} credit={gameState.imageCredit} />
    {buzzedPlayer ? <div className="answer-panel">
      <h3>{buzzedPlayer.name} hat gebuzzert!</h3>
      <p className="muted mt-2 mb-4">Die Entpixelung pausiert.</p>
      <div className="round-actions">
        <button className="btn btn-success" onClick={() => socket.emit("admin_action", "correct")}>✔ Richtig</button>
        <button className="btn btn-danger" onClick={() => socket.emit("admin_action", "wrong")}>✘ Falsch</button>
      </div>
    </div> : <button className="btn btn-game" onClick={() => socket.emit("admin_action", resolved ? "next_image" : "reveal_image")}>{resolved ? "Nächstes Bild" : "Auflösen"}</button>}
    {blockedPlayers?.length > 0 && <p className="muted">Gesperrte Spieler: {blockedPlayers.length}</p>}
  </div>;
}
