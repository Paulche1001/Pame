export default function EstimateIntro({ totalQuestions, socket, isAdmin = false }) {
  return <div className="round-content pixel-intro estimate-intro">
    <header>
      <h3>So wird gespielt</h3>
      <p className="muted">{totalQuestions} {totalQuestions === 1 ? "Frage" : "Fragen"} · Kein Zeitlimit</p>
    </header>
    <div className="estimate-intro__examples" aria-label="Beispiel für eine Schätzung und ihre Auflösung">
      <article className="answer-panel estimate-intro__card">
        <h4>Deine Schätzung</h4>
        <p>Wie viele Minuten hat ein Tag?</p>
        <p className="estimate-intro__value">Dein Tipp: <strong>1.500 Minuten</strong></p>
      </article>
      <article className="answer-panel estimate-intro__card">
        <h4>Auflösung</h4>
        <p className="estimate-intro__value">Richtige Antwort: <strong>1.440 Minuten</strong></p>
        <p>Dein Tipp lag 60 Minuten daneben.</p>
      </article>
    </div>
    <ol className="pixel-intro__rules">
      <li><strong>Gib deine Schätzung ein.</strong> Achte auf die Einheit im Feld. Bis zur Auflösung kannst du deinen Tipp ändern.</li>
      <li><strong>Die Spielleitung löst auf.</strong> Zuerst seht ihr eure Tipps anonym auf dem Zahlenstrahl. Dann erscheint die richtige Antwort in Türkis.</li>
      <li><strong>Vergleicht eure Plätze.</strong> Je kleiner der Abstand zur Lösung, desto besser dein Platz. Bei gleichem Abstand bekommt ihr denselben Platz und gleich viele Punkte.</li>
    </ol>
    <div className="pixel-intro__points estimate-intro__points" aria-label="Punkte je Platzierung">
      <div><span>Platz 1</span><strong>3 Punkte</strong></div>
      <div><span>Platz 2</span><strong>2 Punkte</strong></div>
      <div><span>Platz 3</span><strong>1 Punkt</strong></div>
      <div><span>Ab Platz 4</span><strong>0 Punkte</strong></div>
    </div>
    {isAdmin ? <div className="pixel-intro__actions">
      <button className="btn btn-secondary" onClick={() => socket.emit("admin_action", { action: "lobby" })}>Zur Spielauswahl</button>
      <button className="btn btn-game" onClick={() => socket.emit("admin_action", { action: "start_estimate" })}>Start</button>
    </div> : <p role="status" className="pixel-intro__waiting">Der Spielleiter startet die Runde.</p>}
  </div>;
}
