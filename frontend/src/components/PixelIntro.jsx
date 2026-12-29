import PixelImage from "./PixelImage";

const example = "/pixel/example-apple.svg";
const exampleReveal = { durationMs: 30000, elapsedMs: 10000, running: false };

export default function PixelIntro({ totalImages, socket, isAdmin = false }) {
  return <div className="round-content pixel-intro compact-intro">
    <p className="muted">{totalImages} {totalImages === 1 ? "Bild" : "Bilder"} · 30 Sekunden pro Bild</p>
    <div className="pixel-intro__example" aria-label="Beispiel: Ein pixeliger Apfel wird erkennbar">
      <figure>
        <PixelImage src={example} reveal={exampleReveal} showProgress={false} />
        <figcaption>Verpixelt</figcaption>
      </figure>
      <figure>
        <img src={example} alt="Ein roter Apfel als aufgelöstes Beispiel" width="320" height="240" />
        <figcaption>Aufgelöst</figcaption>
      </figure>
    </div>
    <ol className="pixel-intro__rules">
      <li>Das Bild wird immer klarer.</li>
      <li>Drücke <strong>BUZZ!</strong> und sag die Lösung laut.</li>
      <li>Bei einem Fehler setzt du für dieses Bild aus.</li>
    </ol>
    <div className="pixel-intro__points" aria-label="Punkte für eine richtige Antwort nach Buzz-Zeit">
      <div><strong>3 Punkte</strong><span>Erste 10 s</span></div>
      <div><strong>2 Punkte</strong><span>Nächste 10 s</span></div>
      <div><strong>1 Punkt</strong><span>Letzte 10 s</span></div>
    </div>
    <p className="muted pixel-intro__note">Pausen zählen nicht. Keine Minuspunkte.</p>
    {isAdmin ? <div className="pixel-intro__actions">
      <button className="btn btn-quiet" onClick={() => socket.emit("admin_action", { action: "lobby" })}>Zur Spielauswahl</button>
      <button className="btn btn-game" onClick={() => socket.emit("admin_action", { action: "start_pixel" })}>Start</button>
    </div> : <p role="status" className="pixel-intro__waiting">Der Spielleiter startet die Runde.</p>}
  </div>;
}
