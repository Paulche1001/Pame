import DrawingCanvas from "./DrawingCanvas";
import { drawingDifficulties } from "../lib/montagsmaler";

const example = {
  id: "montags-example",
  revision: 0,
  strokes: [
    { id: "walls", color: "#181818", width: .025, points: [[.22, .45], [.22, .82], [.78, .82], [.78, .45]] },
    { id: "roof", color: "#e53935", width: .04, points: [[.13, .45], [.5, .15], [.87, .45], [.13, .45]] },
    { id: "door", color: "#795548", width: .03, points: [[.53, .82], [.53, .6], [.66, .6], [.66, .82]] },
    { id: "window", color: "#1e88e5", width: .025, points: [[.31, .56], [.43, .56], [.43, .68], [.31, .68], [.31, .56]] },
    { id: "grass", color: "#43a047", width: .03, points: [[.1, .84], [.9, .84]] },
  ],
};

function DrawingScore() {
  return (
    <details className="montags-scoring">
      <summary>Zeichnerpunkte nach Schwierigkeit und Treffern</summary>
      <p>Ohne Treffer gibt es 0 Punkte. Es zählen nur die Ratenden.</p>
      <table>
        <thead><tr><th>Begriff</th><th>Unter ½</th><th>Ab ½</th><th>Alle</th></tr></thead>
        <tbody>
          {Object.values(drawingDifficulties).map(({ label, maxPoints }) => (
            <tr key={label}><th scope="row">{label}</th><td>{maxPoints - 2}</td><td>{maxPoints - 1}</td><td>{maxPoints}</td></tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

export default function MontagsmalerIntro({ state, socket, isAdmin, emit }) {
  return (
    <div className="round-content pixel-intro compact-intro montags-intro">
      <p className="muted">{state.rounds} {state.rounds === 1 ? "Runde" : "Runden"} · {state.drawSeconds} Sek. pro Zeichnung</p>
      <figure className="montags-example">
        <DrawingCanvas drawing={example} socket={socket} enabled={false} label="Beispielzeichnung eines Hauses" />
        <figcaption>
          <span className="muted">Buchstabenhinweis</span>
          <strong className="montags-hint">H _ _ _</strong>
        </figcaption>
      </figure>
      <ol className="pixel-intro__rules">
        <li>Wähle einen von drei Begriffen.</li>
        <li>Zeichne, während die anderen im Chat raten.</li>
        <li>Jeder zeichnet einmal pro Runde.</li>
      </ol>
      <div className="pixel-intro__points montags-points" aria-label="Punktevergabe">
        <div><strong>3 / 2 / 1 Punkte</strong><span>Raten</span></div>
        <div><strong>0–5 Punkte</strong><span>Zeichnen</span></div>
      </div>
      <DrawingScore />
      {state.waitingForPlayers && <p role="status" className="muted">Warte auf einen Mitspieler.</p>}
      {isAdmin ? (
        <div className="pixel-intro__actions">
          <button className="btn btn-secondary" onClick={() => emit("lobby")}>Zur Spielauswahl</button>
          <button className="btn btn-game" disabled={state.waitingForPlayers} onClick={() => emit("start_montags")}>Start</button>
        </div>
      ) : <p className="pixel-intro__waiting" role="status">Der Spielleiter startet die Runde.</p>}
    </div>
  );
}
