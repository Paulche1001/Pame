import { memo, useEffect, useRef } from "react";
import { randomId } from "../lib/connection";

export default memo(function DrawingCanvas({ drawing, socket, enabled, color, width, onStroke, label = "Gemeinsame Zeichnung" }) {
  const canvasRef = useRef(null);
  const board = useRef({ id: null, revision: 0, strokes: [], map: new Map(), size: 0 });
  const active = useRef(null);
  const flushTimer = useRef(null);
  const sender = useRef(onStroke);
  useEffect(() => { sender.current = onStroke; }, [onStroke]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas.getContext("2d");
    const current = board.current;
    current.id = drawing.id;
    current.revision = drawing.revision;
    current.strokes = drawing.strokes.map(stroke => ({ ...stroke, points: stroke.points.map(point => [...point]) }));
    current.map = new Map(current.strokes.map(stroke => [stroke.id, stroke]));
    const paint = (stroke, from = 0) => {
      if (!stroke.points.length) return;
      context.strokeStyle = stroke.color;
      context.fillStyle = stroke.color;
      context.lineWidth = stroke.width * current.size;
      context.lineCap = "round";
      context.lineJoin = "round";
      if (from === 0) {
        const [x, y] = stroke.points[0];
        context.beginPath(); context.arc(x * current.size, y * current.size, context.lineWidth / 2, 0, 2 * Math.PI); context.fill();
      }
      const start = Math.max(0, from - 1);
      context.beginPath();
      context.moveTo(stroke.points[start][0] * current.size, stroke.points[start][1] * current.size);
      for (let index = start + 1; index < stroke.points.length; index++) context.lineTo(stroke.points[index][0] * current.size, stroke.points[index][1] * current.size);
      context.stroke();
    };
    const redraw = () => {
      context.fillStyle = "#ffffff"; context.fillRect(0, 0, current.size, current.size);
      for (const stroke of current.strokes) paint(stroke);
      canvas.dataset.strokeCount = String(current.strokes.length);
    };
    current.paint = paint;
    current.redraw = redraw;
    const resize = () => {
      const size = canvas.getBoundingClientRect().width;
      if (!size) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      current.size = size;
      canvas.width = Math.round(size * dpr); canvas.height = Math.round(size * dpr);
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      redraw();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();
    const update = event => {
      if (event.drawingId !== current.id || event.revision <= current.revision) return;
      current.revision = event.revision;
      if (event.op === "stroke") {
        const data = event.stroke;
        let stroke = current.map.get(data.id);
        if (!stroke) {
          stroke = { id: data.id, color: data.color, width: data.width, points: [] };
          current.strokes.push(stroke); current.map.set(stroke.id, stroke);
        }
        const from = stroke.points.length;
        const missing = data.points.slice(Math.max(0, from - data.from));
        if (missing.length) { stroke.points.push(...missing); paint(stroke, from); }
        stroke.done = data.done;
      } else {
        if (event.op === "clear") current.strokes = [];
        if (event.op === "undo") current.strokes = current.strokes.filter(stroke => stroke.id !== event.id);
        if (event.op === "replace") current.strokes = event.strokes.map(stroke => ({ ...stroke, points: [...stroke.points] }));
        current.map = new Map(current.strokes.map(stroke => [stroke.id, stroke]));
        active.current = null;
        clearTimeout(flushTimer.current);
        redraw();
      }
      canvas.dataset.strokeCount = String(current.strokes.length);
      canvas.dataset.revision = String(current.revision);
    };
    socket.on("drawing_update", update);
    return () => { observer.disconnect(); socket.off("drawing_update", update); clearTimeout(flushTimer.current); active.current = null; };
    // Stream updates are applied through refs. A reconnect mounts a new snapshot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawing.id, socket]);

  const flush = done => {
    clearTimeout(flushTimer.current);
    flushTimer.current = null;
    const stroke = active.current;
    if (!stroke) return;
    let completed = false;
    while (stroke.sent < stroke.points.length) {
      const from = stroke.sent;
      const points = stroke.points.slice(from, from + 48);
      stroke.sent += points.length;
      completed = Boolean(done && stroke.sent === stroke.points.length);
      sender.current({ id: stroke.id, color: stroke.color, width: stroke.width, from, points, done: completed });
    }
    if (done && !completed) sender.current({ id: stroke.id, color: stroke.color, width: stroke.width, from: stroke.sent, points: [], done: true });
    if (done) { stroke.done = true; active.current = null; }
  };
  const point = event => {
    const box = canvasRef.current.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top].map(value => Math.round(Math.max(0, Math.min(1, value / box.width)) * 10000) / 10000);
  };
  const down = event => {
    if (!enabled || active.current || (event.pointerType === "mouse" && event.button !== 0)) return;
    event.preventDefault();
    canvasRef.current.setPointerCapture(event.pointerId);
    const stroke = { id: randomId(), color, width, points: [point(event)], sent: 0, pointerId: event.pointerId };
    active.current = stroke;
    board.current.strokes.push(stroke); board.current.map.set(stroke.id, stroke);
    board.current.paint(stroke);
    flush(false);
    canvasRef.current.dataset.strokeCount = String(board.current.strokes.length);
  };
  const move = event => {
    const stroke = active.current;
    if (!enabled || !stroke || stroke.pointerId !== event.pointerId) return;
    event.preventDefault();
    const next = point(event), previous = stroke.points.at(-1);
    if (Math.hypot(next[0] - previous[0], next[1] - previous[1]) < 0.001) return;
    const from = stroke.points.length;
    stroke.points.push(next);
    board.current.paint(stroke, from);
    if (!flushTimer.current) flushTimer.current = setTimeout(() => { flushTimer.current = null; flush(false); }, 40);
  };
  const up = event => {
    if (active.current?.pointerId !== event.pointerId) return;
    if (enabled) flush(true); else active.current = null;
    if (canvasRef.current.hasPointerCapture(event.pointerId)) canvasRef.current.releasePointerCapture(event.pointerId);
  };
  return <canvas ref={canvasRef} className="drawing-canvas" data-editable={enabled} role="img" aria-label={label}
    onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} />;
});
