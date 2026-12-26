import { useState } from "react";
import WhatIsIntro from "../components/WhatIsIntro";

export default function WhatIsPlayer({ gameState, socket, playerId, timer, isAdmin = false, children }) {
  const [input, setInput] = useState("");
  if (!gameState) return <p>Warte …</p>;
  if (gameState.screen === "intro") return <WhatIsIntro totalQuestions={gameState.totalQuestions} />;

  const { screen, question, answers, revealedAnswers, votes, players, correctAnswerId } = gameState;
  const writing = screen === "fake";
  const hasRevealStarted = Object.keys(revealedAnswers).length > 0;
  const participate = (action, value) => {
    socket.emit(isAdmin ? "admin_action" : "player_action", { action, value });
  };

  function submit(event) {
    event.preventDefault();
    if (!input.trim()) return;
    participate("submit_fake", input);
    setInput("");
  }

  return (
    <div className="round-content">
      <h3>{writing ? "Erfinde eine überzeugende Antwort" : hasRevealStarted ? "Abstimmung beendet" : "Welche Antwort ist richtig?"}</h3>
      <p className="question-text">{question}</p>
      {timer !== null && <p className="text-yellow-400 font-bold text-xl">⏳ Zeit: {timer}s</p>}

      {writing && (answers[playerId] ? (
        <p className="text-gray-300 font-semibold">
          {isAdmin ? "Dein Bluff ist abgegeben." : "Antwort gesendet. Warte auf die Abstimmung."}
        </p>
      ) : (
        <form className="flex flex-col gap-2" onSubmit={submit}>
          <input aria-label="Deine Antwort" maxLength={1000} value={input} onChange={event => setInput(event.target.value)} />
          <button type="submit" disabled={!input.trim()} className="btn btn-game">Abschicken</button>
        </form>
      ))}

      {!writing && Object.entries(answers).map(([id, answer]) => {
        const revealed = revealedAnswers[id];
        const correct = id === correctAnswerId;
        const voters = players.filter(player => votes[player.id] === id).map(player => player.name);
        return (
          <div key={id} className="flex gap-2 items-center">
            <button
              type="button"
              disabled={hasRevealStarted}
              className={`answer-option min-w-0 ${correct ? "answer-option--correct" : ""}`}
              aria-pressed={votes[playerId] === id}
              onClick={() => participate("select_answer", id)}
            >
              <p className="font-bold">{answer.answer.toUpperCase()}</p>
              {revealed && (
                <div className="text-sm mt-1 text-gray-200">
                  {correct ? <p>✔ Richtige Antwort</p> : <p>von {answer.name}</p>}
                  {voters.length > 0 && <p className="mt-1">Gewählt von: {voters.join(", ")}</p>}
                </div>
              )}
            </button>
            {isAdmin && !revealed && (
              <button className="btn btn-secondary" aria-label={`Aufdecken: ${answer.answer}`}
                onClick={() => socket.emit("admin_action", { action: "reveal_answer", answerId: id })}>
                Aufdecken
              </button>
            )}
          </div>
        );
      })}
      {children}
    </div>
  );
}
