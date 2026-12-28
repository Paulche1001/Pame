import "./diceRound.css";

const faces = [
  [5], [1, 9], [1, 5, 9], [1, 3, 7, 9], [1, 3, 5, 7, 9], [1, 3, 4, 6, 7, 9],
];

// Inverse of each face's orientation, in the same order as the pips.
const landingAngles = [[0, 0], [0, -90], [-90, 0], [90, 0], [0, 90], [0, 180]];

function Face({ value }) {
  return (
    <div className="dice-face">
      {value ? faces[value - 1].map(cell => (
        <span key={cell} style={{ gridArea: `${Math.ceil(cell / 3)} / ${(cell - 1) % 3 + 1}` }} />
      )) : "?"}
    </div>
  );
}

function Die({ state }) {
  const { phase, durationMs, elapsedMs, landing, value } = state;
  const [x, y] = landingAngles[landing - 1] ?? [0, 0];
  return (
    <div className="dice-stage" aria-hidden="true" data-six={value === 6}>
      {phase === "rolling" ? (
        <div className="dice-cube" style={{
          animationDuration: `${durationMs}ms`, animationDelay: `-${elapsedMs}ms`,
          "--landing-x": `${x}deg`, "--landing-y": `${y}deg`,
        }}>
          {faces.map((_, index) => <Face key={index} value={index + 1} />)}
        </div>
      ) : <Face value={value} />}
    </div>
  );
}

export default function DiceRound({ state, admin, send, sipText, onNext }) {
  const { actor, selected, phase, value } = state;
  return (
    <section className="dice-round">
      <Die state={state} />
      <div className="dice-controls">
        {phase === "ready" && <>
          {selected ? <button className="btn btn-game" onClick={() => send("roll_dice")}>Würfeln</button>
            : <p className="muted">Warten auf {actor} …</p>}
          {(admin || selected) && <button className="btn btn-quiet" onClick={() => send("skip_roll")}>Aussetzen</button>}
        </>}
        {phase === "rolling" && <p className="muted" role="status">Der Würfel rollt …</p>}
        {phase === "skipped" && <p role="status">Diese Runde wird ausgesetzt.</p>}
        {phase === "result" && (
          <div className="dice-result" role="status">
            <strong>{value === 6 ? "Eine Sechs!" : `Gewürfelt: ${value}`}</strong>
            {value === 6 ? <p>Alle außer <strong>{actor}</strong> trinken jeweils {sipText}.</p>
              : <p><strong>{actor}</strong> trinkt {value} {value === 1 ? "Schluck" : "Schlücke"}.</p>}
          </div>
        )}
        {admin && (phase === "result" || phase === "skipped") &&
          <button className="btn btn-game" onClick={onNext}>Nächste Aufgabe</button>}
      </div>
    </section>
  );
}
