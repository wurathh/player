import type { PlayerCleanup } from "./types.js";

export interface SliderBindingOptions {
  onStart: (clientX: number) => boolean | void;
  onMove: (clientX: number) => void;
  onEnd: (clientX: number) => void;
  onKey?: (event: KeyboardEvent) => void;
}

export function bindSlider(element: HTMLElement, options: SliderBindingOptions): PlayerCleanup {
  const { onStart, onMove, onEnd, onKey } = options;
  let dragging = false;
  let activePointerId: number | null = null;

  const start = (clientX: number): void => {
    const shouldStart = onStart(clientX);
    dragging = shouldStart !== false;
  };

  const move = (clientX: number): void => {
    if (dragging) {
      onMove(clientX);
    }
  };

  const end = (clientX: number): void => {
    if (!dragging) {
      return;
    }

    dragging = false;
    onEnd(clientX);
  };

  const handlePointerDown = (event: PointerEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    activePointerId = event.pointerId;
    element.setPointerCapture?.(event.pointerId);
    start(event.clientX);
  };

  const isActivePointer = (event: PointerEvent): boolean =>
    activePointerId === null || event.pointerId === activePointerId;

  const handlePointerMove = (event: PointerEvent): void => {
    if (!isActivePointer(event)) {
      return;
    }

    if (dragging) {
      event.preventDefault();
    }

    move(event.clientX);
  };

  const handlePointerEnd = (event: PointerEvent): void => {
    if (!isActivePointer(event)) {
      return;
    }

    end(event.clientX);
    element.releasePointerCapture?.(event.pointerId);
    activePointerId = null;
  };

  element.addEventListener("pointerdown", handlePointerDown);
  document.addEventListener("pointermove", handlePointerMove);
  document.addEventListener("pointerup", handlePointerEnd);
  document.addEventListener("pointercancel", handlePointerEnd);

  if (onKey) {
    element.addEventListener("keydown", onKey as EventListener);
  }

  return () => {
    element.removeEventListener("pointerdown", handlePointerDown);
    document.removeEventListener("pointermove", handlePointerMove);
    document.removeEventListener("pointerup", handlePointerEnd);
    document.removeEventListener("pointercancel", handlePointerEnd);
    if (onKey) {
      element.removeEventListener("keydown", onKey as EventListener);
    }
  };
}
