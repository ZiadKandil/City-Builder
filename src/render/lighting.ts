import { Color, DirectionalLight, HemisphereLight, Scene, Vector3 } from "three";
import { createDaylightState, daylightAt, nightGlow } from "./dayCycle";

const SHADOW_MAP_SIZE = 2048;
const MAX_SHADOW_HALF_EXTENT_METRES = 520;
const SUN_DISTANCE_METRES = 900;

export class SceneLighting {
  readonly sun: DirectionalLight;
  readonly skyLight: HemisphereLight;
  private readonly lightRight = new Vector3();
  private readonly lightUp = new Vector3();
  private readonly sunDirection = new Vector3(-0.55, 0.78, 0.32).normalize();
  private readonly daylight = createDaylightState();
  private readonly background = new Color(0xc9dde6);
  private lastMinute = -1;

  constructor(scene: Scene) {
    scene.background = this.background;
    this.skyLight = new HemisphereLight(0xdcecff, 0x4b6a35, 1.05);
    scene.add(this.skyLight);
    this.sun = new DirectionalLight(0xfff1dc, 2.9);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.6;
    this.sun.shadow.radius = 3;
    this.sun.shadow.camera.near = 10;
    this.sun.shadow.camera.far = SUN_DISTANCE_METRES * 2;
    scene.add(this.sun);
    scene.add(this.sun.target);
    this.orientShadowGrid();
  }

  setTimeOfDay(minuteOfDay: number): void {
    const minute = Math.round(minuteOfDay * 2) / 2;
    if (minute === this.lastMinute) return;
    this.lastMinute = minute;
    const state = daylightAt(minute, this.daylight);
    this.sunDirection.copy(state.sunDirection);
    this.sun.color.copy(state.sunColour);
    this.sun.intensity = state.sunIntensity;
    this.skyLight.color.copy(state.skyColour);
    this.skyLight.groundColor.copy(state.groundColour);
    this.skyLight.intensity = state.skyIntensity;
    this.background.copy(state.background);
    nightGlow.value = state.nightAmount;
    this.orientShadowGrid();
  }

  get nightAmount(): number {
    return nightGlow.value;
  }

  private orientShadowGrid(): void {
    const forward = this.sunDirection.clone().negate();
    this.lightRight.crossVectors(new Vector3(0, 1, 0), forward).normalize();
    this.lightUp.crossVectors(forward, this.lightRight).normalize();
  }

  followView(target: Vector3, viewHeightMetres: number, aspect: number): void {
    const visibleRadius = Math.max(viewHeightMetres * 0.95, viewHeightMetres * aspect * 0.6) + 20;
    const halfExtent = Math.min(MAX_SHADOW_HALF_EXTENT_METRES, visibleRadius);
    const shadowCamera = this.sun.shadow.camera;
    if (shadowCamera.right !== halfExtent) {
      shadowCamera.left = -halfExtent;
      shadowCamera.right = halfExtent;
      shadowCamera.top = halfExtent;
      shadowCamera.bottom = -halfExtent;
      shadowCamera.updateProjectionMatrix();
    }
    const texelSize = (halfExtent * 2) / SHADOW_MAP_SIZE;
    const alongRight = target.dot(this.lightRight);
    const alongUp = target.dot(this.lightUp);
    const snappedCentre = target
      .clone()
      .addScaledVector(this.lightRight, Math.round(alongRight / texelSize) * texelSize - alongRight)
      .addScaledVector(this.lightUp, Math.round(alongUp / texelSize) * texelSize - alongUp);
    this.sun.target.position.copy(snappedCentre);
    this.sun.position.copy(snappedCentre).addScaledVector(this.sunDirection, SUN_DISTANCE_METRES);
    this.sun.target.updateMatrixWorld();
  }
}
