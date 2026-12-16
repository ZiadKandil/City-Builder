import { MathUtils, OrthographicCamera, Plane, Raycaster, Vector2, Vector3 } from "three";
import type { CameraState } from "../sim/worldState";

export const MIN_VIEW_HEIGHT_METRES = 45;
export const MAX_VIEW_HEIGHT_METRES = 20000;
const ELEVATION_RADIANS = MathUtils.degToRad(35.264);
const BASE_AZIMUTH_RADIANS = MathUtils.degToRad(45);
const MINIMUM_CAMERA_DISTANCE_METRES = 2500;
const CAMERA_DISTANCE_PER_VIEW_HEIGHT = 2;
const ROTATION_DURATION_SECONDS = 0.55;

const groundPlane = new Plane(new Vector3(0, 1, 0), 0);

export class CameraRig {
  readonly camera: OrthographicCamera;
  readonly target = new Vector3();
  viewHeightMetres = 220;
  rotationQuarterTurns = 0;
  private azimuthRadians = BASE_AZIMUTH_RADIANS;
  private rotationFrom = BASE_AZIMUTH_RADIANS;
  private rotationTo = BASE_AZIMUTH_RADIANS;
  private rotationProgress = 1;
  private viewportWidth = 1;
  private viewportHeight = 1;
  private readonly raycaster = new Raycaster();
  private readonly pointerNdc = new Vector2();
  private readonly scratchPoint = new Vector3();

  constructor() {
    this.camera = new OrthographicCamera(-1, 1, 1, -1, 1, MINIMUM_CAMERA_DISTANCE_METRES * 2.2);
    this.apply();
  }

  restore(state: CameraState): void {
    this.target.set(state.targetX, 0, state.targetZ);
    this.viewHeightMetres = MathUtils.clamp(state.viewHeightMetres, MIN_VIEW_HEIGHT_METRES, MAX_VIEW_HEIGHT_METRES);
    this.rotationQuarterTurns = ((state.rotationQuarterTurns % 4) + 4) % 4;
    this.azimuthRadians = this.azimuthForTurns(this.rotationQuarterTurns);
    this.rotationFrom = this.azimuthRadians;
    this.rotationTo = this.azimuthRadians;
    this.rotationProgress = 1;
    this.apply();
  }

  snapshot(): CameraState {
    return {
      targetX: Math.round(this.target.x * 100) / 100,
      targetZ: Math.round(this.target.z * 100) / 100,
      viewHeightMetres: Math.round(this.viewHeightMetres * 100) / 100,
      rotationQuarterTurns: this.rotationQuarterTurns,
    };
  }

  setViewport(width: number, height: number): void {
    this.viewportWidth = Math.max(1, width);
    this.viewportHeight = Math.max(1, height);
    this.apply();
  }

  get aspect(): number {
    return this.viewportWidth / this.viewportHeight;
  }

  get isRotating(): boolean {
    return this.rotationProgress < 1;
  }

  get currentAzimuthRadians(): number {
    return this.azimuthRadians;
  }

  rotateQuarterTurn(direction: 1 | -1 = 1): void {
    this.rotationQuarterTurns = (this.rotationQuarterTurns + direction + 4) % 4;
    this.rotationFrom = this.azimuthRadians;
    this.rotationTo = this.rotationFrom + (direction * Math.PI) / 2;
    this.rotationProgress = 0;
  }

  update(deltaSeconds: number): void {
    if (this.rotationProgress < 1) {
      this.rotationProgress = Math.min(1, this.rotationProgress + deltaSeconds / ROTATION_DURATION_SECONDS);
      const eased = this.rotationProgress < 0.5 ? 4 * this.rotationProgress ** 3 : 1 - (-2 * this.rotationProgress + 2) ** 3 / 2;
      this.azimuthRadians = this.rotationFrom + (this.rotationTo - this.rotationFrom) * eased;
      if (this.rotationProgress === 1) this.azimuthRadians = this.azimuthForTurns(this.rotationQuarterTurns);
    }
    this.apply();
  }

  screenToGround(screenX: number, screenY: number, output = new Vector3()): Vector3 | null {
    this.pointerNdc.set((screenX / this.viewportWidth) * 2 - 1, -(screenY / this.viewportHeight) * 2 + 1);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    return this.raycaster.ray.intersectPlane(groundPlane, output);
  }

  panByScreenDelta(fromX: number, fromY: number, toX: number, toY: number): void {
    const before = this.screenToGround(fromX, fromY, new Vector3());
    const after = this.screenToGround(toX, toY, this.scratchPoint);
    if (!before || !after) return;
    this.target.x += before.x - after.x;
    this.target.z += before.z - after.z;
    this.apply();
  }

  zoomAtScreenPoint(scaleFactor: number, screenX: number, screenY: number): void {
    const before = this.screenToGround(screenX, screenY, new Vector3());
    this.viewHeightMetres = MathUtils.clamp(this.viewHeightMetres * scaleFactor, MIN_VIEW_HEIGHT_METRES, MAX_VIEW_HEIGHT_METRES);
    this.apply();
    const after = this.screenToGround(screenX, screenY, this.scratchPoint);
    if (!before || !after) return;
    this.target.x += before.x - after.x;
    this.target.z += before.z - after.z;
    this.apply();
  }

  visibleGroundBounds(marginMetres = 0): { minX: number; maxX: number; minZ: number; maxZ: number } {
    const corners: Array<[number, number]> = [
      [0, 0],
      [this.viewportWidth, 0],
      [0, this.viewportHeight],
      [this.viewportWidth, this.viewportHeight],
    ];
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    const point = new Vector3();
    for (const [x, y] of corners) {
      if (!this.screenToGround(x, y, point)) continue;
      minX = Math.min(minX, point.x);
      maxX = Math.max(maxX, point.x);
      minZ = Math.min(minZ, point.z);
      maxZ = Math.max(maxZ, point.z);
    }
    return { minX: minX - marginMetres, maxX: maxX + marginMetres, minZ: minZ - marginMetres, maxZ: maxZ + marginMetres };
  }

  metresPerPixel(): number {
    return this.viewHeightMetres / this.viewportHeight;
  }

  private azimuthForTurns(turns: number): number {
    return BASE_AZIMUTH_RADIANS + (turns * Math.PI) / 2;
  }

  private apply(): void {
    const halfHeight = this.viewHeightMetres / 2;
    const halfWidth = halfHeight * this.aspect;
    this.camera.left = -halfWidth;
    this.camera.right = halfWidth;
    this.camera.top = halfHeight;
    this.camera.bottom = -halfHeight;
    const cameraDistance = Math.max(MINIMUM_CAMERA_DISTANCE_METRES, this.viewHeightMetres * CAMERA_DISTANCE_PER_VIEW_HEIGHT);
    this.camera.far = cameraDistance * 2.2;
    const horizontal = Math.cos(ELEVATION_RADIANS) * cameraDistance;
    this.camera.position.set(
      this.target.x + Math.sin(this.azimuthRadians) * horizontal,
      Math.sin(ELEVATION_RADIANS) * cameraDistance,
      this.target.z + Math.cos(this.azimuthRadians) * horizontal,
    );
    this.camera.lookAt(this.target);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }
}
