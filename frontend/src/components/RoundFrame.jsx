import GameSymbol from "./GameSymbol";
import { euro } from "../lib/quizpoker";
import { gameDefinition } from "../lib/games";

export default function RoundFrame({ gameState, role, children }) {
  const game = gameDefinition(gameState);
  if (!game || gameState.screen === "end") return children;
  const showPot = game.id === "quizpoker" && !gameState.paused &&
    !["intro", "writing", "fallback", "exhausted"].includes(gameState.screen);
  let progress = role === "host" ? "Spielleiter" : "Du spielst mit";
  if (game.id === "quizpoker") progress = gameState.screen === "intro" ? "Vorbereitung" : gameState.screen === "writing" ? "Eigene Fragen" : "Spielgeld";
  else if (["estimate", "whatis", "montagsmaler", "guesscolor"].includes(game.id) && gameState.screen === "intro") progress = "Vorbereitung";
  else if (game.id === "estimate") progress = `Frage ${gameState.questionNumber} von ${gameState.totalQuestions}`;
  else if (gameState.round && gameState.maxRounds) progress = `Runde ${gameState.round} von ${gameState.maxRounds}`;
  else if (game.id === "pixel") progress = gameState.screen === "intro" ? "Vorbereitung" : `Bild ${gameState.currentImage} von ${gameState.totalImages}${gameState.imageStep === 3 ? " · Aufgelöst" : gameState.buzzedPlayer ? " · Pausiert" : ""}`;
  else if (game.id === "whois") progress = gameState.hintStep >= 4 ? "Auflösung" : `Hinweis ${(gameState.hintStep ?? 0) + 1} von 4`;
  else if (gameState.screen === "results") progress = "Ergebnis";
  else if (gameState.screen === "selection_screen" || gameState.screen === "select") progress = "Abstimmung";
  return (
    <section className="game-surface" data-game={game.id} data-screen={gameState.screen} style={{ "--game-accent": game.color }}>
      <header className="round-heading">
        <div className="round-heading__title"><GameSymbol type={game.symbol} /><h2>{game.title}</h2></div>
        {showPot ? <span className="qp-pot">Pot: <strong>{euro(gameState.pot)}</strong></span>
          : <span className="round-progress">{progress}</span>}
      </header>
      {children}
    </section>
  );
}
