import { ConeGeometry, Group, IcosahedronGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial, OctahedronGeometry, type Scene } from "three";
import { buildingCentre, lotRectangle, specOf, type Building } from "../sim/buildings/buildingTypes";
import type { Incident, IncidentKind } from "../sim/services/incidents";

const MAXIMUM_EFFECTS = 6;
const FLAMES_PER_FIRE = 4;
const SMOKE_PUFFS_PER_FIRE = 5;
const SMOKE_RISE_METRES = 26;
const SMOKE_CYCLE_SECONDS = 4.5;
const MARKER_HEIGHT_ABOVE_ROOF = 9;
const MARKER_COLOURS: Record<IncidentKind, number> = { fire: 0xff5a1f, crime: 0x3a7bff, medical: 0xf4f4f4 };

interface IncidentEffect {
  group: Group;
  flames: Mesh[];
  smoke: Mesh[];
  marker: Mesh;
}

export class IncidentRenderer {
  private readonly effects: IncidentEffect[] = [];
  private readonly flameMaterial = new MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.92, depthWrite: false });
  private readonly coreMaterial = new MeshBasicMaterial({ color: 0xffd34a, transparent: true, opacity: 0.95, depthWrite: false });
  private readonly smokeMaterial = new MeshStandardMaterial({ color: 0x3b3b3d, roughness: 1, transparent: true, opacity: 0.55, depthWrite: false });
  private readonly markerMaterials: Record<IncidentKind, MeshBasicMaterial> = {
    fire: new MeshBasicMaterial({ color: MARKER_COLOURS.fire }),
    crime: new MeshBasicMaterial({ color: MARKER_COLOURS.crime }),
    medical: new MeshBasicMaterial({ color: MARKER_COLOURS.medical }),
  };

  constructor(scene: Scene) {
    const flameGeometry = new ConeGeometry(1.6, 5, 6, 1, true);
    flameGeometry.translate(0, 2.5, 0);
    const smokeGeometry = new IcosahedronGeometry(2.4, 0);
    const markerGeometry = new OctahedronGeometry(2.2, 0);
    markerGeometry.scale(1, 1.5, 1);
    for (let index = 0; index < MAXIMUM_EFFECTS; index++) {
      const group = new Group();
      group.visible = false;
      group.name = "incident-effect";
      const flames: Mesh[] = [];
      for (let flame = 0; flame < FLAMES_PER_FIRE; flame++) {
        const mesh = new Mesh(flameGeometry, flame % 2 === 0 ? this.flameMaterial : this.coreMaterial);
        mesh.renderOrder = 6;
        flames.push(mesh);
        group.add(mesh);
      }
      const smoke: Mesh[] = [];
      for (let puff = 0; puff < SMOKE_PUFFS_PER_FIRE; puff++) {
        const mesh = new Mesh(smokeGeometry, this.smokeMaterial);
        mesh.renderOrder = 7;
        smoke.push(mesh);
        group.add(mesh);
      }
      const marker = new Mesh(markerGeometry, this.markerMaterials.fire);
      group.add(marker);
      scene.add(group);
      this.effects.push({ group, flames, smoke, marker });
    }
  }

  update(incidents: readonly Incident[], buildingOf: (id: number) => Building | undefined, realSeconds: number, viewHeightMetres: number): void {
    let used = 0;
    const markerScale = Math.max(1, viewHeightMetres / 220);
    for (const incident of incidents) {
      if (used >= MAXIMUM_EFFECTS) break;
      const building = buildingOf(incident.buildingId);
      if (!building) continue;
      const effect = this.effects[used++];
      const centre = buildingCentre(building);
      const roof = Math.max(3, specOf(building.typeId).heightMetres);
      const lot = lotRectangle(building);
      const size = Math.min(3.2, Math.max(1.2, Math.min(lot.maxX - lot.minX, lot.maxZ - lot.minZ) / 12));
      effect.group.visible = true;
      effect.group.position.set(centre.x, 0, centre.z);
      const burning = incident.kind === "fire" && incident.stage !== "resolved";
      const phase = incident.id * 1.7;
      effect.flames.forEach((flame, index) => {
        flame.visible = burning;
        if (!burning) return;
        const angle = (index / FLAMES_PER_FIRE) * Math.PI * 2 + phase;
        const flicker = 0.75 + Math.sin(realSeconds * 11 + index * 2.3 + phase) * 0.18 + Math.sin(realSeconds * 17.3 + index) * 0.1;
        flame.position.set(Math.cos(angle) * 1.3 * size, roof * (index === 0 ? 1 : 0.94), Math.sin(angle) * 1.3 * size);
        flame.scale.set(size, size * flicker * (index % 2 === 0 ? 1.25 : 0.85), size);
      });
      effect.smoke.forEach((puff, index) => {
        puff.visible = burning;
        if (!burning) return;
        const cycle = ((realSeconds / SMOKE_CYCLE_SECONDS) + index / SMOKE_PUFFS_PER_FIRE + phase) % 1;
        puff.position.set(Math.sin(cycle * 3 + index) * 2 * size + cycle * 6 * size, roof + 4 * size + cycle * SMOKE_RISE_METRES * size, Math.cos(cycle * 2 + index) * 2 * size);
        puff.scale.setScalar((0.6 + cycle * 2.2) * size);
      });
      effect.marker.material = this.markerMaterials[incident.kind];
      effect.marker.position.set(0, roof + MARKER_HEIGHT_ABOVE_ROOF * markerScale + Math.sin(realSeconds * 3 + phase) * 1.2 * markerScale, 0);
      effect.marker.rotation.y = realSeconds * 1.5;
      effect.marker.scale.setScalar(markerScale);
    }
    for (let index = used; index < this.effects.length; index++) this.effects[index].group.visible = false;
  }
}
