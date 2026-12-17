import { useEffect, useRef } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type MoveInput = {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  run: boolean;
  jump: boolean;
};

export type WorldItem = {
  id: string;
  type: "star" | "wish";
  x: number;
  z: number;
};

type SceneProps = {
  locked: boolean;
  gateOpen: boolean;
  paused: boolean;
  items: WorldItem[];
  inputRef: React.MutableRefObject<MoveInput>;
  finalStage: number;
  onCollect: (id: string) => void;
  onNearChange: (id: string | null) => void;
  onPosition: (position: { x: number; z: number }) => void;
  onFootstep: () => void;
};

type CharacterRig = {
  root: THREE.Group;
  arms: THREE.Object3D[];
  legs: THREE.Object3D[];
  head: THREE.Object3D;
  body: THREE.Object3D;
};

type Firework = {
  points: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  origin: THREE.Vector3;
  velocity: Float32Array;
  age: number;
  lifetime: number;
};

/* ------------------------------------------------------------------ */
/* Movement tuning                                                     */
/* ------------------------------------------------------------------ */

const WALK_SPEED = 5.4; // units / second (was 4.15, but frame-clamped)
const RUN_SPEED = 8.7; // noticeably faster than walking (multiplier ~1.61)
const ACCEL_TIME = 0.055; // seconds to reach full speed — instant feel, no ice
const DECEL_TIME = 0.045; // seconds to come to a full stop
const FIXED_STEP = 1 / 120; // deterministic simulation step
const MAX_STEPS_PER_FRAME = 40;
const STEP_LENGTH_WALK = 0.93;
const STEP_LENGTH_RUN = 1.5;
const MAX_DPR_MOBILE = 1.25;
const MAX_DPR_DESKTOP = 1.5;

const BOUNDS = { minX: -6, maxX: 6, minZ: -4.8, maxZ: 5.1 };

/* ------------------------------------------------------------------ */
/* Shared resources / materials                                        */
/* ------------------------------------------------------------------ */

const color = (value: string) => new THREE.Color(value);

/**
 * A single set of materials shared by every static mesh in the scene.
 * Each material is still named after its intended colour, so the artistic
 * direction is unchanged — but instead of ~300 separate MeshStandardMaterial
 * instances (and ~300 separate shader programs / uniform uploads), the whole
 * city renders with a handful.
 */
const materialCache = new Map<string, THREE.Material>();

function standard(value: string, roughness = 0.72, metalness = 0): THREE.MeshStandardMaterial {
  const key = `std:${value}:${roughness}:${metalness}`;
  let mat = materialCache.get(key) as THREE.MeshStandardMaterial | undefined;
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({ color: value, roughness, metalness });
    mat.name = value;
    materialCache.set(key, mat);
  }
  return mat;
}

function basic(value: string): THREE.MeshBasicMaterial {
  const key = `basic:${value}`;
  let mat = materialCache.get(key) as THREE.MeshBasicMaterial | undefined;
  if (!mat) {
    mat = new THREE.MeshBasicMaterial({ color: value });
    mat.name = value;
    materialCache.set(key, mat);
  }
  return mat;
}

function material(value: string, roughness = 0.72, metalness = 0) {
  return standard(value, roughness, metalness);
}

/* ------------------------------------------------------------------ */
/* Geometry helpers                                                    */
/* ------------------------------------------------------------------ */

type BoxSpec = {
  size: [number, number, number];
  position: [number, number, number];
  color: string;
  roughness?: number;
  rotation?: [number, number, number];
};

type BatchKey = string;

function batchKey(mat: THREE.Material, shadows: boolean): BatchKey {
  return `${mat.uuid}:${shadows ? 1 : 0}`;
}

/** Collects many small boxes and merges them into a handful of draw calls. */
function createBoxBatcher(scene: THREE.Object3D) {
  const buckets = new Map<BatchKey, { material: THREE.Material; shadows: boolean; geometries: THREE.BufferGeometry[] }>();
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3(1, 1, 1);

  const add = (spec: BoxSpec, shadows = true) => {
    const mat = material(spec.color, spec.roughness ?? 0.76);
    const key = batchKey(mat, shadows);
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { material: mat, shadows, geometries: [] };
      buckets.set(key, bucket);
    }
    const geometry = new THREE.BoxGeometry(spec.size[0], spec.size[1], spec.size[2]);
    position.set(spec.position[0], spec.position[1], spec.position[2]);
    if (spec.rotation) euler.set(spec.rotation[0], spec.rotation[1], spec.rotation[2]);
    else euler.set(0, 0, 0);
    quaternion.setFromEuler(euler);
    matrix.compose(position, quaternion, scale);
    geometry.applyMatrix4(matrix);
    bucket.geometries.push(geometry);
  };

  /** Adds a prepared geometry (already positioned in world space) to a bucket. */
  const addGeometry = (geometry: THREE.BufferGeometry, mat: THREE.Material, shadows = true) => {
    const key = batchKey(mat, shadows);
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { material: mat, shadows, geometries: [] };
      buckets.set(key, bucket);
    }
    bucket.geometries.push(geometry);
  };

  const flush = () => {
    for (const bucket of buckets.values()) {
      const merged = bucket.geometries.length === 1 ? bucket.geometries[0] : mergeGeometries(bucket.geometries, false);
      if (merged !== bucket.geometries[0]) bucket.geometries.forEach((g) => g.dispose());
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, bucket.material);
      mesh.castShadow = bucket.shadows;
      mesh.receiveShadow = bucket.shadows;
      mesh.matrixAutoUpdate = false;
      scene.add(mesh);
    }
    buckets.clear();
  };

  return { add, addGeometry, flush };
}

/** Returns a world-space copy of a geometry (builders below create in world space). */
function transformed(geometry: THREE.BufferGeometry, px: number, py: number, pz: number, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
  m.compose(new THREE.Vector3(px, py, pz), q, new THREE.Vector3(sx, sy, sz));
  geometry.applyMatrix4(m);
  return geometry;
}

function heartGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.42);
  shape.bezierCurveTo(-0.18, -0.25, -0.58, 0.04, -0.54, 0.31);
  shape.bezierCurveTo(-0.5, 0.62, -0.08, 0.65, 0, 0.36);
  shape.bezierCurveTo(0.09, 0.65, 0.5, 0.62, 0.54, 0.31);
  shape.bezierCurveTo(0.59, 0.04, 0.18, -0.25, 0, -0.42);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.035,
    bevelThickness: 0.035,
  });
  geometry.center();
  return geometry;
}

const heartShape = heartGeometry();

function makeHeart(
  parent: THREE.Object3D,
  position: [number, number, number],
  scale: number,
  tint: string,
  shiny = true,
) {
  const matKey = `heart:${tint}:${shiny ? 1 : 0}`;
  let mat = materialCache.get(matKey) as THREE.MeshStandardMaterial | undefined;
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({
      color: tint,
      roughness: shiny ? 0.26 : 0.5,
      metalness: 0.08,
      emissive: tint,
      emissiveIntensity: shiny ? 0.12 : 0.04,
    });
    materialCache.set(matKey, mat);
  }
  const mesh = new THREE.Mesh(heartShape, mat);
  mesh.position.set(...position);
  mesh.scale.setScalar(scale);
  parent.add(mesh);
  return mesh;
}

function makeLine(points: THREE.Vector3[], tint: string, tube = 0.035) {
  const curve = new THREE.CatmullRomCurve3(points);
  const geometry = new THREE.TubeGeometry(curve, 28, tube, 7, false);
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: tint, roughness: 0.42 }));
}

function addHouse(
  batcher: ReturnType<typeof createBoxBatcher>,
  x: number,
  z: number,
  width: number,
  height: number,
  wall: string,
  roof: string,
  seed: number,
) {
  batcher.add({ size: [width, height, 2.8], position: [x, height / 2 - 0.3, z], color: wall });
  batcher.addGeometry(
    transformed(new THREE.ConeGeometry(width * 0.78, 1.45, 4), x, height + 0.36, z, 1, 1, 1, 0, Math.PI / 4, 0),
    material(roof, 0.58),
  );
  const frontZ = z + 1.43;
  const windows = Math.max(2, Math.floor(width / 1.1));
  for (let i = 0; i < windows; i += 1) {
    const windowX = x - width * 0.33 + (width * 0.66 * i) / Math.max(1, windows - 1);
    const y = 0.72 + ((i + seed) % 2) * 0.72;
    batcher.add({ size: [0.57, 0.75, 0.08], position: [windowX, y, frontZ + 0.045], color: "#493958", roughness: 0.42 });
    const glowColor = (i + seed) % 3 === 0 ? "#ffc878" : "#ffe4a9";
    batcher.addGeometry(
      transformed(new THREE.BoxGeometry(0.43, 0.59, 0.035), windowX, y, frontZ + 0.095),
      basic(glowColor),
      false,
    );
    batcher.add({ size: [0.06, 0.78, 0.045], position: [windowX, y, frontZ + 0.12], color: "#765879", roughness: 0.5 });
    batcher.add({ size: [0.61, 0.045, 0.045], position: [windowX, y, frontZ + 0.12], color: "#765879", roughness: 0.5 });
  }
  const doorX = x + (seed % 2 ? 0.42 : -0.42);
  batcher.add({ size: [0.72, 1.45, 0.12], position: [doorX, 0.42, frontZ + 0.08], color: seed % 2 ? "#58405f" : "#485b73", roughness: 0.5 });
  batcher.addGeometry(
    transformed(new THREE.SphereGeometry(0.07, 10, 8), doorX + 0.21, 0.44, frontZ + 0.18),
    material("#f6c772", 0.26, 0.45),
    false,
  );
}

function addTree(
  batcher: ReturnType<typeof createBoxBatcher>,
  x: number,
  z: number,
  scale = 1,
  ornaments = true,
) {
  batcher.addGeometry(
    transformed(new THREE.CylinderGeometry(0.16, 0.23, 0.9, 9), x, 0.45 * scale, z, scale, scale, scale),
    material("#76533e"),
  );
  [1.05, 1.65, 2.25].forEach((y, i) => {
    batcher.addGeometry(
      transformed(new THREE.ConeGeometry(0.9 - i * 0.16, 1.2, 9), x, y * scale, z, scale, scale, scale),
      material(i === 1 ? "#237d78" : "#246e70", 0.5),
    );
  });
  if (ornaments) {
    const colors = ["#f9bb64", "#f48aa6", "#f2e6b5", "#9ce1ce"];
    for (let i = 0; i < 8; i += 1) {
      const y = 0.85 + (i % 4) * 0.48;
      const angle = i * 2.36;
      const radius = 0.55 - (i % 3) * 0.08;
      batcher.addGeometry(
        transformed(
          new THREE.SphereGeometry(0.095, 10, 8),
          x + Math.cos(angle) * radius * scale,
          y * scale,
          z + Math.sin(angle) * radius * scale,
          scale, scale, scale,
        ),
        basic(colors[i % colors.length]),
        false,
      );
    }
    batcher.addGeometry(
      transformed(new THREE.OctahedronGeometry(0.22), x, 2.98 * scale, z, scale, scale, scale),
      material("#ffd276", 0.4),
      false,
    );
  }
}

function addLamp(
  batcher: ReturnType<typeof createBoxBatcher>,
  x: number,
  z: number,
  scale = 1,
) {
  batcher.addGeometry(
    transformed(new THREE.CylinderGeometry(0.07, 0.12, 2.9, 8), x, 1.45 * scale, z, scale, scale, scale),
    material("#5d526c", 0.42, 0.2),
  );
  const arch = makeLine(
    [
      new THREE.Vector3(0, 2.72, 0),
      new THREE.Vector3(0, 3.08, 0),
      new THREE.Vector3(0.38, 3.2, 0),
      new THREE.Vector3(0.56, 2.97, 0),
    ],
    "#9a7894",
    0.065,
  );
  const archGeo = arch.geometry;
  archGeo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion(), new THREE.Vector3(scale, scale, scale)));
  batcher.addGeometry(archGeo, material("#9a7894", 0.42), false);
  batcher.addGeometry(
    transformed(new THREE.OctahedronGeometry(0.26, 0), x + 0.54 * scale, 2.84 * scale, z, scale, scale, scale),
    basic("#ffe09a"),
    false,
  );
}

function buildCharacter(isBoy: boolean): CharacterRig {
  const root = new THREE.Group();
  const coatColor = isBoy ? "#416d91" : "#d8789a";
  const coatDark = isBoy ? "#315772" : "#bd5e84";
  const hairColor = isBoy ? "#3a2b3c" : "#3b263f";
  const skinColor = "#f6c6a5";
  const arms: THREE.Object3D[] = [];
  const legs: THREE.Object3D[] = [];
  const softShadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.58, 24),
    new THREE.MeshBasicMaterial({ color: "#080b18", transparent: true, opacity: 0.25, depthWrite: false }),
  );
  softShadow.rotation.x = -Math.PI / 2;
  softShadow.scale.set(1.45, 0.78, 1);
  softShadow.position.set(0, -0.012, 0);
  softShadow.renderOrder = 1;
  root.add(softShadow);

  [-1, 1].forEach((side) => {
    const leg = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.145, 0.45, 3, 7),
      material(isBoy ? "#47506d" : "#f0c6b3", 0.72),
    );
    leg.position.set(side * 0.23, 0.42, 0);
    leg.castShadow = true;
    root.add(leg);
    legs.push(leg);
    const shoe = new THREE.Mesh(
      new THREE.SphereGeometry(0.2, 12, 9),
      material(isBoy ? "#293449" : "#8d4969", 0.46),
    );
    shoe.scale.set(1.1, 0.63, 1.35);
    shoe.position.set(side * 0.23, 0.13, 0.08);
    shoe.castShadow = true;
    root.add(shoe);
  });

  if (!isBoy) {
    const skirt = new THREE.Mesh(new THREE.ConeGeometry(0.62, 0.66, 12), material("#e694ad", 0.74));
    skirt.position.y = 0.86;
    skirt.castShadow = true;
    root.add(skirt);
  }

  const body = new THREE.Mesh(new THREE.SphereGeometry(0.6, 22, 18), material(coatColor, 0.66));
  body.scale.set(0.88, 1.14, 0.64);
  body.position.y = 1.27;
  body.castShadow = true;
  root.add(body);

  const coatHem = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.055, 8, 24), material(coatDark));
  coatHem.rotation.x = Math.PI / 2;
  coatHem.scale.set(1.2, 1, 0.72);
  coatHem.position.set(0, 0.94, 0.03);
  root.add(coatHem);

  [-1, 1].forEach((side) => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.47, 1.55, 0.01);
    arm.rotation.z = -side * 0.24;
    root.add(arm);
    const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.47, 3, 8), material(coatColor));
    sleeve.rotation.z = side * 0.34;
    sleeve.position.set(side * 0.09, -0.19, 0.02);
    sleeve.castShadow = true;
    arm.add(sleeve);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), material(skinColor));
    hand.position.set(side * 0.2, -0.46, 0.07);
    hand.castShadow = true;
    arm.add(hand);
    arms.push(arm);
  });

  const scarf = new THREE.Mesh(
    new THREE.TorusGeometry(0.34, 0.11, 8, 24),
    material(isBoy ? "#eab867" : "#f2c674", 0.4),
  );
  scarf.rotation.x = Math.PI / 2;
  scarf.position.set(0, 1.91, 0.01);
  root.add(scarf);
  if (isBoy) {
    const scarfTail = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.45, 3, 8), material("#eab867", 0.4));
    scarfTail.rotation.x = -0.17;
    scarfTail.rotation.z = 0.1;
    scarfTail.position.set(0.22, 1.58, 0.31);
    root.add(scarfTail);
  }

  const head = new THREE.Group();
  root.add(head);
  head.position.y = 0.08;
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.46, 24, 20), material(skinColor, 0.72));
  face.scale.set(0.96, 1.07, 0.83);
  face.position.set(0, 2.24, 0.13);
  face.castShadow = true;
  head.add(face);

  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.53, 22, 18), material(hairColor, 0.52));
  hair.scale.set(1.02, 0.8, 0.93);
  hair.position.set(0, 2.52, -0.015);
  hair.castShadow = true;
  head.add(hair);
  if (!isBoy) {
    const fringe = new THREE.Mesh(new THREE.SphereGeometry(0.39, 18, 12), material(hairColor, 0.52));
    fringe.scale.set(1, 0.45, 0.35);
    fringe.position.set(-0.02, 2.43, 0.39);
    head.add(fringe);
    [-1, 1].forEach((side) => {
      const lock = new THREE.Mesh(new THREE.SphereGeometry(0.28, 14, 12), material(hairColor, 0.55));
      lock.scale.set(0.85, 1.3, 0.75);
      lock.position.set(side * 0.43, 2.08, 0.02);
      head.add(lock);
    });
    const flower = new THREE.Mesh(new THREE.SphereGeometry(0.105, 12, 10), material("#f6c775", 0.34));
    flower.position.set(0.39, 2.77, 0.22);
    head.add(flower);
    for (let i = 0; i < 4; i += 1) {
      const petal = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), material("#ef91ae", 0.42));
      petal.position.set(0.39 + Math.cos((i * Math.PI) / 2) * 0.12, 2.77 + Math.sin((i * Math.PI) / 2) * 0.12, 0.22);
      head.add(petal);
    }
  } else {
    const fringe = new THREE.Mesh(new THREE.SphereGeometry(0.37, 18, 12), material(hairColor, 0.5));
    fringe.scale.set(1.1, 0.34, 0.36);
    fringe.position.set(0.04, 2.47, 0.36);
    head.add(fringe);
  }

  [-1, 1].forEach((side) => {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), material(skinColor));
    ear.position.set(side * 0.44, 2.18, 0.14);
    ear.scale.set(0.72, 1, 0.75);
    head.add(ear);
    const eyeWhite = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10), basic("#fff4e9"));
    eyeWhite.position.set(side * 0.16, 2.27, 0.514);
    eyeWhite.scale.set(1, 1.1, 0.48);
    head.add(eyeWhite);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), basic("#2d2438"));
    eye.position.set(side * 0.16, 2.27, 0.555);
    eye.scale.z = 0.55;
    head.add(eye);
    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.019, 8, 8), basic("#fffaf1"));
    glint.position.set(side * 0.16 - 0.018, 2.295, 0.585);
    head.add(glint);
    if (!isBoy) {
      const blush = new THREE.Mesh(
        new THREE.SphereGeometry(0.09, 12, 10),
        new THREE.MeshBasicMaterial({ color: "#ed8797", transparent: true, opacity: 0.46 }),
      );
      blush.position.set(side * 0.29, 2.08, 0.485);
      blush.scale.set(1.2, 0.55, 0.35);
      head.add(blush);
    }
  });
  const smile = makeLine(
    [
      new THREE.Vector3(-0.085, 2.04, 0.52),
      new THREE.Vector3(0, 2.0, 0.55),
      new THREE.Vector3(0.085, 2.04, 0.52),
    ],
    "#9d4e5f",
    0.018,
  );
  head.add(smile);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.043, 8, 8), material("#e6a284", 0.8));
  nose.position.set(0, 2.13, 0.55);
  nose.scale.set(0.8, 0.7, 0.6);
  head.add(nose);

  const chestHeart = makeHeart(root, [0, 1.38, 0.384], 0.12, isBoy ? "#f3d18c" : "#f5d1cf", false);
  chestHeart.rotation.z = Math.PI;
  return { root, arms, legs, head, body };
}

function addClockTower(batcher: ReturnType<typeof createBoxBatcher>) {
  batcher.add({ size: [3.1, 6.2, 2.1], position: [0, 2.75, -8.6], color: "#85708f" });
  batcher.add({ size: [3.5, 0.55, 2.45], position: [0, 0.25, -8.6], color: "#6c5b7f" });
  batcher.addGeometry(
    transformed(new THREE.ConeGeometry(2.15, 2, 8), 0, 6.95, -8.6, 1, 1, 1, 0, Math.PI / 8, 0),
    material("#d78b99", 0.46),
  );
  const faceZ = -7.52;
  batcher.addGeometry(
    transformed(new THREE.CircleGeometry(0.93, 36), 0, 4.75, faceZ),
    basic("#fff0d6"),
    false,
  );
  batcher.addGeometry(
    transformed(new THREE.RingGeometry(0.91, 1.06, 36), 0, 4.75, faceZ + 0.018),
    new THREE.MeshStandardMaterial({ color: "#f1c474", metalness: 0.32, roughness: 0.35 }),
    false,
  );
  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * Math.PI * 2;
    batcher.addGeometry(
      transformed(new THREE.SphereGeometry(0.043, 7, 6), Math.cos(a) * 0.73, 4.75 + Math.sin(a) * 0.73, faceZ + 0.035),
      basic("#936679"),
      false,
    );
  }
  batcher.add({ size: [0.1, 0.54, 0.05], position: [0.06, 4.91, faceZ + 0.05], color: "#735873", roughness: 0.3, rotation: [0, 0, -0.52] });
  batcher.add({ size: [0.08, 0.37, 0.05], position: [0.14, 4.69, faceZ + 0.065], color: "#735873", roughness: 0.3, rotation: [0, 0, 0.78] });
  batcher.addGeometry(
    transformed(new THREE.SphereGeometry(0.09, 10, 8), 0, 4.75, faceZ + 0.085),
    material("#d89a62", 0.3),
    false,
  );
}

function addFountain(batcher: ReturnType<typeof createBoxBatcher>) {
  const z = -4.25;
  batcher.addGeometry(
    transformed(new THREE.CylinderGeometry(2.0, 2.15, 0.42, 36), 0, 0.15, z),
    material("#8e7693", 0.52, 0.1),
  );
  batcher.addGeometry(
    transformed(new THREE.CylinderGeometry(1.77, 1.82, 0.1, 36), 0, 0.38, z),
    new THREE.MeshStandardMaterial({ color: "#7fd4cf", roughness: 0.22, metalness: 0.35, emissive: "#2f777b", emissiveIntensity: 0.22 }),
    false,
  );
  batcher.addGeometry(
    transformed(new THREE.CylinderGeometry(0.62, 0.7, 0.7, 24), 0, 0.68, z),
    material("#b8a2b4", 0.4),
  );
  batcher.addGeometry(
    transformed(new THREE.CylinderGeometry(0.53, 0.55, 0.09, 24), 0, 1.06, z),
    new THREE.MeshStandardMaterial({ color: "#b0efdf", roughness: 0.2, metalness: 0.2, emissive: "#2a7874", emissiveIntensity: 0.2 }),
    false,
  );
  batcher.addGeometry(
    transformed(new THREE.ConeGeometry(0.18, 1.2, 12), 0, 1.48, z),
    new THREE.MeshBasicMaterial({ color: "#a3f4ea", transparent: true, opacity: 0.65 }),
    false,
  );
  for (let i = 0; i < 4; i += 1) {
    batcher.addGeometry(
      transformed(new THREE.TorusGeometry(0.88 + i * 0.16, 0.027, 6, 28), 0, 0.55 + i * 0.14, z, 1, 1, 1, Math.PI / 2, 0, 0),
      new THREE.MeshBasicMaterial({ color: i % 2 ? "#f6c67b" : "#b7eddf", transparent: true, opacity: 0.48 }),
      false,
    );
  }
}

function buildWorld(scene: THREE.Scene) {
  const batcher = createBoxBatcher(scene);
  scene.background = color("#10182d");
  scene.fog = new THREE.FogExp2("#10182d", 0.027);
  scene.add(new THREE.HemisphereLight("#ced5ff", "#2a2141", 2.15));
  const moonLight = new THREE.DirectionalLight("#fff0dc", 2.1);
  moonLight.position.set(-8, 14, 9);
  scene.add(moonLight);
  // Only the two broad "mood" point lights remain real lights (they are the
  // ones that visibly wash the whole plaza). Every small lamp / item glow is
  // now represented by an additive halo sprite instead of a per-pixel light,
  // which removes 9 lights from every fragment of every material.
  const cityGlow = new THREE.PointLight("#d586be", 1.15, 26, 2);
  cityGlow.position.set(0, 5, -4);
  scene.add(cityGlow);
  const goldGlow = new THREE.PointLight("#ffcf83", 1.3, 18, 2);
  goldGlow.position.set(0, 4, 2);
  scene.add(goldGlow);

  // ---- ground -----------------------------------------------------
  const groundMat = material("#242a43", 0.93);
  batcher.addGeometry(transformed(new THREE.PlaneGeometry(38, 32), 0, -0.08, -1, 1, 1, 1, -Math.PI / 2, 0, 0), groundMat, false);
  batcher.addGeometry(transformed(new THREE.PlaneGeometry(9.2, 22), 0, -0.05, -2.4, 1, 1, 1, -Math.PI / 2, 0, 0), material("#555168", 0.87), false);
  [-4.7, 4.7].forEach((x) => {
    batcher.addGeometry(
      transformed(new THREE.PlaneGeometry(0.12, 20), x, -0.035, -2.2, 1, 1, 1, -Math.PI / 2, 0, 0),
      new THREE.MeshBasicMaterial({ color: "#e4b77c", transparent: true, opacity: 0.55 }),
      false,
    );
  });
  const seamMat = new THREE.MeshBasicMaterial({ color: "#83788e", transparent: true, opacity: 0.24 });
  for (let z = -10; z < 7; z += 1.5) {
    batcher.addGeometry(
      transformed(new THREE.PlaneGeometry(8.8, 0.035), 0, -0.032, z, 1, 1, 1, -Math.PI / 2, 0, 0),
      seamMat,
      false,
    );
  }
  batcher.addGeometry(
    transformed(new THREE.CircleGeometry(7.6, 48), 0, -0.045, -2.3, 1, 1, 1, -Math.PI / 2, 0, 0),
    material("#38364f", 0.86),
    false,
  );
  batcher.addGeometry(
    transformed(new THREE.RingGeometry(7.15, 7.25, 48), 0, -0.02, -2.3, 1, 1, 1, -Math.PI / 2, 0, 0),
    new THREE.MeshBasicMaterial({ color: "#d4a774", transparent: true, opacity: 0.42, side: THREE.DoubleSide }),
    false,
  );

  // ---- buildings --------------------------------------------------
  addHouse(batcher, -9.2, -6.7, 4.1, 4.7, "#53647f", "#9f718c", 1);
  addHouse(batcher, 8.8, -6.9, 4.2, 5.2, "#4d5c79", "#d27e93", 2);
  addHouse(batcher, -7.3, -2.1, 3.1, 3.8, "#6b718e", "#6f668d", 3);
  addHouse(batcher, 7.25, -1.9, 3.4, 4.15, "#5b6f85", "#8d6b8b", 4);
  addClockTower(batcher);
  addFountain(batcher);

  addTree(batcher, -5.15, -5.4, 1.08);
  addTree(batcher, 5.2, -5.5, 1.08);
  addTree(batcher, -5.3, -1.65, 0.78);
  addTree(batcher, 5.25, -1.4, 0.82);
  addTree(batcher, -7.9, 1.3, 1.08);
  addTree(batcher, 7.8, 1.05, 1.08);
  addLamp(batcher, -3.8, 1.5, 0.8);
  addLamp(batcher, 3.8, 1.5, 0.8);
  addLamp(batcher, -5.65, -3.55, 0.8);
  addLamp(batcher, 5.6, -3.6, 0.8);

  // ---- romantic bridge -------------------------------------------
  batcher.addGeometry(
    transformed(new THREE.TorusGeometry(2.85, 0.12, 8, 40, Math.PI), 0, 2.9, -1.85, 1, 1, 1, 0, 0, Math.PI),
    material("#d29a82", 0.48),
  );
  [-2.85, 2.85].forEach((x) => {
    batcher.addGeometry(
      transformed(new THREE.CylinderGeometry(0.16, 0.2, 2.3, 12), x, 1.15, -1.85),
      material("#d1a07f", 0.55),
    );
    for (let i = 0; i < 3; i += 1) {
      batcher.addGeometry(
        transformed(new THREE.SphereGeometry(0.09, 10, 8), x, 1.3 + i * 0.56, -1.68),
        basic(i % 2 ? "#f7d28a" : "#ef99ad"),
        false,
      );
    }
  });

  // ---- hanging string lights --------------------------------------
  const stringMesh = makeLine(
    [
      new THREE.Vector3(-8, 6.1, -3.2),
      new THREE.Vector3(-5, 5.1, -2.6),
      new THREE.Vector3(0, 4.9, -2.2),
      new THREE.Vector3(5, 5.2, -2.6),
      new THREE.Vector3(8, 6.1, -3.2),
    ],
    "#b38a9b",
    0.035,
  );
  scene.add(stringMesh);
  const bulbColors = ["#ffdc91", "#f694b0", "#a7e4db", "#efd6a3"];
  for (let i = 0; i < 17; i += 1) {
    const t = i / 16;
    const x = -8 + 16 * t;
    const y = 6.1 - 1.25 * Math.sin(t * Math.PI);
    batcher.addGeometry(
      transformed(new THREE.SphereGeometry(0.085, 9, 8), x, y - 0.08, -3.2 + Math.abs(x) * 0.12),
      basic(bulbColors[i % bulbColors.length]),
      false,
    );
  }

  // ---- moon -------------------------------------------------------
  batcher.addGeometry(transformed(new THREE.SphereGeometry(1.15, 24, 20), -7.5, 9.8, -11), basic("#fff1cf"), false);
  const moonHaloGeo = transformed(new THREE.RingGeometry(1.35, 1.55, 40), -7.5, 9.8, -11);
  const haloMesh = new THREE.Mesh(
    moonHaloGeo,
    new THREE.MeshBasicMaterial({ color: "#f6d99e", transparent: true, opacity: 0.24, side: THREE.DoubleSide }),
  );
  haloMesh.lookAt(0, 3, 0);
  scene.add(haloMesh);

  // ---- starfield --------------------------------------------------
  const starCount = 200;
  const starPositions = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i += 1) {
    starPositions[i * 3] = (Math.random() - 0.5) * 32;
    starPositions[i * 3 + 1] = 6 + Math.random() * 10;
    starPositions[i * 3 + 2] = -16 - Math.random() * 8;
  }
  const starsGeometry = new THREE.BufferGeometry();
  starsGeometry.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
  const stars = new THREE.Points(
    starsGeometry,
    new THREE.PointsMaterial({ color: "#fff0ce", size: 0.09, transparent: true, opacity: 0.85, sizeAttenuation: true }),
  );
  scene.add(stars);

  // ---- the locked gate -------------------------------------------
  const gate = new THREE.Group();
  scene.add(gate);
  gate.position.set(0, 0, 1.9);
  [-1.75, 1.75].forEach((x) => {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.34, 3.7, 0.42), material("#bd9a84", 0.46, 0.08));
    pillar.position.set(x, 1.85, 0);
    pillar.castShadow = true;
    gate.add(pillar);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.32, 0.58), material("#e4bd8d", 0.38));
    cap.position.set(x, 3.65, 0);
    cap.castShadow = true;
    gate.add(cap);
  });
  const gateArch = new THREE.Mesh(new THREE.TorusGeometry(1.76, 0.15, 9, 36, Math.PI), material("#e1b985", 0.32, 0.2));
  gateArch.rotation.z = Math.PI;
  gateArch.position.set(0, 3.62, 0);
  gate.add(gateArch);
  const doorLeft = new THREE.Mesh(new THREE.BoxGeometry(1.62, 3.1, 0.2), material("#65465f", 0.44));
  const doorRight = new THREE.Mesh(new THREE.BoxGeometry(1.62, 3.1, 0.2), material("#775069", 0.44));
  doorLeft.position.set(-0.81, 1.53, 0.02);
  doorRight.position.set(0.81, 1.53, 0.02);
  gate.add(doorLeft, doorRight);
  for (let i = 0; i < 3; i += 1) {
    const inset = new THREE.Mesh(new THREE.BoxGeometry(1.25, 2.55, 0.045), material(i % 2 ? "#774d6d" : "#6a496b", 0.52));
    inset.position.set(i % 2 ? 0.81 : -0.81, 1.52, 0.13);
    gate.add(inset);
  }
  const doorHeart = makeHeart(gate, [0, 1.76, 0.28], 0.52, "#ef789d");
  doorHeart.rotation.z = Math.PI;
  const lockRing = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.055, 8, 24), material("#f2ce91", 0.32, 0.22));
  lockRing.position.set(0, 1.75, 0.24);
  gate.add(lockRing);
  // warm halo sprite replaces the old gate PointLight
  const gateHalo = makeGlowSprite("#ff8caf", 4.6, 0.42);
  gateHalo.position.set(0, 2.2, 0.8);
  gate.add(gateHalo);

  // ---- floating hearts drifting over the plaza --------------------
  const fogOfLove = new THREE.Group();
  scene.add(fogOfLove);
  const fogHearts: THREE.Mesh[] = [];
  for (let i = 0; i < 12; i += 1) {
    const h = makeHeart(
      fogOfLove,
      [(Math.random() - 0.5) * 12, 1 + Math.random() * 5.5, -7 + Math.random() * 7],
      0.13 + Math.random() * 0.11,
      i % 2 ? "#ee8ca9" : "#f4cf92",
    );
    const heartMat = h.material as THREE.MeshStandardMaterial;
    heartMat.transparent = true;
    heartMat.opacity = 0.68;
    heartMat.emissiveIntensity = 0.35;
    h.userData.floatSeed = Math.random() * Math.PI * 2;
    fogHearts.push(h);
  }

  batcher.flush();

  return { gate, stars, cityGlow, goldGlow, fogHearts, fogOfLove };
}

/* ------------------------------------------------------------------ */
/* Soft additive halo sprites (cheap stand-in for point lights)        */
/* ------------------------------------------------------------------ */

let glowTexture: THREE.Texture | null = null;
function getGlowTexture() {
  if (glowTexture) return glowTexture;
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, "rgba(255,255,255,1)");
    gradient.addColorStop(0.35, "rgba(255,255,255,0.42)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
  }
  glowTexture = new THREE.CanvasTexture(canvas);
  glowTexture.colorSpace = THREE.SRGBColorSpace;
  return glowTexture;
}

function makeGlowSprite(tint: string, scale: number, opacity = 0.5) {
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: getGlowTexture(),
      color: tint,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    }),
  );
  sprite.scale.setScalar(scale);
  return sprite;
}

/* ------------------------------------------------------------------ */
/* Collectible items                                                   */
/* ------------------------------------------------------------------ */

const itemStarGeometry = new THREE.OctahedronGeometry(0.39, 0);
const itemHaloGeometry = new THREE.TorusGeometry(0.57, 0.026, 6, 22);
const itemCardGeometry = new THREE.BoxGeometry(0.58, 0.74, 0.12);
const itemFoldGeometry = new THREE.BoxGeometry(0.38, 0.045, 0.025);

const itemMaterials = {
  star: new THREE.MeshStandardMaterial({ color: "#ffe09a", emissive: "#ffbb56", emissiveIntensity: 0.65, metalness: 0.18, roughness: 0.24 }),
  halo: new THREE.MeshBasicMaterial({ color: "#fbe1a3", transparent: true, opacity: 0.56 }),
  card: material("#ffe5bc", 0.6),
  fold: material("#c49372", 0.7),
  seal: new THREE.MeshStandardMaterial({ color: "#df7699", roughness: 0.26, metalness: 0.08, emissive: "#df7699", emissiveIntensity: 0.12 }),
};

function createItem(item: WorldItem) {
  const group = new THREE.Group();
  group.position.set(item.x, 0, item.z);
  if (item.type === "star") {
    const star = new THREE.Mesh(itemStarGeometry, itemMaterials.star);
    star.position.y = 0.95;
    group.add(star);
    const halo = new THREE.Mesh(itemHaloGeometry, itemMaterials.halo);
    halo.position.y = 0.95;
    halo.rotation.x = Math.PI / 2;
    group.add(halo);
    const glow = makeGlowSprite("#ffd178", 2.6, 0.55);
    glow.position.y = 1.05;
    group.add(glow);
  } else {
    const card = new THREE.Mesh(itemCardGeometry, itemMaterials.card);
    card.position.y = 0.86;
    group.add(card);
    const seal = new THREE.Mesh(heartShape, itemMaterials.seal);
    seal.position.set(0, 0.86, 0.085);
    seal.scale.setScalar(0.16);
    seal.rotation.z = Math.PI;
    group.add(seal);
    const fold = new THREE.Mesh(itemFoldGeometry, itemMaterials.fold);
    fold.position.set(0, 0.58, 0.08);
    group.add(fold);
    const glow = makeGlowSprite("#ffd59b", 2.2, 0.42);
    glow.position.y = 1.1;
    group.add(glow);
  }
  group.userData.item = item;
  return group;
}

function disposeItemGroup(group: THREE.Group) {
  // Geometries & materials are shared constants — only per-item sprite
  // materials need to be released.
  group.traverse((obj) => {
    if (obj instanceof THREE.Sprite) {
      obj.material.dispose();
    }
  });
}

/* ------------------------------------------------------------------ */
/* Finale: heart made of stars                                         */
/* ------------------------------------------------------------------ */

const HEART_SKY_COUNT = 76;
function heartSkyPoints() {
  const points: number[] = [];
  for (let i = 0; i < HEART_SKY_COUNT; i += 1) {
    const t = (i / HEART_SKY_COUNT) * Math.PI * 2;
    const x = 16 * Math.pow(Math.sin(t), 3);
    const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    points.push((x / 16) * 3.1, (y / 17) * 2.45, 0);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  const materialPoints = new THREE.PointsMaterial({
    color: "#ffe59e",
    size: 0.16,
    map: getGlowTexture(),
    transparent: true,
    opacity: 0.9,
    sizeAttenuation: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  return new THREE.Points(geometry, materialPoints);
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function CityScene({ locked, gateOpen, paused, items, inputRef, finalStage, onCollect, onNearChange, onPosition, onFootstep }: SceneProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const itemsRef = useRef(items);
  const callbacksRef = useRef({ onCollect, onNearChange, onPosition, onFootstep });
  const playerPositionRef = useRef({ x: 0, z: 3.45 });
  const gateStateRef = useRef({ locked, gateOpen, paused, finalStage });
  const itemChangeVersion = useRef(0);

  useEffect(() => {
    itemsRef.current = items;
    itemChangeVersion.current += 1;
  }, [items]);
  useEffect(() => {
    callbacksRef.current = { onCollect, onNearChange, onPosition, onFootstep };
  }, [onCollect, onNearChange, onPosition, onFootstep]);
  useEffect(() => {
    gateStateRef.current = { locked, gateOpen, paused, finalStage };
  }, [locked, gateOpen, paused, finalStage]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: window.devicePixelRatio < 2,
        alpha: false,
        powerPreference: "high-performance",
        stencil: false,
      });
    } catch {
      canvas.classList.add("scene-fallback");
      return;
    }
    const isMobile = window.innerWidth < 760 || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
    let pixelRatio = Math.min(window.devicePixelRatio || 1, isMobile ? MAX_DPR_MOBILE : MAX_DPR_DESKTOP);
    const baseShadowSize = isMobile ? 512 : 1024;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.16;
    // Shadows are a "quality level 0" luxury: they cost a second depth pass.
    // Mid-range phones start one level lower and earn them back automatically
    // if they hold a steady 60 fps.
    renderer.shadowMap.enabled = !isMobile;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = true;
    renderer.info.autoReset = true;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
    camera.position.set(0, 11.3, 19.8);
    camera.lookAt(0, 1.4, -1.2);

    const world = buildWorld(scene);

    const moonLight = scene.children.find((child) => child instanceof THREE.DirectionalLight) as THREE.DirectionalLight | undefined;
    if (moonLight) {
      moonLight.castShadow = true;
      moonLight.shadow.mapSize.set(baseShadowSize, baseShadowSize);
      moonLight.shadow.camera.left = -9;
      moonLight.shadow.camera.right = 9;
      moonLight.shadow.camera.top = 9;
      moonLight.shadow.camera.bottom = -9;
      moonLight.shadow.camera.near = 1;
      moonLight.shadow.camera.far = 40;
      moonLight.shadow.bias = -0.0009;
      moonLight.shadow.normalBias = 0.03;
    }

    const fosh = buildCharacter(false);
    const hammam = buildCharacter(true);
    fosh.root.position.set(0, -0.02, 3.45);
    hammam.root.position.set(0, -0.02, -5.5);
    hammam.root.visible = false;
    scene.add(fosh.root, hammam.root);

    const itemsLayer = new THREE.Group();
    scene.add(itemsLayer);
    const itemMap = new Map<string, THREE.Group>();
    const itemList = new Map<string, WorldItem>();
    const consumed = new Set<string>();
    let syncedVersion = -1;
    let currentNear: string | null = null;
    const syncItems = () => {
      if (syncedVersion === itemChangeVersion.current) return;
      syncedVersion = itemChangeVersion.current;
      const current = new Map(itemsRef.current.map((item) => [item.id, item]));
      for (const [id, group] of itemMap.entries()) {
        if (!current.has(id)) {
          itemsLayer.remove(group);
          disposeItemGroup(group);
          itemMap.delete(id);
          itemList.delete(id);
          consumed.delete(id);
        }
      }
      for (const item of current.values()) {
        if (!itemMap.has(item.id)) {
          const group = createItem(item);
          itemMap.set(item.id, group);
          itemList.set(item.id, item);
          itemsLayer.add(group);
        }
      }
    };

    const heartSky = heartSkyPoints();
    heartSky.position.set(0, 8.5, -7.4);
    heartSky.visible = false;
    heartSky.scale.setScalar(0.01);
    scene.add(heartSky);

    // ---- snow (pooled, single attribute upload) ------------------
    const snowCount = isMobile ? 150 : 200;
    const snowPositions = new Float32Array(snowCount * 3);
    const snowSpeeds = new Float32Array(snowCount);
    const snowDrift = new Float32Array(snowCount);
    for (let i = 0; i < snowCount; i += 1) {
      snowPositions[i * 3] = (Math.random() - 0.5) * 24;
      snowPositions[i * 3 + 1] = Math.random() * 13;
      snowPositions[i * 3 + 2] = (Math.random() - 0.5) * 25 - 3;
      snowSpeeds[i] = 0.35 + Math.random() * 0.78;
      snowDrift[i] = Math.random() * Math.PI * 2;
    }
    const snowGeometry = new THREE.BufferGeometry();
    const snowAttribute = new THREE.BufferAttribute(snowPositions, 3);
    snowAttribute.setUsage(THREE.DynamicDrawUsage);
    snowGeometry.setAttribute("position", snowAttribute);
    const snow = new THREE.Points(
      snowGeometry,
      new THREE.PointsMaterial({
        color: "#e8f2ff",
        size: 0.105,
        map: getGlowTexture(),
        transparent: true,
        opacity: 0.74,
        sizeAttenuation: true,
        depthWrite: false,
      }),
    );
    scene.add(snow);

    // ---- fireworks: fixed pool of bursts, rebuilt in place -------
    const fireworks: Firework[] = [];
    const FIREWORK_COUNT = 42;
    const FIREWORK_MAX = 6;
    const palette = ["#ffe19b", "#fa91b2", "#9ee8d8", "#d5a9ff", "#ffffff"];
    const fireworkColors = palette.map((hex) => color(hex));
    for (let f = 0; f < FIREWORK_MAX; f += 1) {
      const positions = new Float32Array(FIREWORK_COUNT * 3);
      const colors = new Float32Array(FIREWORK_COUNT * 3);
      const geometry = new THREE.BufferGeometry();
      const posAttr = new THREE.BufferAttribute(positions, 3);
      posAttr.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute("position", posAttr);
      geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      const mat = new THREE.PointsMaterial({
        size: 0.11,
        vertexColors: true,
        map: getGlowTexture(),
        transparent: true,
        opacity: 1,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      });
      const points = new THREE.Points(geometry, mat);
      points.visible = false;
      points.frustumCulled = false;
      scene.add(points);
      fireworks.push({
        points,
        origin: new THREE.Vector3(),
        velocity: new Float32Array(FIREWORK_COUNT * 3),
        age: 0,
        lifetime: 1.7,
      });
    }
    let nextFirework = 0;
    const burstColorIndex = { value: 0 };
    const launchFirework = (at: number) => {
      let burst = fireworks.find((f) => !f.points.visible);
      if (!burst) {
        // recycle the oldest burst
        burst = fireworks[0];
        for (const f of fireworks) if (f.age > burst.age) burst = f;
      }
      const colorsArray = (burst.points.geometry.getAttribute("color") as THREE.BufferAttribute).array as Float32Array;
      const posArray = (burst.points.geometry.getAttribute("position") as THREE.BufferAttribute).array as Float32Array;
      posArray.fill(0);
      const baseColor = fireworkColors[burstColorIndex.value % fireworkColors.length];
      const altColor = fireworkColors[(burstColorIndex.value + 2) % fireworkColors.length];
      burstColorIndex.value += 1;
      for (let i = 0; i < FIREWORK_COUNT; i += 1) {
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const speed = 1.4 + Math.random() * 2.5;
        burst.velocity[i * 3] = Math.sin(phi) * Math.cos(theta) * speed;
        burst.velocity[i * 3 + 1] = Math.abs(Math.cos(phi)) * speed + 0.35;
        burst.velocity[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * speed;
        const c = i % 3 === 0 ? altColor : baseColor;
        colorsArray[i * 3] = c.r;
        colorsArray[i * 3 + 1] = c.g;
        colorsArray[i * 3 + 2] = c.b;
      }
      burst.points.geometry.getAttribute("color").needsUpdate = true;
      burst.origin.set((Math.random() - 0.5) * 11, 7 + Math.random() * 4, -7 + (Math.random() - 0.5) * 3);
      burst.points.position.copy(burst.origin);
      burst.age = 0;
      burst.lifetime = 1.7 + Math.random() * 0.7;
      burst.points.material.opacity = 1;
      burst.points.visible = true;
      nextFirework = at + 520;
    };

    // ---- simulation state ----------------------------------------
    const player = playerPositionRef.current;
    const velocity = { x: 0, z: 0 };
    let facing = Math.PI;
    let walkPhase = 0;
    let moveAmount = 0;
    let jumpVelocity = 0;
    let isAirborne = false;
    let cameraTargetX = 0;
    let animationId = 0;
    let lastFrameTime = 0;
    let simTime = 0; // seconds, advances with simulation
    let accumulator = 0;
    let lastSent = -1;
    const lastReported = { x: NaN, z: NaN };
    let lastFootstepAt = -1;
    let cinematicElapsed = -1;
    let previousFinalStage = -1;
    const tmpVec = new THREE.Vector3(1, 1, 1);

    // adaptive quality
    let slowWindows = 0;
    let fastWindows = 0;
    let qualityLevel = isMobile ? 1 : 0; // 0 = full, 1 = reduced, 2 = minimal
    let perfWindowStart = -1;
    let perfFrames = 0;
    let lastThrottledRender = 0;

    const applyQuality = (level: number) => {
      qualityLevel = level;
      const nextRatio = level === 0
        ? Math.min(window.devicePixelRatio || 1, isMobile ? MAX_DPR_MOBILE : MAX_DPR_DESKTOP)
        : level === 1
          ? Math.min(window.devicePixelRatio || 1, isMobile ? 1 : 1.15)
          : Math.min(window.devicePixelRatio || 1, isMobile ? 0.78 : 0.9);
      if (Math.abs(nextRatio - pixelRatio) > 0.01) {
        pixelRatio = nextRatio;
        resize();
      }
      const wantShadows = level === 0;
      if (moonLight) {
        moonLight.castShadow = wantShadows;
        const nextShadow = baseShadowSize;
        if (wantShadows && moonLight.shadow.mapSize.x !== nextShadow) {
          moonLight.shadow.mapSize.set(nextShadow, nextShadow);
          if (moonLight.shadow.map) {
            moonLight.shadow.map.dispose();
            moonLight.shadow.map = null as unknown as THREE.WebGLRenderTarget;
          }
        }
      }
      renderer.shadowMap.enabled = wantShadows;
      snow.visible = level < 2;
      world.fogHearts.forEach((heart, index) => {
        heart.visible = level < 2 || index % 2 === 0;
      });
    };

    const resize = () => {
      const width = Math.max(1, canvas.clientWidth || window.innerWidth);
      const height = Math.max(1, canvas.clientHeight || window.innerHeight);
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);
    window.addEventListener("resize", resize, { passive: true });
    resize();
    // phones start one quality level down (shadows off, dpr 1) and climb back
    // up automatically if they sustain 60 fps
    applyQuality(qualityLevel);

    const clampToBounds = (x: number, z: number) => ({
      x: THREE.MathUtils.clamp(x, BOUNDS.minX, BOUNDS.maxX),
      z: THREE.MathUtils.clamp(z, BOUNDS.minZ, BOUNDS.maxZ),
    });

    const stepSimulation = (step: number, settings: typeof gateStateRef.current) => {
      simTime += step;
      const input = inputRef.current;
      const active = !settings.locked && !settings.paused && settings.finalStage === 0;

      if (settings.locked) {
        player.x = 0;
        player.z = 3.45;
        velocity.x = 0;
        velocity.z = 0;
      }

      let dirX = 0;
      let dirZ = 0;
      if (active) {
        dirX = (input.right ? 1 : 0) - (input.left ? 1 : 0);
        dirZ = (input.down ? 1 : 0) - (input.up ? 1 : 0);
      }
      const dirLength = Math.hypot(dirX, dirZ);
      const hasInput = dirLength > 0;
      if (hasInput) {
        dirX /= dirLength; // normalised diagonal
        dirZ /= dirLength;
      }
      const maxSpeed = input.run ? RUN_SPEED : WALK_SPEED;

      if (hasInput) {
        const rate = 1 / ACCEL_TIME;
        velocity.x += (dirX * maxSpeed - velocity.x) * Math.min(1, rate * step);
        velocity.z += (dirZ * maxSpeed - velocity.z) * Math.min(1, rate * step);
        facing = Math.atan2(dirX, dirZ);
      } else {
        const rate = 1 / DECEL_TIME;
        velocity.x -= velocity.x * Math.min(1, rate * step);
        velocity.z -= velocity.z * Math.min(1, rate * step);
        if (Math.abs(velocity.x) < 0.02) velocity.x = 0;
        if (Math.abs(velocity.z) < 0.02) velocity.z = 0;
      }

      if (velocity.x !== 0 || velocity.z !== 0) {
        const next = clampToBounds(player.x + velocity.x * step, player.z + velocity.z * step);
        player.x = next.x;
        player.z = next.z;
      }

      const speed = Math.hypot(velocity.x, velocity.z);
      const moving = speed > 0.35;
      const stride = input.run ? STEP_LENGTH_RUN : STEP_LENGTH_WALK;
      if (moving) {
        walkPhase += (speed / stride) * Math.PI * 2 * step * 0.5;
        moveAmount += (1 - moveAmount) * Math.min(1, 14 * step);
      } else {
        moveAmount += (0 - moveAmount) * Math.min(1, 12 * step);
        if (moveAmount < 0.01) moveAmount = 0;
      }

      if (active && input.jump) {
        jumpVelocity = 5.1;
        isAirborne = true;
        input.jump = false;
      }
      if (isAirborne) {
        fosh.root.position.y += jumpVelocity * step;
        jumpVelocity -= 15 * step;
        if (fosh.root.position.y <= -0.02) {
          fosh.root.position.y = -0.02;
          jumpVelocity = 0;
          isAirborne = false;
        }
      }

      // collectibles / proximity
      let nearest: string | null = null;
      let nearestDistance = 1.35;
      if (!settings.locked && !settings.paused && settings.finalStage === 0) {
        for (const [id] of itemMap) {
          const item = itemList.get(id);
          if (!item) continue;
          const distance = Math.hypot(player.x - item.x, player.z - item.z);
          if (item.type === "star") {
            if (!consumed.has(id) && distance < 0.78) {
              consumed.add(id);
              callbacksRef.current.onCollect(id);
            }
          } else if (distance < nearestDistance) {
            nearest = id;
            nearestDistance = distance;
          }
        }
      }
      const desiredNear = nearestDistance < 1.3 ? nearest : null;
      if (desiredNear !== currentNear) {
        currentNear = desiredNear;
        callbacksRef.current.onNearChange(desiredNear);
      }

      if (moving && simTime - lastFootstepAt > (input.run ? 0.27 : 0.4)) {
        lastFootstepAt = simTime;
        callbacksRef.current.onFootstep();
      }
    };

    const tick = (time: number) => {
      animationId = requestAnimationFrame(tick);

      // While a modal (mini-game, pause menu, story card) covers the city the
      // canvas is background scenery only. Rendering it at ~30 fps instead of
      // 60 frees half the GPU/CPU budget for the card and its animations —
      // taps feel snappier and phones stay cool. The cinematic always renders
      // at full rate.
      const liveSettings = gateStateRef.current;
      const throttled = liveSettings.paused && liveSettings.finalStage === 0;
      if (throttled) {
        if (time - lastThrottledRender < 33) return;
        lastThrottledRender = time;
      }

      // Delta time between frames — the render loop is no longer artificially
      // capped at 42 fps, and the simulation below is frame-rate independent.
      let frameDt = lastFrameTime === 0 ? 1 / 60 : (time - lastFrameTime) / 1000;
      if (time - lastFrameTime > 900) frameDt = 1 / 60; // backgrounded/throttled gap
      lastFrameTime = time;
      if (frameDt > 0.34) frameDt = 0.34;
      if (frameDt < 0) frameDt = 0;

      const settings = gateStateRef.current;
      if (settings.finalStage > 0 && previousFinalStage <= 0) cinematicElapsed = 0;
      if (settings.finalStage === 0) cinematicElapsed = -1;
      previousFinalStage = settings.finalStage;
      if (cinematicElapsed >= 0) cinematicElapsed += frameDt;

      syncItems();

      // fixed-step simulation, accumulator based
      accumulator += frameDt;
      let steps = 0;
      while (accumulator >= FIXED_STEP && steps < MAX_STEPS_PER_FRAME) {
        stepSimulation(FIXED_STEP, settings);
        accumulator -= FIXED_STEP;
        steps += 1;
      }
      if (accumulator > FIXED_STEP * MAX_STEPS_PER_FRAME) accumulator = 0;

      // ---- gate opening ------------------------------------------
      const opening = settings.gateOpen ? Math.min(1, Number(world.gate.userData.opening || 0) + frameDt * 1.35) : 0;
      world.gate.userData.opening = opening;
      world.gate.visible = settings.locked || opening < 0.97;
      world.gate.scale.x = settings.locked ? 1 : 1 - opening;
      world.gate.position.y = settings.locked ? 0 : Math.sin(opening * Math.PI) * 0.08;

      // ---- Fosha's rig -------------------------------------------
      fosh.root.visible = !settings.locked;
      if (settings.finalStage >= 1) {
        fosh.root.position.set(0, -0.02 + Math.sin(simTime * 3) * 0.022, 3.45);
        fosh.root.rotation.y = Math.PI;
        fosh.arms.forEach((arm, i) => {
          arm.rotation.x = settings.finalStage >= 6 ? (i === 0 ? -0.85 : 0.85) + Math.sin(simTime * 4) * 0.06 : Math.sin(simTime * 2) * 0.05 + (i === 0 ? 0 : 0.05);
        });
        fosh.legs.forEach((leg) => { leg.rotation.x = 0; });
      } else if (!settings.locked) {
        fosh.root.position.x = player.x;
        fosh.root.position.z = player.z;
        if (!isAirborne) fosh.root.position.y = -0.02 + (moveAmount > 0.05 ? Math.sin(simTime * 7.5) * 0.012 * moveAmount : Math.sin(simTime * 2) * 0.027);
        // smooth turn toward facing direction
        let delta = facing - fosh.root.rotation.y;
        while (delta > Math.PI) delta -= Math.PI * 2;
        while (delta < -Math.PI) delta += Math.PI * 2;
        fosh.root.rotation.y += delta * Math.min(1, 20 * frameDt);
        const swing = Math.sin(walkPhase) * 0.62 * moveAmount;
        fosh.arms.forEach((arm, i) => { arm.rotation.x = swing * (i === 0 ? 1 : -1) * 0.85; });
        fosh.legs.forEach((leg, i) => { leg.rotation.x = -swing * (i === 0 ? 1 : -1); });
        fosh.head.rotation.z = Math.sin(simTime * 1.2) * 0.025;
        fosh.root.rotation.x = -0.045 * moveAmount; // gentle forward lean while moving
      }

      // ---- Hammam's rig ------------------------------------------
      hammam.root.visible = settings.finalStage >= 4;
      if (settings.finalStage >= 4) {
        const elapsed = cinematicElapsed >= 0 ? cinematicElapsed : 0;
        const approach = THREE.MathUtils.clamp((elapsed - 8.4) / 2.6, 0, 1);
        const easing = approach * approach * (3 - 2 * approach);
        hammam.root.position.set(0, -0.02 + Math.sin(simTime * 4) * 0.025, -5.4 + easing * 7.5);
        hammam.root.rotation.y = 0;
        if (settings.finalStage >= 6) {
          hammam.arms.forEach((arm, i) => { arm.rotation.x = (i === 0 ? -0.85 : 0.85) + Math.sin(simTime * 4) * 0.06; });
          hammam.legs.forEach((leg) => { leg.rotation.x = 0; });
        } else {
          const walking = approach > 0 && approach < 1;
          const phase = simTime * (walking ? 7 : 4);
          hammam.arms.forEach((arm, i) => { arm.rotation.x = Math.sin(phase * 0.7) * (walking ? 0.5 : 0.11) * (i === 0 ? 1 : -1); });
          hammam.legs.forEach((leg, i) => { leg.rotation.x = Math.sin(phase + i * Math.PI) * (walking ? 0.38 : 0.12); });
        }
      }

      // ---- items idle animation + proximity highlight -------------
      for (const [id, group] of itemMap) {
        const item = itemList.get(id);
        if (!item) continue;
        group.rotation.y += frameDt * (item.type === "star" ? 0.68 : 0.14);
        group.position.y = Math.sin(simTime * 2.2 + item.x * 1.2) * 0.08;
        if (id === currentNear && !consumed.has(id)) {
          group.scale.setScalar(1 + Math.sin(simTime * 5) * 0.045);
        }
      }

      // ---- throttled React position sync (every ~120ms) -----------
      if (time - lastSent > 115 && !settings.locked) {
        if (player.x !== lastReported.x || player.z !== lastReported.z) {
          lastSent = time;
          lastReported.x = player.x;
          lastReported.z = player.z;
          callbacksRef.current.onPosition({ x: player.x, z: player.z });
        }
      }

      // ---- snow (single typed-array pass, no allocations) --------
      if (snow.visible) {
        for (let i = 0; i < snowCount; i += 1) {
          const o = i * 3;
          let y = snowPositions[o + 1] - snowSpeeds[i] * frameDt;
          if (y < -0.5) y = 10.5 + Math.random() * 2;
          snowPositions[o + 1] = y;
          snowPositions[o] += Math.sin(simTime * 0.45 + snowDrift[i]) * frameDt * 0.11;
        }
        snowAttribute.needsUpdate = true;
      }

      // ---- drifting hearts ---------------------------------------
      const hearts = world.fogHearts;
      for (let i = 0; i < hearts.length; i += 1) {
        const child = hearts[i];
        child.position.y += Math.sin(simTime + child.userData.floatSeed) * frameDt * 0.22;
        child.rotation.z = Math.sin(simTime * 0.8 + i) * 0.2;
      }

      // ---- ambient light modulation ------------------------------
      const finalLift = settings.finalStage > 0 ? Math.min(settings.finalStage * 0.2, 1.25) : 0;
      (world.stars.material as THREE.PointsMaterial).opacity = 0.68 + Math.sin(simTime * 1.4) * 0.18;
      world.cityGlow.intensity = 1.15 + finalLift + Math.sin(simTime) * 0.1;
      world.goldGlow.intensity = 1.25 + (settings.finalStage > 0 ? 1.2 : 0) + Math.sin(simTime * 1.7) * 0.16;

      // ---- finale: heart of stars + fireworks --------------------
      if (settings.finalStage >= 7) {
        heartSky.visible = true;
        heartSky.scale.lerp(tmpVec, Math.min(1, frameDt * 0.65));
        const skyMat = heartSky.material as THREE.PointsMaterial;
        skyMat.opacity = Math.min(1, skyMat.opacity + frameDt * 0.35);
        heartSky.rotation.z = Math.sin(simTime * 0.4) * 0.03;
        if (time > nextFirework) launchFirework(time);
      }
      for (let i = 0; i < fireworks.length; i += 1) {
        const burst = fireworks[i];
        if (!burst.points.visible) continue;
        burst.age += frameDt;
        const attr = burst.points.geometry.getAttribute("position") as THREE.BufferAttribute;
        const arr = attr.array as Float32Array;
        const t = burst.age;
        const gravity = 1.9 * t * t;
        for (let j = 0; j < FIREWORK_COUNT; j += 1) {
          const o = j * 3;
          arr[o] = burst.velocity[o] * t;
          arr[o + 1] = burst.velocity[o + 1] * t - gravity;
          arr[o + 2] = burst.velocity[o + 2] * t;
        }
        attr.needsUpdate = true;
        burst.points.material.opacity = Math.max(0, 1 - burst.age / burst.lifetime);
        if (burst.age > burst.lifetime) burst.points.visible = false;
      }

      // ---- camera -------------------------------------------------
      const camBlend = Math.min(1, frameDt * 10);
      cameraTargetX += ((player.x * (settings.finalStage ? 0 : 0.26)) - cameraTargetX) * camBlend;
      camera.position.x += (cameraTargetX - camera.position.x) * camBlend;
      if (settings.finalStage >= 1) {
        const ease = Math.min(1, frameDt * 2.4);
        camera.position.y += ((settings.finalStage >= 5 ? 9.8 : 10.7) - camera.position.y) * ease;
        camera.position.z += ((settings.finalStage >= 5 ? 18 : 20.2) - camera.position.z) * ease;
      } else {
        // creep back to the home framing after the finale is left behind
        camera.position.y += (11.3 - camera.position.y) * Math.min(1, frameDt * 1.5);
        camera.position.z += (19.8 - camera.position.z) * Math.min(1, frameDt * 1.5);
      }
      camera.lookAt(
        settings.finalStage >= 1 ? 0 : player.x * 0.1,
        settings.finalStage >= 1 ? 1.65 : 1.15,
        -1.25,
      );

      renderer.render(scene, camera);

      // ---- adaptive quality --------------------------------------
      if (document.hidden || throttled) {
        perfWindowStart = -1;
        perfFrames = 0;
        return;
      }
      if (perfWindowStart < 0) {
        perfWindowStart = time;
        perfFrames = 0;
        return;
      }
      perfFrames += 1;
      const elapsedWindow = time - perfWindowStart;
      if (elapsedWindow >= 1500) {
        const fps = (perfFrames / elapsedWindow) * 1000;
        perfWindowStart = time;
        perfFrames = 0;
        if (fps < 44 && qualityLevel < 2) {
          slowWindows += 1;
          fastWindows = 0;
          if (slowWindows >= 2) {
            slowWindows = 0;
            applyQuality(qualityLevel + 1);
          }
        } else if (fps > 57) {
          fastWindows += 1;
          slowWindows = 0;
          if (fastWindows >= 6 && qualityLevel > 0) {
            fastWindows = 0;
            applyQuality(qualityLevel - 1);
          }
        }
      }
    };
    animationId = requestAnimationFrame(tick);

    const onVisibility = () => {
      // avoid a huge delta spike after tab switching
      lastFrameTime = 0;
      accumulator = 0;
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelAnimationFrame(animationId);
      document.removeEventListener("visibilitychange", onVisibility);
      resizeObserver.disconnect();
      window.removeEventListener("resize", resize);
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.Sprite) {
          if (obj.geometry && obj.geometry !== heartShape) obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((mat) => mat.dispose());
          else if (obj.material !== undefined) obj.material.dispose();
        }
      });
      materialCache.forEach((mat) => mat.dispose());
      materialCache.clear();
      if (glowTexture) {
        glowTexture.dispose();
        glowTexture = null;
      }
      renderer.dispose();
    };
  }, [inputRef]);

  return <canvas ref={canvasRef} className="city-canvas" aria-label="مدينة رومانسية ثلاثية الأبعاد" />;
}
