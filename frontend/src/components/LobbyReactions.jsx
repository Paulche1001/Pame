import { useEffect, useState } from "react";

const emojis = ["😂", "🔥", "👀", "🍻", "❤️"];

export default function LobbyReactions({ socket, interactive = false }) {
  const [reactions, setReactions] = useState([]);
  useEffect(() => {
    let sequence = 0;
    const timers = new Set();
    function showReaction(emoji) {
      if (!emojis.includes(emoji) || timers.size >= 24) return;
      const id = ++sequence;
      const reaction = { id, emoji, left: (14 + (id * 31) % 73) + "%" };
      setReactions(current => [...current, reaction]);
      const timer = setTimeout(() => {
        timers.delete(timer);
        setReactions(current => current.filter(item => item.id !== id));
      }, 2600);
      timers.add(timer);
    }
    socket.on("lobby_reaction", showReaction);
    return () => {
      socket.off("lobby_reaction", showReaction);
      timers.forEach(clearTimeout);
    };
  }, [socket]);

  return (
    <>
      {interactive && (
        <div className="lobby-reactions" role="group" aria-label="Reaktion senden">
          {emojis.map(emoji => (
            <button type="button" key={emoji} onClick={() => socket.volatile.emit("lobby_reaction", emoji)}>
              {emoji}
            </button>
          ))}
        </div>
      )}
      <div className="lobby-floats" aria-hidden="true">
        {reactions.map(({ id, emoji, left }) => <span key={id} style={{ left }}>{emoji}</span>)}
      </div>
    </>
  );
}
