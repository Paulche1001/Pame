import { useLayoutEffect, useRef, useState } from "react";
import { euro, moneyField, parseMoney, validNumber } from "../lib/quizpoker";

export function Numeric({ value, onChange, label, unit, ...props }) {
  return <div className="qp-number">
    <input {...props} required aria-label={label} inputMode="decimal" maxLength={64} value={value} onChange={e => onChange(e.target.value)} />
    {unit && <span>{unit}</span>}
  </div>;
}

export function Setup({ state, send, admin }) {
  const s = state.config;
  const [form, setForm] = useState(() => ({ ...s, credit: moneyField(s.credit), ante: moneyField(s.ante), count: String(s.count) }));
  const config = f => ({ ...f, credit: parseMoney(f.credit), ante: parseMoney(f.ante), count: Number(f.count) });
  const current = admin ? config(form) : s;
  const { credit, ante, source, ending, count, perAuthor } = current;
  const own = source === "own";
  const players = state.participantCount + Number(current.participate) - Number(s.participate);
  const error = !credit || !Number.isSafeInteger(credit * players) ? "Gib ein gültiges Startguthaben ab 0,01 € ein."
    : ante === null ? "Gib einen Grundeinsatz mit höchstens zwei Nachkommastellen ein."
    : ante > credit ? "Der Grundeinsatz darf das Startguthaben nicht übersteigen."
    : !Number.isSafeInteger(count) || count < 1 ? "Gib eine positive ganze Fragenanzahl ein."
    : players < 2 ? "Für Quizpoker müssen mindestens zwei Personen mitspielen." : "";
  function edit(key, value) {
    const next = { ...form, [key]: value };
    if ((next.source === "own" || next.ending === "last") && !(Number(next.count) > 0 && Number.isSafeInteger(Number(next.count)))) next.count = String(s.count);
    setForm(next);
    const c = config(next);
    if (c.credit && c.ante !== null && c.count > 0 && Number.isSafeInteger(c.count)) send("configure", { config: c });
  }
  function select(key, title, choices) {
    return <label className="field">{title}
      <select value={String(form[key])} onChange={e => edit(key, choices.find(([v]) => String(v) === e.target.value)[0])}>
        {choices.map(([v,label]) => <option key={String(v)} value={String(v)}>{label}</option>)}
      </select></label>;
  }
  function field(key, title) {
    return <label className="field">{title}
      <input id={"qp-" + key} inputMode={key === "count" ? "numeric" : "decimal"} value={form[key]} onChange={e => edit(key, e.target.value)} onBlur={() => {
        if (key !== "count" && current[key] !== null) setForm({ ...form, [key]: moneyField(current[key]) });
      }} /></label>;
  }
  return <div className="round-content pixel-intro qp-layout qp-intro">
    <div className="stack">
      <header><h3>So wird gespielt</h3><p>Entscheide bei jeder Frage, ob du mitspielst. Erst dann zahlst du den Grundeinsatz. Gib deinen Tipp verdeckt ab und setze nach jedem Hinweis aufs Neue. Wer am nächsten dran ist oder alle anderen zum Aussteigen bringt, gewinnt den Pot.</p></header>
      {admin && <div className="pixel-intro__points"><div><strong>4</strong><span>Setzrunden</span></div><div><strong>3</strong><span>Hinweise</span></div><div><strong>1×</strong><span>Setzen oder erhöhen je Runde</span></div></div>}
    </div>
    {admin ? <div className="stack qp-settings">
      <div className="qp-fields">
        {select("participate","Spielleitung spielt mit",[[true,"Ja"],[false,"Nein"]])}
        {select("source","Fragenmodus",[["preset","Vordefinierte Fragen"],["own","Eigene Fragen"]])}
        {select("ending","Spielende",[["fixed","Feste Fragenanzahl"],["last","Last Man Standing"]])}
        {field("credit","Startguthaben (€)")}{field("ante","Grundeinsatz (€)")}
        {own ? select("perAuthor","Eigene Fragen pro Spieler",[1,2,3,4,5].map(n => [n,n])) : ending === "fixed" && field("count","Fragenanzahl")}
      </div>
      <p className="muted">{players} spielen mit · Nur virtuelles Spielgeld{own && " · " + (players * perAuthor) + " eigene Fragen"}</p>
      {own && <p>{players < 3 ? "Für eigene Fragen braucht ihr drei Mitspielende. Ihr könnt mit vordefinierten Fragen fortfahren." : "Wer eine Frage erstellt, moderiert sie und setzt dabei aus."}</p>}
      {error && <p role="alert" className="notice">{error}</p>}
      <div className="pixel-intro__actions"><button className="btn btn-secondary" onClick={() => send("lobby")}>Zur Spielauswahl</button>
        <button className="btn btn-game" disabled={!!error} onClick={() => send("start", { config: current })}>{own && players >= 3 ? "Fragen erstellen" : "Start"}</button></div>
    </div> : <div className="stack">
      <div className="pixel-intro__points qp-funds">
        <div><span>Startguthaben</span><strong>{euro(credit)}</strong></div>
        <div><span>Grundeinsatz</span><strong>{euro(ante)}</strong></div>
      </div>
      <p className="pixel-intro__waiting">Warten auf die Spielleitung …</p>
    </div>}
  </div>;
}

function errorsFor(item) {
  const errors = {};
  if (!item.question.trim()) errors.question = "Bitte gib eine Frage ein.";
  if (!validNumber(item.answer)) errors.answer = "Bitte gib eine gültige Lösung ein.";
  if (!item.unit.trim()) errors.unit = "Bitte gib eine Einheit ein.";
  item.hints.forEach((text,i) => {
    if (!text.trim()) errors["hint"+i] = "Bitte gib den " + ["ersten","zweiten","dritten"][i] + " Hinweis ein.";
  });
  return errors;
}

export function Writing({ state, send }) {
  const { authors, viewer, config } = state;
  const me = authors.find(a => a.id === viewer);
  const [list, setList] = useState(() => Array.from({ length: config.perAuthor }, (_,i) =>
    state.draft?.list[i] ?? { question: "", answer: "", unit: "", hints: ["","",""] }));
  const [index, setIndex] = useState(() => {
    const saved = state.draft?.index ?? 0;
    const incomplete = list.findIndex(q => Object.keys(errorsFor(q)).length);
    return incomplete < 0 ? saved : Math.min(saved, incomplete);
  });
  const [attempt, setAttempt] = useState(null);
  const editor = useRef(null);
  const item = list[index];
  const errors = attempt?.index === index ? errorsFor(item) : {};
  useLayoutEffect(() => {
    if (!attempt) return;
    const field = editor.current?.querySelector('[aria-invalid="true"]');
    field?.focus({ preventScroll: true });
    field?.scrollIntoView({ block: "center" });
  }, [attempt]);
  function edit(changes) {
    const updated = { ...item, ...changes };
    setList(list.map((v,i) => i === index ? updated : v));
    send("draft", { index, item: updated });
  }
  function navigate(next) {
    setIndex(next);
    setAttempt(null);
    send("draft", { index: next, item: list[next] });
    editor.current?.scrollIntoView({ block: "start" });
  }
  function advance() {
    const invalid = list.findIndex((q,i) => i <= index && Object.keys(errorsFor(q)).length);
    if (invalid >= 0) {
      setIndex(invalid);
      setAttempt({ index: invalid });
    } else if (index < list.length - 1) navigate(index + 1);
    else send("submit", { list });
  }
  function attributes(key) {
    return { "aria-invalid": !!errors[key], "aria-describedby": errors[key] ? "qp-error-" + key : undefined };
  }
  function error(key) {
    return errors[key] && <small className="qp-minus" id={"qp-error-" + key}>{errors[key]}</small>;
  }
  const ready = authors.filter(p => p.ready).length;
  return <section className="qp-layout qp-writing">
    {me && !me.ready && <div ref={editor} className="stack qp-editor">
      <h3>Frage {index + 1} von {list.length}</h3>
      <label className="field">Frage<textarea {...attributes("question")} rows={2} maxLength={400} value={item.question} onChange={e => edit({ question: e.target.value })} />{error("question")}</label>
      <div className="qp-fields"><div className="field">Richtige Lösung<Numeric {...attributes("answer")} label="Richtige Lösung" value={item.answer} onChange={answer => edit({ answer })} />{error("answer")}</div>
        <label className="field">Einheit<input {...attributes("unit")} maxLength={40} value={item.unit} onChange={e => edit({ unit: e.target.value })} />{error("unit")}</label></div>
      {item.hints.map((h,i) => <label key={i} className="field">Hinweis {i+1}<textarea {...attributes("hint"+i)} rows={2} maxLength={300} value={h} onChange={e => edit({ hints: item.hints.map((v,j) => i === j ? e.target.value : v) })} />{error("hint"+i)}</label>)}
      <p className="muted">Fülle alle Felder aus. Die Hinweise sollen nach und nach mehr verraten.</p>
      <div className="qp-controls">
        {index > 0 && <button className="btn btn-secondary" onClick={() => navigate(index-1)}>Zurück</button>}
        <button className="btn btn-game" onClick={advance}>{index < list.length-1 ? "Weiter" : "Fragen verbindlich abgeben"}</button>
      </div>
    </div>}
    <aside className="stack">
      <p className="muted" role="status">{ready} von {authors.length} Spielern sind bereit.</p>
      {me?.ready && <p className="qp-plus">Deine Fragen sind gespeichert.</p>}
      <ul className="player-chips">{authors.map(a => <li className="player-chip" key={a.id}>{a.name} · {a.ready ? "Bereit" : "Schreibt"}</li>)}</ul>
      {state.leader && <button className="btn btn-game" disabled={ready !== authors.length} onClick={() => send("deal")}>Partie starten</button>}
    </aside>
  </section>;
}
