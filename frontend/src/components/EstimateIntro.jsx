export default function EstimateIntro({ totalQuestions, socket, isAdmin = false }) {
  return <div className="round-content pixel-intro compact-intro estimate-intro">
    <header>
      <h3>So wird gespielt</h3>
      <p className="muted">{totalQuestions} {totalQuestions === 1 ? "Frage" : "Fragen"} · Kein Zeitlimit</p>
    </header>
    <article className="answer-panel intro-comparison estimate-intro__example" aria-label="Beispiel">
      <p>Wie viele Minuten hat ein Tag?</p>
      <div><span>Dein Tipp</span><strong>1.500 Minuten</strong></div>
      <div><span>Richtige Antwort</span><strong>1.440 Minuten</strong></div>
      <p className="muted">Abweichung · <strong>60 Minuten</strong></p>
    </article>
    <ol className="pixel-intro__rules">
      <li><strong>Gib deine Schätzung ein.</strong></li>
      <li>Bis zur Auflösung kannst du sie ändern.</li>
      <li>Je genauer, desto besser dein Platz.</li>
    </ol>
    <div className="pixel-intro__points estimate-intro__points" aria-label="Punkte je Platzierung">
      <div><span>Platz 1</span><strong>3 Punkte</strong></div>
      <div><span>Platz 2</span><strong>2 Punkte</strong></div>
      <div><span>Platz 3</span><strong>1 Punkt</strong></div>
      <div><span>Ab Platz 4</span><strong>0 Punkte</strong></div>
    </div>
    <p className="muted pixel-intro__note">Gleiche Abweichung, gleicher Platz, gleiche Punkte.</p>
    {isAdmin ? <div className="pixel-intro__actions">
      <button className="btn btn-secondary" onClick={() => socket.emit("admin_action", { action: "lobby" })}>Zur Spielauswahl</button>
      <button className="btn btn-game" onClick={() => socket.emit("admin_action", { action: "start_estimate" })}>Start</button>
    </div> : <p role="status" className="pixel-intro__waiting">Der Spielleiter startet die Runde.</p>}
  </div>;
}
