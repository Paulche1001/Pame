import { useEffect, useState } from "react";

function isFullscreen() {
  return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
}

export default function FullscreenSetting({ closeSettings }) {
  const [active, setActive] = useState(isFullscreen);
  const [failed, setFailed] = useState(false);
  const root = document.documentElement;
  const standard = document.fullscreenEnabled && root.requestFullscreen && document.exitFullscreen;
  const webkit = document.webkitFullscreenEnabled && root.webkitRequestFullscreen && document.webkitExitFullscreen;

  useEffect(() => {
    function update() {
      setActive(isFullscreen());
      setFailed(false);
      closeSettings();
    }
    function onError() { setFailed(true); }
    document.addEventListener("fullscreenchange", update);
    document.addEventListener("webkitfullscreenchange", update);
    document.addEventListener("fullscreenerror", onError);
    document.addEventListener("webkitfullscreenerror", onError);
    return () => {
      document.removeEventListener("fullscreenchange", update);
      document.removeEventListener("webkitfullscreenchange", update);
      document.removeEventListener("fullscreenerror", onError);
      document.removeEventListener("webkitfullscreenerror", onError);
    };
  }, [closeSettings]);

  async function toggle() {
    setFailed(false);
    try {
      if (standard) {
        if (isFullscreen()) await document.exitFullscreen();
        else await root.requestFullscreen({ navigationUI: "hide" });
      } else if (isFullscreen()) await document.webkitExitFullscreen();
      else await root.webkitRequestFullscreen();
    } catch {
      setFailed(true);
    }
  }

  if (!standard && !webkit) {
    if (navigator.standalone || window.matchMedia("(display-mode: standalone)").matches) return null;
    return <details className="settings-fullscreen">
      <summary>Vollbild</summary>
      <p className="muted">Dieser Browser erlaubt hier kein Vollbild. Auf dem iPhone kannst du Pame in Safari über „Teilen“ → „Zum Home-Bildschirm“ als Web-App öffnen.</p>
    </details>;
  }

  return <div className="settings-fullscreen">
    <button className="fullscreen-switch" type="button" role="switch" aria-checked={active} onClick={toggle}>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d={active ? "M8 3v5H3m13-5v5h5M8 21v-5H3m13 5v-5h5" : "M3 8V3h5m8 0h5v5M3 16v5h5m8 0h5v-5"} />
      </svg>
      Vollbild
      <span aria-hidden="true" />
    </button>
    {failed && <p role="alert" className="notice">Der Browser konnte den Vollbildmodus nicht umschalten. Bitte versuche es erneut.</p>}
  </div>;
}
