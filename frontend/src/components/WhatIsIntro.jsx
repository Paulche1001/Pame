export default function WhatIsIntro({ totalQuestions, socket, isAdmin = false }) {
  return <div className="round-content pixel-intro whatis-intro">
    <header>
      <h3>So wird gespielt</h3>
      <p className="muted">{totalQuestions} {totalQuestions === 1 ? "Frage" : "Fragen"} · Bluffen und abstimmen</p>
    </header>
    <div className="estimate-intro__examples" aria-label="Statisches Beispiel für einen Bluff und die richtige Antwort">
      <article className="answer-panel estimate-intro__card">
        <h4>Beispiel: Dein Bluff</h4>
        <p>Was ist ein Anemometer?</p>
        <p className="estimate-intro__value">Deine Antwort: <strong>Ein Kalender für seltene Wetterereignisse.</strong></p>
      </article>
      <article className="answer-panel estimate-intro__card">
        <h4>Beispiel: Die richtige Antwort</h4>
        <p className="estimate-intro__value">Richtig: <strong>Ein Messgerät für Windgeschwindigkeit.</strong></p>
        <p>Welche Antwort klingt für dich glaubwürdig?</p>
      </article>
    </div>
    <ol className="pixel-intro__rules">
      <li><strong>Erfinde eine glaubwürdige Antwort.</strong> Schreibe deinen Bluff auf deinem Gerät und schicke ihn ab.</li>
      <li><strong>Finde die richtige Antwort.</strong> Sobald die Spielleitung die Abstimmung startet, seht ihr eure Bluffs und die echte Lösung gemischt. Wähle die Antwort, die du für richtig hältst.</li>
      <li><strong>Deckt die Bluffs auf.</strong> Die Spielleitung zeigt, welche Antwort richtig ist und von wem die Bluffs stammen. Danach geht es mit der nächsten Frage weiter.</li>
    </ol>
    <div className="pixel-intro__points whatis-intro__points" aria-label="Punkte für richtige Antworten und überzeugende Bluffs">
      <div><strong>2 Punkte</strong><span>Richtige Antwort gewählt</span></div>
      <div><strong>1 Punkt pro Stimme</strong><span>Andere wählen deinen Bluff</span></div>
    </div>
    <p className="muted pixel-intro__note">Du kannst Punkte für die richtige Antwort und für deinen Bluff sammeln. Die eigene Stimme auf deinen Bluff bringt keine Punkte.</p>
    {isAdmin ? <div className="pixel-intro__actions">
      <button className="btn btn-secondary" onClick={() => socket.emit("admin_action", { action: "lobby" })}>Zur Spielauswahl</button>
      <button className="btn btn-game" onClick={() => socket.emit("admin_action", { action: "start_whatis" })}>Start</button>
    </div> : <p role="status" className="pixel-intro__waiting">Der Spielleiter startet die Runde.</p>}
  </div>;
}
