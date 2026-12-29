export default function WhatIsIntro({ totalQuestions, socket, isAdmin = false }) {
  return <div className="round-content pixel-intro compact-intro whatis-intro">
    <p className="muted">{totalQuestions} {totalQuestions === 1 ? "Frage" : "Fragen"} · Bluffen und abstimmen</p>
    <article className="answer-panel intro-comparison" aria-label="Beispiel">
      <p>Was ist ein Anemometer?</p>
      <div><span>Dein Bluff</span><strong>Wetterkalender</strong></div>
      <div><span>Richtige Antwort</span><strong>Windmesser</strong></div>
    </article>
    <ol className="pixel-intro__rules">
      <li>Erfinde einen <strong>glaubwürdigen Bluff</strong>.</li>
      <li>Stimme für die richtige Antwort ab.</li>
      <li>Die Spielleitung deckt die Bluffs auf.</li>
    </ol>
    <div className="pixel-intro__points whatis-intro__points" aria-label="Punkte für richtige Antworten und überzeugende Bluffs">
      <div><strong>2 Punkte</strong><span>Für die richtige Antwort</span></div>
      <div><strong>1 Punkt</strong><span>Pro fremder Stimme für deinen Bluff</span></div>
    </div>
    {isAdmin ? <div className="pixel-intro__actions">
      <button className="btn btn-secondary" onClick={() => socket.emit("admin_action", { action: "lobby" })}>Zur Spielauswahl</button>
      <button className="btn btn-game" onClick={() => socket.emit("admin_action", { action: "start_whatis" })}>Start</button>
    </div> : <p role="status" className="pixel-intro__waiting">Der Spielleiter startet die Runde.</p>}
  </div>;
}
