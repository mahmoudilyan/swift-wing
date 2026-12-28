import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';

export type Drag<Item> = {
  item: Item;
  left: number;
  top: number;
  width: number;
  nearest: string | null;
};

type Point = { x: number; y: number };
type Held<Item> = { item: Item; from: Point; grip: Point; width: number };

type StepDragOptions<Item> = {
  canvas: RefObject<HTMLElement | null>;
  onDrop: (item: Item, place: string) => void;
};

const threshold = 5;
const reach = 60;
const edge = 40;
const scrollStep = 12;

function measureGap(value: number, start: number, end: number) {
  return Math.max(start - value, 0, value - end);
}

function findNearest(canvas: HTMLElement, { x, y }: Point) {
  const places = Array.from(canvas.querySelectorAll<HTMLElement>('[data-accepts]'))
    .map((element) => ({ element, box: element.getBoundingClientRect() }))
    .filter(({ box }) => box.width > 0)
    .map(({ box, element }) => ({
      key: element.dataset['accepts'] ?? null,
      distance: Math.hypot(measureGap(x, box.left, box.right), measureGap(y, box.top, box.bottom)),
    }))
    .filter(({ distance }) => distance <= reach)
    .toSorted((left, right) => left.distance - right.distance);
  return places[0]?.key ?? null;
}

function findPull(value: number, start: number, end: number) {
  if (value < start || value > end) {
    return 0;
  }
  if (value < start + edge) {
    return -scrollStep;
  }
  return value > end - edge ? scrollStep : 0;
}

function scrollNearEdge(canvas: HTMLElement, { x, y }: Point) {
  const { bottom, left, right, top } = canvas.getBoundingClientRect();
  if (measureGap(x, left, right) === 0 && measureGap(y, top, bottom) === 0) {
    canvas.scrollBy(findPull(x, left, right), findPull(y, top, bottom));
  }
}

function swallowNextClick() {
  const swallow = (event: MouseEvent) => {
    event.stopPropagation();
    event.preventDefault();
  };
  window.addEventListener('click', swallow, { capture: true, once: true });
  setTimeout(() => {
    window.removeEventListener('click', swallow, { capture: true });
  }, 0);
}

export function useStepDrag<Item>({ canvas, onDrop }: StepDragOptions<Item>) {
  const [held, setHeld] = useState<Held<Item> | null>(null);
  const [drag, setDrag] = useState<Drag<Item> | null>(null);
  const latest = useRef(onDrop);

  useEffect(() => {
    latest.current = onDrop;
  });

  useEffect(() => {
    if (held === null) {
      return;
    }
    const { from, grip, item, width } = held;
    let point = from;
    let isMoving = false;
    let frame = 0;

    const follow = () => {
      const nearest = canvas.current === null ? null : findNearest(canvas.current, point);
      setDrag({ item, width, left: point.x - grip.x, top: point.y - grip.y, nearest });
      return nearest;
    };
    const pull = () => {
      if (canvas.current !== null) {
        scrollNearEdge(canvas.current, point);
      }
      follow();
      frame = requestAnimationFrame(pull);
    };
    const move = (event: PointerEvent) => {
      point = { x: event.clientX, y: event.clientY };
      if (!isMoving && Math.hypot(point.x - from.x, point.y - from.y) >= threshold) {
        isMoving = true;
        pull();
      }
    };
    const finish = () => {
      setDrag(null);
      setHeld(null);
    };
    const drop = () => {
      const place = isMoving ? follow() : null;
      if (isMoving) {
        swallowNextClick();
      }
      finish();
      if (place !== null) {
        latest.current(item, place);
      }
    };
    const cancel = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && isMoving) {
        event.preventDefault();
        event.stopPropagation();
        window.addEventListener('pointerup', swallowNextClick, { once: true });
        finish();
      }
    };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', drop);
    window.addEventListener('pointercancel', finish);
    window.addEventListener('keydown', cancel, { capture: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', drop);
      window.removeEventListener('pointercancel', finish);
      window.removeEventListener('keydown', cancel, { capture: true });
    };
  }, [canvas, held]);

  return {
    drag,
    grab: (item: Item) => (event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0 || event.pointerType === 'touch') {
        return;
      }
      const { left, top, width } = event.currentTarget.getBoundingClientRect();
      const from = { x: event.clientX, y: event.clientY };
      setHeld({ item, from, grip: { x: from.x - left, y: from.y - top }, width });
    },
  };
}
