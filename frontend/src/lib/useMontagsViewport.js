import { useLayoutEffect, useState } from "react";

export default function useMontagsViewport({ areaRef, boardRef, inputRef, canType, isDrawer }) {
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useLayoutEffect(() => {
    const area = areaRef.current;
    const board = boardRef.current;
    const input = inputRef.current;
    const viewport = window.visualViewport;
    const mobile = window.matchMedia("(max-width: 600px)");
    let baselineHeight = Math.max(window.innerHeight, viewport?.height || 0);
    let baselineWidth = window.innerWidth;
    let open = false;
    let frame;

    const sizeBoard = () => {
      if (!board) return;
      const box = board.getBoundingClientRect();
      const size = mobile.matches && !isDrawer ? Math.min(box.width, box.height) : Math.min(box.width, 520);
      board.style.setProperty("--montags-board-size", `${Math.max(1, Math.floor(size))}px`);
      if (mobile.matches && !isDrawer && !open) {
        const fixedHeight = area.getBoundingClientRect().height - box.height;
        area.style.setProperty("--montags-fit-height", `${Math.ceil(fixedHeight + box.width)}px`);
      }
    };
    const update = () => {
      frame = null;
      const height = viewport?.height || window.innerHeight;
      const top = viewport?.offsetTop || 0;
      if (Math.abs(window.innerWidth - baselineWidth) > 80) {
        baselineWidth = window.innerWidth;
        baselineHeight = Math.max(height, window.innerHeight);
      }
      baselineHeight = Math.max(baselineHeight, height);
      const reduced = baselineHeight - height > Math.max(100, baselineHeight * 0.18);
      open = Boolean(canType && mobile.matches && (viewport?.scale || 1) < 1.1 && reduced && (document.activeElement === input || open));
      area.dataset.keyboard = String(open);
      area.style.setProperty("--montags-viewport-height", `${height}px`);
      area.style.setProperty("--montags-viewport-top", `${top}px`);
      const available = height - Math.max(0, area.getBoundingClientRect().top - top) - 8;
      area.style.setProperty("--montags-play-height", `${Math.max(0, available)}px`);
      setKeyboardOpen(previous => previous === open ? previous : open);
      sizeBoard();
    };
    const queueUpdate = () => { if (!frame) frame = requestAnimationFrame(update); };
    const observer = new ResizeObserver(queueUpdate);
    if (board) observer.observe(board);
    viewport?.addEventListener("resize", queueUpdate);
    viewport?.addEventListener("scroll", queueUpdate);
    window.addEventListener("resize", queueUpdate);
    input?.addEventListener("focus", queueUpdate);
    input?.addEventListener("blur", queueUpdate);
    if (!canType) input?.blur();
    update();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      viewport?.removeEventListener("resize", queueUpdate);
      viewport?.removeEventListener("scroll", queueUpdate);
      window.removeEventListener("resize", queueUpdate);
      input?.removeEventListener("focus", queueUpdate);
      input?.removeEventListener("blur", queueUpdate);
      input?.blur();
    };
  }, [areaRef, boardRef, inputRef, canType, isDrawer]);
  return keyboardOpen;
}
