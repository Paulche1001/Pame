import { useState } from "react";
import EstimateIntro from "../components/EstimateIntro";
import EstimateRound from "../components/EstimateRound";

export default function EstimatePlayer({ gameState, socket, playerId }) {
  const saved = gameState.answers?.[playerId]?.answer;
  const [answer, setAnswer] = useState(() => String(saved ?? ""));
  if (gameState.screen === "intro") return <EstimateIntro totalQuestions={gameState.totalQuestions} />;

  const submitted = saved !== undefined && answer !== "" && Number(answer) === saved;
  const valid = answer.trim() !== "" && Number.isFinite(Number(answer));
  function submit(event) {
    event.preventDefault();
    if (valid && !submitted) socket.emit("player_action", { action: "answer", value: Number(answer) });
  }

  return (
    <EstimateRound state={gameState} playerId={playerId}>
      <form className="estimate-form" onSubmit={submit}>
        <label htmlFor="estimate-value">Deine Schätzung</label>
        <div className="estimate-field">
          <input id="estimate-value" type="number" step="any" inputMode="decimal" autoComplete="off"
            value={answer} onChange={event => setAnswer(event.target.value)}
            aria-describedby={gameState.unit ? "estimate-unit" : undefined} />
          {gameState.unit && <span id="estimate-unit">{gameState.unit}</span>}
        </div>
        <button className="btn btn-game" disabled={!valid || submitted}>
          {submitted ? "Antwort gesendet" : "Antwort abgeben"}
        </button>
        {submitted && <p role="status" className="muted">Du kannst deinen Tipp bis zur Auflösung ändern.</p>}
      </form>
    </EstimateRound>
  );
}
