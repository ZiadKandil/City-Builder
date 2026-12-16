import type { CameraRig } from "../render/cameraRig";

const TAP_MOVEMENT_TOLERANCE_PIXELS = 9;
const TAP_MAX_DURATION_MS = 350;
const HOLD_DURATION_MS = 480;
const WHEEL_ZOOM_SENSITIVITY = 0.0016;

export interface MapGestureHandlers {
  onTap?: (screenX: number, screenY: number) => void;
  onHold?: (screenX: number, screenY: number) => void;
  onHoldMove?: (screenX: number, screenY: number) => void;
  onHoldEnd?: (screenX: number, screenY: number) => void;
  onCameraMoved?: () => void;
  onToolDragStart?: (screenX: number, screenY: number) => void;
  onToolDragMove?: (screenX: number, screenY: number) => void;
  onToolDragEnd?: (screenX: number, screenY: number) => void;
  onToolDragCancel?: () => void;
}

interface TrackedPointer {
  x: number;
  y: number;
  startX: number;
  startY: number;
  startTime: number;
}

export class MapGestures {
  private readonly pointers = new Map<number, TrackedPointer>();
  private gestureMovedTooFar = false;
  private multiTouchHappened = false;
  private holdTimer: number | null = null;
  private holdFired = false;
  private enabled = true;
  private toolMode = false;
  private toolDragActive = false;

  constructor(private readonly element: HTMLElement, private readonly cameraRig: CameraRig, private readonly handlers: MapGestureHandlers = {}) {
    element.addEventListener("pointerdown", this.handlePointerDown);
    element.addEventListener("pointermove", this.handlePointerMove);
    element.addEventListener("pointerup", this.handlePointerUp);
    element.addEventListener("pointercancel", this.handlePointerCancel);
    element.addEventListener("wheel", this.handleWheel, { passive: false });
    element.addEventListener("contextmenu", (event) => event.preventDefault());
  }

  setToolMode(toolMode: boolean): void {
    if (!toolMode && this.toolDragActive) this.cancelToolDrag();
    this.toolMode = toolMode;
  }

  private cancelToolDrag(): void {
    if (!this.toolDragActive) return;
    this.toolDragActive = false;
    this.handlers.onToolDragCancel?.();
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.reset();
  }

  private localPoint(event: PointerEvent | WheelEvent): { x: number; y: number } {
    const rect = this.element.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  private reset(): void {
    this.pointers.clear();
    this.cancelHold();
    this.cancelToolDrag();
  }

  private cancelHold(): void {
    if (this.holdTimer !== null) window.clearTimeout(this.holdTimer);
    this.holdTimer = null;
  }

  private handlePointerDown = (event: PointerEvent): void => {
    if (!this.enabled) return;
    this.element.setPointerCapture(event.pointerId);
    const point = this.localPoint(event);
    this.pointers.set(event.pointerId, { x: point.x, y: point.y, startX: point.x, startY: point.y, startTime: performance.now() });
    if (this.pointers.size === 1) {
      this.gestureMovedTooFar = false;
      this.multiTouchHappened = false;
      this.holdFired = false;
      this.cancelHold();
      if (this.toolMode) {
        this.toolDragActive = true;
        this.handlers.onToolDragStart?.(point.x, point.y);
        return;
      }
      this.holdTimer = window.setTimeout(() => {
        this.holdTimer = null;
        if (this.pointers.size === 1 && !this.gestureMovedTooFar && !this.multiTouchHappened) {
          this.holdFired = true;
          this.handlers.onHold?.(point.x, point.y);
        }
      }, HOLD_DURATION_MS);
    } else {
      this.multiTouchHappened = true;
      this.cancelHold();
      this.cancelToolDrag();
    }
  };

  private handlePointerMove = (event: PointerEvent): void => {
    const tracked = this.pointers.get(event.pointerId);
    if (!tracked || !this.enabled) return;
    const point = this.localPoint(event);
    if (Math.hypot(point.x - tracked.startX, point.y - tracked.startY) > TAP_MOVEMENT_TOLERANCE_PIXELS) {
      this.gestureMovedTooFar = true;
      this.cancelHold();
    }
    if (this.toolDragActive) {
      tracked.x = point.x;
      tracked.y = point.y;
      this.handlers.onToolDragMove?.(point.x, point.y);
      return;
    }
    if (this.holdFired) {
      tracked.x = point.x;
      tracked.y = point.y;
      if (this.pointers.size === 1) this.handlers.onHoldMove?.(point.x, point.y);
      return;
    }
    if (this.pointers.size === 1) {
      if (this.gestureMovedTooFar) this.cameraRig.panByScreenDelta(tracked.x, tracked.y, point.x, point.y);
      tracked.x = point.x;
      tracked.y = point.y;
    } else if (this.pointers.size >= 2) {
      if (!this.pointers.has(event.pointerId)) return;
      const [first, second] = [...this.pointers.entries()].slice(0, 2);
      const otherId = first[0] === event.pointerId ? second[0] : first[0];
      const other = this.pointers.get(otherId)!;
      const previousMidX = (tracked.x + other.x) / 2;
      const previousMidY = (tracked.y + other.y) / 2;
      const previousDistance = Math.hypot(tracked.x - other.x, tracked.y - other.y);
      tracked.x = point.x;
      tracked.y = point.y;
      const midX = (tracked.x + other.x) / 2;
      const midY = (tracked.y + other.y) / 2;
      const distance = Math.hypot(tracked.x - other.x, tracked.y - other.y);
      this.cameraRig.panByScreenDelta(previousMidX, previousMidY, midX, midY);
      if (previousDistance > 4 && distance > 4) this.cameraRig.zoomAtScreenPoint(previousDistance / distance, midX, midY);
    }
    this.handlers.onCameraMoved?.();
  };

  private handlePointerUp = (event: PointerEvent): void => {
    const tracked = this.pointers.get(event.pointerId);
    if (!tracked) return;
    this.pointers.delete(event.pointerId);
    if (this.toolDragActive) {
      this.toolDragActive = false;
      this.handlers.onToolDragEnd?.(tracked.x, tracked.y);
      return;
    }
    if (this.holdFired && this.pointers.size === 0) {
      this.holdFired = false;
      this.handlers.onHoldEnd?.(tracked.x, tracked.y);
      return;
    }
    const isTap = this.pointers.size === 0 && !this.gestureMovedTooFar && !this.multiTouchHappened && !this.holdFired && performance.now() - tracked.startTime < TAP_MAX_DURATION_MS;
    if (this.pointers.size === 0) this.cancelHold();
    if (isTap) this.handlers.onTap?.(tracked.x, tracked.y);
  };

  private handlePointerCancel = (event: PointerEvent): void => {
    this.pointers.delete(event.pointerId);
    this.cancelToolDrag();
    if (this.pointers.size === 0) this.cancelHold();
  };

  private handleWheel = (event: WheelEvent): void => {
    event.preventDefault();
    if (!this.enabled) return;
    const point = this.localPoint(event);
    this.cameraRig.zoomAtScreenPoint(Math.exp(event.deltaY * WHEEL_ZOOM_SENSITIVITY), point.x, point.y);
    this.handlers.onCameraMoved?.();
  };
}
