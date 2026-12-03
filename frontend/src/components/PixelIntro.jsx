import PixelImage from "./PixelImage";

const example = "/pixel/example-apple.svg";
const exampleReveal = { durationMs: 30000, elapsedMs: 10000, running: false };

export default function PixelIntro({ totalImages, socket, isAdmin = false }) {
  return <div className="round-content pixel-intro">
    <header>
      <h3>So wird gespielt</h3>
      <p className="muted">{totalImages} {totalImages === 1 ? "Bild" : "Bilder"} · 30 Sekunden pro Bild</p>
    </header>
    <div className="pixel-intro__example" aria-label="Beispiel: Ein pixeliger Apfel wird erkennbar">
      <figure>
        <PixelImage src={example} reveal={exampleReveal} showProgress={false} />
        <figcaption>Am Anfang: pixelig</figcaption>
      </figure>
      <figure>
        <img src={example} alt="Ein roter Apfel als aufgelöstes Beispiel" width="320" height="240" />
        <figcaption>Aufgelöst: ein Apfel</figcaption>
      </figure>
    </div>
    <ol className="pixel-intro__rules">
      <li><strong>Erkenne das Motiv.</strong> Das Bild wird in 30 Sekunden immer klarer.</li>
      <li><strong>Drücke BUZZ!, sobald du es weißt.</strong> Das Bild und die Zeit pausieren für alle. Sag deine Antwort laut.</li>
      <li><strong>Die Spielleitung entscheidet.</strong> Richtig gibt Punkte. Bei einer falschen Antwort bist du für dieses Bild gesperrt; die anderen raten weiter.</li>
    </ol>
    <div className="pixel-intro__points" aria-label="Punkte für eine richtige Antwort nach Buzz-Zeit">
      <div><strong>3 Punkte</strong><span>Erste 10 Sekunden</span></div>
      <div><strong>2 Punkte</strong><span>Nächste 10 Sekunden</span></div>
      <div><strong>1 Punkt</strong><span>Letzte 10 Sekunden</span></div>
    </div>
    <p className="muted pixel-intro__note">Je früher du buzzerst, desto mehr Punkte gibt es. Pausen zählen nicht mit. Falsche Antworten kosten keine Punkte.</p>
    {isAdmin ? <div className="pixel-intro__actions">
      <button className="btn btn-quiet" onClick={() => socket.emit("admin_action", { action: "lobby" })}>Zur Spielauswahl</button>
      <button className="btn btn-game" onClick={() => socket.emit("admin_action", { action: "start_pixel" })}>Start</button>
    </div> : <p role="status" className="pixel-intro__waiting">Der Spielleiter startet die Runde.</p>}
  </div>;
}
