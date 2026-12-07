import { useEffect, useRef, useState } from 'react';
import type { InputBridge } from '../game/RpgWorldCanvas';

interface GestureOverlayProps {
  inputBridgeRef: React.MutableRefObject<InputBridge>;
  active: boolean;
}

interface StickVisual {
  originX: number;
  originY: number;
  knobX: number;
  knobY: number;
}

interface RippleVisual {
  id: number;
  x: number;
  y: number;
  kind: 'attack' | 'nova' | 'dash' | 'block';
}

interface TrackedPointer {
  zone: 'move' | 'action';
  startX: number;
  startY: number;
  startTime: number;
  isRightClick: boolean;
  holdingBlock: boolean;
  holdTimer: number | null;
}

const STICK_MAX_RADIUS = 46;
const HOLD_BLOCK_MS = 185;
const SWIPE_MIN_DIST = 34;
const DOUBLE_TAP_MS = 290;

export function GestureOverlay({ inputBridgeRef, active }: GestureOverlayProps) {
  const pointersRef = useRef<Map<number, TrackedPointer>>(new Map());
  const lastTapRef = useRef<number>(0);
  const rippleIdRef = useRef<number>(1);

  const [stick, setStick] = useState<StickVisual | null>(null);
  const [blockingPos, setBlockingPos] = useState<{ x: number; y: number } | null>(null);
  const [ripple, setRipple] = useState<RippleVisual | null>(null);

  const triggerRipple = (x: number, y: number, kind: RippleVisual['kind']) => {
    const id = rippleIdRef.current++;
    setRipple({ id, x, y, kind });
    window.setTimeout(() => {
      setRipple((curr) => (curr && curr.id === id ? null : curr));
    }, 320);
  };

  useEffect(() => {
    if (!active) {
      for (const ptr of pointersRef.current.values()) {
        if (ptr.holdTimer !== null) window.clearTimeout(ptr.holdTimer);
      }
      pointersRef.current.clear();
      inputBridgeRef.current.moveX = 0;
      inputBridgeRef.current.moveY = 0;
      inputBridgeRef.current.isBlocking = false;
      setStick(null);
      setBlockingPos(null);
    }
  }, [active, inputBridgeRef]);

  useEffect(() => {
    const bridge = inputBridgeRef.current;
    return () => {
      for (const ptr of pointersRef.current.values()) {
        if (ptr.holdTimer !== null) window.clearTimeout(ptr.holdTimer);
      }
      pointersRef.current.clear();
      bridge.moveX = 0;
      bridge.moveY = 0;
      bridge.isBlocking = false;
    };
  }, [inputBridgeRef]);

  if (!active) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Allow normal desktop left-click drag/camera? No, left half of screen is move drag on touch,
    // while right-click anywhere blocks, and left/right touch/drag gestures work cleanly.
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer capture edge cases
    }

    const isRightClick = e.pointerType === 'mouse' && e.button === 2;
    const isTouchMoveZone = e.pointerType !== 'mouse' && !isRightClick && e.clientX < window.innerWidth * 0.5;

    if (isTouchMoveZone) {
      const ptr: TrackedPointer = {
        zone: 'move',
        startX: e.clientX,
        startY: e.clientY,
        startTime: performance.now(),
        isRightClick: false,
        holdingBlock: false,
        holdTimer: null,
      };
      pointersRef.current.set(e.pointerId, ptr);
      setStick({
        originX: e.clientX,
        originY: e.clientY,
        knobX: e.clientX,
        knobY: e.clientY,
      });
      inputBridgeRef.current.moveX = 0;
      inputBridgeRef.current.moveY = 0;
      return;
    }

    const ptr: TrackedPointer = {
      zone: 'action',
      startX: e.clientX,
      startY: e.clientY,
      startTime: performance.now(),
      isRightClick,
      holdingBlock: isRightClick,
      holdTimer: null,
    };

    if (isRightClick) {
      inputBridgeRef.current.isBlocking = true;
      setBlockingPos({ x: e.clientX, y: e.clientY });
      triggerRipple(e.clientX, e.clientY, 'block');
    } else {
      ptr.holdTimer = window.setTimeout(() => {
        const current = pointersRef.current.get(e.pointerId);
        if (!current) return;
        current.holdingBlock = true;
        current.holdTimer = null;
        inputBridgeRef.current.isBlocking = true;
        setBlockingPos({ x: current.startX, y: current.startY });
        triggerRipple(current.startX, current.startY, 'block');
      }, HOLD_BLOCK_MS);
    }

    pointersRef.current.set(e.pointerId, ptr);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const ptr = pointersRef.current.get(e.pointerId);
    if (!ptr) return;

    const dx = e.clientX - ptr.startX;
    const dy = e.clientY - ptr.startY;
    const dist = Math.hypot(dx, dy);

    if (ptr.zone === 'move') {
      const clamped = Math.min(STICK_MAX_RADIUS, dist);
      const angle = Math.atan2(dy, dx);
      const kx = ptr.startX + Math.cos(angle) * clamped;
      const ky = ptr.startY + Math.sin(angle) * clamped;
      const nx = clamped > 6 ? (Math.cos(angle) * clamped) / STICK_MAX_RADIUS : 0;
      const ny = clamped > 6 ? (Math.sin(angle) * clamped) / STICK_MAX_RADIUS : 0;

      inputBridgeRef.current.moveX = nx;
      inputBridgeRef.current.moveY = ny;
      setStick({
        originX: ptr.startX,
        originY: ptr.startY,
        knobX: kx,
        knobY: ky,
      });
      return;
    }

    // Action zone: cancel pending block hold if user started swiping
    if (!ptr.isRightClick && !ptr.holdingBlock && dist > 18 && ptr.holdTimer !== null) {
      window.clearTimeout(ptr.holdTimer);
      ptr.holdTimer = null;
    }
  };

  const finishPointer = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const ptr = pointersRef.current.get(e.pointerId);
    if (!ptr) return;
    pointersRef.current.delete(e.pointerId);

    if (ptr.holdTimer !== null) {
      window.clearTimeout(ptr.holdTimer);
      ptr.holdTimer = null;
    }

    if (ptr.zone === 'move') {
      inputBridgeRef.current.moveX = 0;
      inputBridgeRef.current.moveY = 0;
      setStick(null);
      return;
    }

    if (ptr.holdingBlock) {
      let anyOtherBlocking = false;
      for (const other of pointersRef.current.values()) {
        if (other.holdingBlock) anyOtherBlocking = true;
      }
      if (!anyOtherBlocking) {
        inputBridgeRef.current.isBlocking = false;
        setBlockingPos(null);
      }
      return;
    }

    if (cancelled) return;

    const dx = e.clientX - ptr.startX;
    const dy = e.clientY - ptr.startY;
    const dist = Math.hypot(dx, dy);
    const elapsed = performance.now() - ptr.startTime;

    if (dist >= SWIPE_MIN_DIST && elapsed < 390) {
      inputBridgeRef.current.dashDirX = dx / dist;
      inputBridgeRef.current.dashDirY = dy / dist;
      inputBridgeRef.current.triggerDash = true;
      triggerRipple(e.clientX, e.clientY, 'dash');
      return;
    }

    const now = performance.now();
    if (now - lastTapRef.current <= DOUBLE_TAP_MS) {
      lastTapRef.current = 0;
      inputBridgeRef.current.triggerSkill = true;
      triggerRipple(e.clientX, e.clientY, 'nova');
    } else {
      lastTapRef.current = now;
      inputBridgeRef.current.triggerAttack = true;
      triggerRipple(e.clientX, e.clientY, 'attack');
    }
  };

  return (
    <div
      data-testid="gesture-surface"
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishPointer(e, false)}
      onPointerCancel={(e) => finishPointer(e, true)}
      className="fixed inset-0 z-[5] pointer-events-auto touch-none select-none"
      style={{ WebkitUserSelect: 'none', WebkitTouchCallout: 'none' }}
      aria-label="Сенсорна панель жестів: ліва половина — рух, права — удар, подвійний тап — нове вміння, утримання — щит, свайп — ривок"
    >
      {/* Dynamic floating virtual thumbstick (only visible while dragging left half) */}
      {stick && (
        <div
          className="pointer-events-none fixed -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-amber-400/70 bg-slate-950/35"
          style={{
            left: stick.originX,
            top: stick.originY,
            width: STICK_MAX_RADIUS * 2,
            height: STICK_MAX_RADIUS * 2,
          }}
        >
          <div
            className="absolute -translate-x-1/2 -translate-y-1/2 h-9 w-9 rounded-full border border-amber-200/90 bg-amber-400/80 shadow-lg"
            style={{
              left: STICK_MAX_RADIUS + (stick.knobX - stick.originX),
              top: STICK_MAX_RADIUS + (stick.knobY - stick.originY),
            }}
          />
        </div>
      )}

      {/* Active shield hold ring */}
      {blockingPos && (
        <div
          className="pointer-events-none fixed -translate-x-1/2 -translate-y-1/2 h-24 w-24 rounded-full border-2 border-sky-300/80 bg-sky-500/15 shadow-[0_0_24px_rgba(56,189,248,0.45)]"
          style={{
            left: blockingPos.x,
            top: blockingPos.y,
          }}
        />
      )}

      {/* Brief gesture feedback ring */}
      {ripple && (
        <div
          key={ripple.id}
          className={`pointer-events-none fixed -translate-x-1/2 -translate-y-1/2 h-16 w-16 rounded-full border-2 transition-transform duration-200 scale-125 ${
            ripple.kind === 'nova'
              ? 'border-sky-300 bg-sky-400/20'
              : ripple.kind === 'dash'
                ? 'border-emerald-300 bg-emerald-400/20'
                : ripple.kind === 'block'
                  ? 'border-amber-300 bg-amber-400/20'
                  : 'border-amber-400 bg-amber-500/15'
          }`}
          style={{
            left: ripple.x,
            top: ripple.y,
          }}
        />
      )}
    </div>
  );
}
