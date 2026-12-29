import { useState } from "react";
import { games } from "../lib/games";
import { drawingTime } from "../lib/montagsmaler";
import GameSetupDialog from "./GameSetupDialog";

const game = games.find(item => item.id === "montagsmaler");

export default function MontagsmalerSetup({ playerCount, initialRounds = 2, initialSeconds = 90, onStart, onClose, disabled }) {
  const [rounds, setRounds] = useState(initialRounds);
  const [drawSeconds, setDrawSeconds] = useState(initialSeconds);
  const drawings = playerCount * rounds;
  return (
    <GameSetupDialog game={game} disabled={disabled} onClose={onClose}
      onStart={() => onStart({ rounds, drawSeconds })} startLabel="Zur Vorbereitung">
      <div className="montags-settings">
        <label className="field" htmlFor="montags-rounds">Rundenanzahl
          <select id="montags-rounds" value={rounds} onChange={event => setRounds(Number(event.target.value))}>
            {[1, 2, 3, 4, 5].map(round => <option key={round} value={round}>{round} {round === 1 ? "Runde" : "Runden"}</option>)}
          </select>
        </label>
        <label className="field" htmlFor="montags-time">
          <span>Zeichenzeit <strong>{drawSeconds} Sek.</strong></span>
          <input id="montags-time" aria-label="Zeichenzeit" aria-valuetext={drawSeconds + " Sekunden"}
            type="range" min={20} max={300} step={10} value={drawSeconds}
            onChange={event => setDrawSeconds(Number(event.target.value))} />
        </label>
      </div>
      <p className="montags-summary" role="status">
        <strong>{drawings} {drawings === 1 ? "Zeichnung" : "Zeichnungen"}</strong>
        <span>Maximal <strong>{drawingTime(drawings * drawSeconds)} Min.</strong> reine Zeichenzeit</span>
      </p>
    </GameSetupDialog>
  );
}
