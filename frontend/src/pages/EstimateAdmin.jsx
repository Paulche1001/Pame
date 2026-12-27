import EstimateIntro from "../components/EstimateIntro";
import EstimateRound from "../components/EstimateRound";
import { formatEstimate } from "../lib/estimate";

export default function EstimateAdmin({ gameState, socket, toggleLeaderboard }) {
  if (gameState.screen === "intro") {
    return <EstimateIntro totalQuestions={gameState.totalQuestions} socket={socket} isAdmin />;
  }
  const { revealed, answers, correctAnswer, unit } = gameState;
  const send = action => socket.emit("admin_action", { action });
  function leave() {
    if (window.confirm("Willst du das Spiel wirklich verlassen?")) send("lobby");
  }

  return (
    <EstimateRound state={gameState}>
      {!revealed && <>
        <p className="estimate-preview">
          Richtige Antwort: <strong>{formatEstimate(correctAnswer)}{unit && " " + unit}</strong>
        </p>
        <ul className="estimate-submissions">
          {Object.entries(answers).map(([id, entry]) => (
            <li key={id}><span>{entry.name}</span><strong>{formatEstimate(entry.answer)}</strong></li>
          ))}
        </ul>
      </>}
      <div className="estimate-actions">
        <button className="btn btn-game" onClick={() => send(revealed ? "next" : "reveal")}>
          {revealed ? "Nächste Frage" : "Antworten aufdecken"}
        </button>
        {revealed && <button className="btn btn-secondary" onClick={() => toggleLeaderboard(true)}>Rangliste</button>}
        <button className="btn btn-quiet" onClick={leave}>Verlassen</button>
      </div>
    </EstimateRound>
  );
}
