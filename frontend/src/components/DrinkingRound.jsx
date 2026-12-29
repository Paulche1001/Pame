import { formatEstimate } from "../lib/estimate";

function EstimateResults({ gameState, participantName }) {
  const { estimateRanking, correctAnswer, unit, sips } = gameState;
  const sipText = sips + (sips === 1 ? " Schluck" : " Schlücke");
  const withUnit = value => value == null ? "–" : formatEstimate(value) + (unit ? " " + unit : "");

  return (
    <div className="drink-estimate drink-estimate-results">
      <div className="drink-result" role="status">
        <p className="eyebrow">Richtige Antwort:</p>
        <p className="drink-result__answer">{withUnit(correctAnswer)}</p>
      </div>
      {estimateRanking.length > 0 ? (
        <ol className="drink-ranking">
          {estimateRanking.map(({ name, estimate }, index) => {
            const own = name === participantName;
            return (
              <li key={name} data-self={own}>
                <span>{index + 1}. {name}{own && " (Du)"}</span>
                <strong>{withUnit(estimate)}</strong>
                {index === 0 && <small className="drink-give">{sipText} verteilen</small>}
                {index === estimateRanking.length - 1 && <small className="drink-take">{sipText} trinken</small>}
              </li>
            );
          })}
        </ol>
      ) : <p className="muted">Keine Schätzungen vorhanden.</p>}
    </div>
  );
}

export default function DrinkingRound({ gameState, participantName, answer, submitted, onAnswerChange, onSubmit, onSelect, onReveal, onNext }) {
  const { questKind, allPlayer = [], selectedPlayers = {}, voted, topPlayers = [], voteCount, playerEstimates = {}, sips } = gameState;
  const sipLabel = sips === 1 ? "Schluck" : "Schlücke";
  const selectedName = Object.hasOwn(selectedPlayers, participantName) ? selectedPlayers[participantName] : null;

  return (
    <>
      {questKind === "werwuerde" && (!voted ? (
        <fieldset className="drink-voting" disabled={!!selectedName}>
          <legend className="sr-only">Wen wählst du?</legend>
          <p className="drink-progress" role="status">{voteCount} von {allPlayer.length} Stimmen</p>
          <ul className="drink-choices">
            {allPlayer.map(name => (
              <li key={name}>
                <label className="drink-choice" data-selected={selectedName === name}>
                  <span className="drink-choice__name">{name}</span>
                  <span className="drink-choice__control">
                    <input type="radio" name="player" aria-label={name} checked={selectedName === name} onChange={() => onSelect(name)} />
                    <span className="drink-choice__dot" aria-hidden="true" />
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      ) : (
        <div className="drink-result" role="status">
          <p className="eyebrow">Ergebnis</p>
          <p className="drink-result__text">{topPlayers.length === 1
            ? <><strong>{topPlayers[0]}</strong> muss {sips} {sipLabel} trinken!</>
            : topPlayers.length > 1
              ? <><strong>{topPlayers.slice(0, -1).join(", ")} und {topPlayers.at(-1)}</strong> müssen {sips} {sipLabel} trinken!</>
              : "Niemand wurde gewählt."}</p>
        </div>
      ))}

      {questKind === "schaetz" && (!voted ? (
        <div className="drink-estimate">
          <p className="drink-progress">{Object.keys(playerEstimates).length} von {allPlayer.length} Schätzungen</p>
          <label className="field">Deine Schätzung<input type="number" aria-label="Deine Schätzung" disabled={submitted} value={answer} onChange={event => onAnswerChange(event.target.value)} /></label>
          <button type="button" className="btn btn-game" disabled={submitted || answer === ""} onClick={onSubmit}>Absenden</button>
          {submitted && <p className="muted" role="status">Deine Schätzung ist dabei.</p>}
        </div>
      ) : (
        <EstimateResults gameState={gameState} participantName={participantName} />
      ))}

      {onReveal && <footer className="drink-actions"><button type="button" className="btn btn-game" onClick={voted ? onNext : onReveal}>{voted ? "Nächste Aufgabe" : "Auflösen"}</button></footer>}
    </>
  );
}
