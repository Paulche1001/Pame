import { useState } from "react";
import LobbyReactions from "./LobbyReactions";
import "./playerLobby.css";

const starColors = ["var(--pink)", "#a789ff", "#53e3dc", "#ffcb68", "#ff768a"];
const sparks = [
  [12, 38], [21, 64], [30, 17], [43, 82], [62, 12], [75, 29],
  [88, 52], [71, 77], [4, 57], [57, 91], [85, 18], [16, 82],
];

export function LobbyStar() {
  const [color, setColor] = useState(null);
  return (
    <div className="lobby-orbit" style={{ "--star-color": starColors[color ?? 0] }}>
      {sparks.map(([x, y], i) => (
        <i key={i} aria-hidden="true" style={{ left: x + "%", top: y + "%", animationDelay: -i * .71 + "s" }} />
      ))}
      <button type="button" className="lobby-star" aria-label="Pame-Stern umfärben"
        onClick={() => setColor(previous => ((previous ?? 0) + 1) % starColors.length)}>
        <span className="lobby-star__spin" aria-hidden="true">
          <span key={color} className="lobby-star__pulse" data-tapped={color !== null}>
            <span className="lobby-star__shape" />
            {color !== null && sparks.map((_, i) => <i key={i} style={{ "--angle": i * 30 + "deg" }} />)}
          </span>
        </span>
      </button>
    </div>
  );
}

function avatarHue(id) {
  let hash = 0;
  for (const char of id) hash = Math.imul(hash, 31) + char.charCodeAt(0);
  // Space consecutive IDs around the colour wheel using the golden angle.
  return ((hash >>> 0) * 137.507764) % 360;
}

export function PlayerAvatar({ player, self }) {
  const initials = player.name.split(/\s+/).slice(0, 2).map(part => [...part][0]).join("");
  return (
    <li className="lobby-avatar" data-self={self} style={{ "--hue": avatarHue(player.id) }}>
      <span aria-hidden="true">{initials}</span>
      <span className="lobby-avatar__name" title={player.name}>{player.name}</span>
      {self && <span className="sr-only"> (Du)</span>}
    </li>
  );
}

export default function PlayerLobby({ name, playerId, players, socket }) {
  return (
    <section className="player-lobby">
      <header>
        <h1>Du bist dabei, <span>{name}!</span></h1>
        <p>Der Spielleiter wählt ein Spiel …</p>
      </header>
      <LobbyStar />
      <div className="lobby-group">
        <p role="status">{players.length} Spieler online</p>
        <ul aria-label="Verbundene Spieler">
          {players.map(player => <PlayerAvatar key={player.id} player={player} self={player.id === playerId} />)}
        </ul>
      </div>
      <LobbyReactions socket={socket} interactive />
    </section>
  );
}
