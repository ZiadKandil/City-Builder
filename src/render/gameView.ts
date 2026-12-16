import { NeutralToneMapping, PCFSoftShadowMap, Scene, SRGBColorSpace, WebGLRenderer, type Mesh } from "three";
import { CameraRig } from "./cameraRig";
import { createGround, followTarget } from "./ground";
import { SceneLighting } from "./lighting";
import { TreeField } from "./treeField";
import { RoadRenderer } from "./roads/roadRenderer";
import { TrafficRenderer } from "./traffic/trafficRenderer";
import { HighwayRenderer } from "./highway/highwayRenderer";
import { CityGateRenderer } from "./cityGateRenderer";
import { BuildingRenderer } from "./buildings/buildingRenderer";
import { QualityGovernor } from "./qualityGovernor";


export class GameView {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly cameraRig = new CameraRig();
  readonly lighting: SceneLighting;
  readonly trees: TreeField;
  readonly roads: RoadRenderer;
  readonly traffic: TrafficRenderer;
  readonly highway: HighwayRenderer;
  readonly cityGate: CityGateRenderer;
  readonly buildings: BuildingRenderer;
  readonly quality: QualityGovernor;
  private readonly ground: Mesh;

  constructor(readonly canvas: HTMLCanvasElement, seed: number) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: false });
    this.quality = new QualityGovernor(window.devicePixelRatio || 1, (pixelRatio) => {
      this.renderer.setPixelRatio(pixelRatio);
      this.resize();
    });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    this.renderer.localClippingEnabled = true;
    this.lighting = new SceneLighting(this.scene);
    this.ground = createGround();
    this.scene.add(this.ground);
    this.trees = new TreeField(this.scene, seed);
    this.roads = new RoadRenderer(this.scene);
    this.highway = new HighwayRenderer(this.scene);
    this.cityGate = new CityGateRenderer(this.scene);
    this.buildings = new BuildingRenderer(this.scene);
    this.traffic = new TrafficRenderer(this.scene);
    this.resize();
  }

  resetWorld(seed: number): void {
    this.trees.reset(seed);
  }

  resize(): void {
    const width = this.canvas.clientWidth || window.innerWidth;
    const height = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(width, height, false);
    this.cameraRig.setViewport(width, height);
  }

  setTimeOfDay(minuteOfDay: number): void {
    this.lighting.setTimeOfDay(minuteOfDay);
    this.roads.setNightAmount(this.lighting.nightAmount);
  }

  render(deltaSeconds: number, frameGapMs: number): void {
    this.quality.recordFrame(frameGapMs);
    const rig = this.cameraRig;
    rig.update(deltaSeconds);
    followTarget(this.ground, rig.target);
    this.lighting.followView(rig.target, rig.viewHeightMetres, rig.aspect);
    this.trees.update(rig);
    this.renderer.render(this.scene, rig.camera);
  }
}
