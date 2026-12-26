import { useLayoutEffect, useRef } from "react";
import { leaderboard } from "../lib/ranking";

export default function Scoreboard({ players, leaderboardHost, title = "Rangliste", overlay = false, onClose, onChangePoints, renderScore, children }) {
  const dialog = useRef(null);
  useLayoutEffect(() => {
    if (!overlay) return;
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, [overlay]);

  const content = (
    <div className="scoreboard__content">
      <h2>{title}</h2>
      <ol className="scoreboard__list" tabIndex={overlay ? 0 : undefined} aria-label={title}>
        {leaderboard(leaderboardHost ? [...players, leaderboardHost] : players).map(player => (
          <li key={player.id}>
            <span className="scoreboard__rank" data-rank={player.rank}>{player.rank}</span>
            <span className="scoreboard__name">{player.name}</span>
            {renderScore ? renderScore(player) : (
              <strong>{player.points || 0}<small>{player.points === 1 ? " Punkt" : " Punkte"}</small></strong>
            )}
            {onChangePoints && (
              <div className="scoreboard__adjust">
                <button type="button" className="btn btn-quiet" aria-label={`${player.name}: einen Punkt hinzufügen`}
                  onClick={() => onChangePoints(player.id, 1)}>+1</button>
                <button type="button" className="btn btn-quiet" aria-label={`${player.name}: einen Punkt abziehen`}
                  onClick={() => onChangePoints(player.id, -1)}>−1</button>
              </div>
            )}
          </li>
        ))}
      </ol>
      {onClose && <button type="button" className="btn btn-primary" onClick={onClose}>Schließen</button>}
      {children}
    </div>
  );
  if (!overlay) return <section className="scoreboard" aria-label={title}>{content}</section>;
  return (
    <dialog ref={dialog} className="scoreboard-overlay" aria-label={title} onCancel={event => {
      event.preventDefault();
      onClose?.();
    }}>
      {content}
    </dialog>
  );
}
