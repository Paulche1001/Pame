import "./whoIsIntro.css";

const examples = {
  whois_emojis: { hints: ["🎨", "🖌️", "🌻", "👂"], solution: "Vincent van Gogh" },
  guessthebeer: {
    hints: ["🇩🇰 Dänemark", "🍺 Helles Lager", "🟢 Grünes Etikett", "👑 Krone im Logo"],
    solution: "Carlsberg",
  },
  guesstheyear: {
    hints: ["🚀 Apollo 11", "🌕 Mondlandung", "🎸 Woodstock", "✈️ Concorde"],
    solution: "1969",
  },
};

export default function WhoIsIntro({ state, socket, admin = false }) {
  const { variant, maxRounds } = state;
  const { hints, solution } = examples[variant];
  return (
    <div className="round-content pixel-intro compact-intro whois-intro">
      <p className="muted">{maxRounds} {maxRounds === 1 ? "Runde" : "Runden"} · Kein Zeitlimit</p>
      <article className="answer-panel whois-example">
        <p className="muted">Beispiel</p>
        <ol aria-label="Hinweise" data-emojis={variant === "whois_emojis"}>
          {hints.map(hint => <li key={hint}>{hint}</li>)}
        </ol>
        <p>Lösung · <strong>{solution}</strong></p>
      </article>
      <ol className="pixel-intro__rules">
        <li>Die Spielleitung zeigt bis zu vier Hinweise.</li>
        <li>Drücke <strong>BUZZ!</strong> und sag die Lösung laut.</li>
        <li>Bei Fehlern setzt du diese Runde aus.</li>
      </ol>
      <div className="pixel-intro__points" aria-label="Punkte je Antwort">
        <div><strong>3 Punkte</strong><span>Richtig geraten</span></div>
        <div><strong>0 Punkte</strong><span>Falsch geraten</span></div>
      </div>
      {admin ? (
        <div className="pixel-intro__actions">
          <button className="btn btn-secondary" onClick={() => socket.emit("admin_action", "lobby")}>Zur Spielauswahl</button>
          <button className="btn btn-game" onClick={() => socket.emit("admin_action", "start_whois")}>Start</button>
        </div>
      ) : <p role="status" className="pixel-intro__waiting">Die Spielleitung startet die Runde.</p>}
    </div>
  );
}
