export const games = [
  { id: "guesscolor", title: "Guess the Color", description: "Eine Farbe fehlt. Wie gut ist euer Farbgefühl?", color: "#84E8CE", symbol: "color", label: "Farbgefühl" },
  { id: "quizpoker", title: "Quizpoker", description: "Schätzt, blufft und gewinnt den Pot mit Spielgeld.", color: "#F4CA78", symbol: "cards", label: "Wie sicher bist du?" },
  { id: "estimate", title: "Schätzfragen", description: "Wie nah liegt ihr dran? Schätzt Zahlen und sammelt Punkte.", color: "#6BE4D7", symbol: "estimate", label: "Zahlengefühl gefragt" },
  { id: "pixel", title: "Pixelraten", description: "Ein Bild, immer mehr Details. Wer erkennt das Motiv zuerst?", color: "#B8A1FF", symbol: "pixel", label: "Bild für Bild" },
  { id: "whois", title: "Who Is?", description: "Erratet Personen, Biere oder Jahre anhand von vier Hinweisen.", color: "#FFBF70", symbol: "whois", label: "Auf die Hinweise achten" },
  { id: "whatis", title: "What Is?", description: "Erfindet überzeugende Antworten und findet die richtige.", color: "#8AC8FF", symbol: "whatis", label: "Gut geblufft?" },
  { id: "montagsmaler", title: "Montagsmaler", description: "Zeichnet Begriffe und ratet mit. Jeder ist mal am Pinsel!", color: "#FFD17A", symbol: "drawing", label: "Ein Bild sagt mehr" },
  { id: "slf", title: "Stadt–Land–Fluss", description: "Ein Buchstabe, eure Kategorien. Wer ist zuerst fertig?", color: "#B9E77F", symbol: "slf", label: "Schnell denken" },
  { id: "imposter", title: "Imposter", description: "Nicht jeder kennt das Wort. Entlarvt die falsche Fährte.", color: "#FF909F", symbol: "imposter", label: "Wem vertraut ihr?" },
  { id: "drinking", title: "DrinkGame", description: "Aufgaben, Abstimmungen, Schätzfragen und Zeichnen.", color: "#FFACD5", symbol: "drinking", label: "Für eure Runde" },
  { id: "test", title: "Testmodus", description: "Probiert eure Verbindung im gemeinsamen Chat aus.", color: "#B8B0CC", symbol: "test", label: "Kurz ausprobieren" },
];

export const whoIsTitles = {
  whois_emojis: "Who Is? – Emojis",
  guessthebeer: "Guess the Beer",
  guesstheyear: "Guess the Year",
};

export function gameDefinition(state) {
  const game = games.find(item => item.id === state?.mode);
  if (game?.id === "whois" && whoIsTitles[state.variant]) return { ...game, title: whoIsTitles[state.variant] };
  return game;
}
