import { useEffect, useRef, useState } from "react";

export default function PixelImage({ src, reveal, resolved = false, credit, showProgress = true }) {
  return <PixelPicture key={src} src={src} reveal={reveal} resolved={resolved} credit={credit} showProgress={showProgress} />;
}

function PixelPicture({ src, reveal, resolved, credit, showProgress }) {
  const canvasRef = useRef(null);
  const progressRef = useRef(null);
  const secondsRef = useRef(null);
  const anchorRef = useRef(null);
  const [image, setImage] = useState(null);
  const [error, setError] = useState(false);
  const durationMs = reveal?.durationMs ?? 30000;
  const elapsedMs = resolved ? durationMs : reveal?.elapsedMs ?? 0;
  const running = !resolved && Boolean(reveal?.running);
  const creditHref = src?.startsWith("/pixel/commons/")
    ? "/pixel/commons/sources.html#" + encodeURIComponent(src.split("/").pop().replace(/\.[^.]+$/, ""))
    : credit?.sourceUrl;

  // Diese Uhr startet bei Empfang des Spielstands, auch wenn das Bild noch lädt.
  useEffect(() => {
    anchorRef.current = { elapsedMs, receivedAt: performance.now() };
  }, [elapsedMs, running, durationMs]);

  useEffect(() => {
    let active = true;
    const original = new Image();
    original.onload = () => { if (active) setImage(original); };
    original.onerror = () => { if (active) setError(true); };
    original.src = src;
    return () => { active = false; original.onload = null; original.onerror = null; };
  }, [src]);

  useEffect(() => {
    if (!image || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const scale = Math.min(1, 1200 / Math.max(image.naturalWidth, image.naturalHeight));
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    const original = document.createElement("canvas");
    original.width = canvas.width;
    original.height = canvas.height;
    const originalContext = original.getContext("2d");
    originalContext.imageSmoothingQuality = "high";
    originalContext.drawImage(image, 0, 0, original.width, original.height);
    const grids = [document.createElement("canvas"), document.createElement("canvas")];
    let frameId;
    let lastDraw = -Infinity;

    const drawGrid = (resolution, grid, alpha) => {
      const ratio = resolution / Math.max(original.width, original.height);
      grid.width = Math.max(1, Math.round(original.width * ratio));
      grid.height = Math.max(1, Math.round(original.height * ratio));
      const smallContext = grid.getContext("2d");
      smallContext.imageSmoothingQuality = "high";
      smallContext.drawImage(original, 0, 0, grid.width, grid.height);
      context.globalAlpha = alpha;
      context.imageSmoothingEnabled = false;
      context.drawImage(grid, 0, 0, canvas.width, canvas.height);
    };

    const frame = now => {
      const anchor = anchorRef.current;
      const elapsed = Math.min(durationMs, anchor.elapsedMs + (running ? Math.max(0, now - anchor.receivedAt) : 0));
      const progress = Math.max(0, elapsed / durationMs);
      if (now - lastDraw >= 1000 / 30 || !running || progress >= 1) {
        context.clearRect(0, 0, canvas.width, canvas.height);
        if (progress >= 1) {
          context.globalAlpha = 1;
          context.imageSmoothingEnabled = true;
          context.drawImage(original, 0, 0);
        } else {
          // Benachbarte Raster überblenden, damit auch große Pixel weich kleiner werden.
          // Die Pixelgröße gleichmäßig verkleinern, statt am Ende stark zu beschleunigen.
          const longestSide = Math.max(original.width, original.height);
          const blockSize = 1 + (Math.max(1, longestSide / 8) - 1) * (1 - progress);
          const resolution = longestSide / blockSize;
          const lower = Math.floor(resolution);
          drawGrid(lower, grids[0], 1);
          drawGrid(lower + 1, grids[1], resolution - lower);
          context.globalAlpha = 1;
        }
        canvas.dataset.revealProgress = String(progress);
        canvas.dataset.revealRunning = String(running && progress < 1);
        if (progressRef.current) progressRef.current.value = elapsed;
        if (secondsRef.current) secondsRef.current.textContent = Math.ceil((durationMs - elapsed) / 1000) + "s";
        lastDraw = now;
      }
      if (running && progress < 1) frameId = requestAnimationFrame(frame);
    };
    frame(performance.now());
    return () => cancelAnimationFrame(frameId);
  }, [image, elapsedMs, durationMs, running]);

  if (error) return <p role="alert" className="notice">Das Rätselbild konnte nicht geladen werden. Bitte lade die Seite erneut.</p>;
  return (
    <div className="pixel-picture">
      {!image && <p role="status" className="muted">Bild wird geladen …</p>}
      <canvas ref={canvasRef} hidden={!image} className="pixel-canvas" role="img" aria-label={resolved ? "Aufgelöstes Rätselbild" : "Rätselbild wird nach und nach scharf"} />
      {showProgress && <div className="pixel-progress">
        <div className="pixel-progress__label"><span>{resolved ? "Aufgelöst" : running ? "Entpixelung" : "Pausiert"}</span><strong ref={secondsRef}>{Math.ceil((durationMs - elapsedMs) / 1000)}s</strong></div>
        <progress ref={progressRef} max={durationMs} value={elapsedMs} aria-label="Fortschritt der Entpixelung" />
      </div>}
      {credit && <p className="pixel-credit"><a href={creditHref} target="_blank" rel="noreferrer" aria-label="Bildnachweis für das aktuelle Bild">Bildnachweis</a></p>}
    </div>
  );
}
