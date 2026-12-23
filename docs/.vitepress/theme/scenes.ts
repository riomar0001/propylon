import {
  AmbientLight,
  BoxGeometry,
  type BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  ExtrudeGeometry,
  Fog,
  Group,
  InstancedMesh,
  LatheGeometry,
  MathUtils,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Scene,
  Shape,
  SphereGeometry,
  SpotLight,
  TorusGeometry,
  Vector2,
  WebGLRenderer,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type SceneName = 'hall' | 'gate' | 'checks' | 'scale' | 'drums' | 'hourglass' | 'key';

/** Where the visitor is. Every value is already smoothed. */
interface Input {
  readonly x: number;
  readonly y: number;
  /** The distance in pixels that the canvas is above the middle of the window. */
  readonly scroll: number;
  /** From 0 to 1. The page decides what it means, for example how far a door is open. */
  readonly value: number;
}

interface World {
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  resize?(aspect: number): void;
  update(input: Input): void;
}

export interface Handle {
  setValue(value: number): void;
  dispose(): void;
}

const PAGE = new Color('#0b0b0b').convertLinearToSRGB();

/** Lit stone that is drawn as white dots, in the pattern of the pictures in `public/art`. Glass shows only its edges. */
function stone(brightness = 1, emissive = 0, isGlass = false): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ emissive: 0xffffff, emissiveIntensity: emissive });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `float bayer2(vec2 p) { p = floor(p); return fract(p.x / 2.0 + p.y * p.y * 0.75); }
        float bayer4(vec2 p) { return bayer2(0.5 * p) * 0.25 + bayer2(p); }
        float bayer8(vec2 p) { return bayer4(0.5 * p) * 0.25 + bayer2(p); }
        void main() {`,
      )
      .replace(
        '#include <dithering_fragment>',
        `float light = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        // The power keeps the shadows dark. Without it, half of the dots are white almost everywhere.
        ${isGlass ? 'light = 0.75 * pow(1.0 - abs(normal.z), 1.5);' : ''}
        float dot8 = step(bayer8(gl_FragCoord.xy) + 0.0078, pow(light, 1.6));
        ${isGlass ? 'if (dot8 < 0.5) discard;' : ''}
        gl_FragColor = vec4(mix(vec3(${PAGE.r.toFixed(4)}), vec3(${brightness.toFixed(2)}), dot8), 1.0);`,
      );
  };
  material.customProgramCacheKey = () => `stone-${brightness}-${isGlass}`;
  return material;
}

/** A piece of a fluted column. The flutes meet in sharp edges, as on a Doric column. */
function fluted(topRadius: number, bottomRadius: number, height: number): BufferGeometry {
  const shaft = new CylinderGeometry(topRadius, bottomRadius, height, 160, 1);
  const position = shaft.getAttribute('position');
  for (let i = 0; i < position.count; i += 1) {
    const [x, z] = [position.getX(i), position.getZ(i)];
    const flute = 1 - 0.09 * Math.abs(Math.sin(Math.atan2(z, x) * 10));
    position.setX(i, x * flute);
    position.setZ(i, z * flute);
  }
  shaft.computeVertexNormals();
  return shaft;
}

/** The top of a column, which stands on y = 0. */
function capital(top: number, radius: number): BufferGeometry {
  const profile = [
    [0.8, 0],
    [0.86, 0.05],
    [0.82, 0.1],
    [1.05, 0.3],
    [1.25, 0.5],
    [1.3, 0.62],
  ].map(([r, y]) => new Vector2((r ?? 0) * radius, (y ?? 0) * top));
  return mergeGeometries([
    new LatheGeometry(profile, 48),
    box(radius * 2.75, top * 0.38, radius * 2.75, 0, top * 0.81, 0),
  ]);
}

/** A fluted Doric column that stands on y = 0. */
function columnGeometry(height: number, radius: number): BufferGeometry {
  const shaftHeight = height * 0.88;
  return mergeGeometries([
    fluted(radius * 0.8, radius, shaftHeight).translate(0, shaftHeight / 2, 0),
    capital(height - shaftHeight, radius).translate(0, shaftHeight, 0),
  ]);
}

function box(width: number, height: number, depth: number, x: number, y: number, z: number): BufferGeometry {
  return new BoxGeometry(width, height, depth).translate(x, y, z);
}

/** Two rows of columns. Scrolling walks between them. */
function hall(): World {
  const scene = new Scene();
  scene.fog = new Fog(0x000000, 7, 27);
  const camera = new PerspectiveCamera(50, 1, 0.1, 60);
  const material = stone(0.66);
  const PAIRS = 9;
  const SPACING = 4.6;
  const columns = new InstancedMesh(columnGeometry(7.4, 0.85), material, PAIRS * 2);
  columns.frustumCulled = false;
  const beam = new BoxGeometry(2.2, 1.2, PAIRS * SPACING + 4);
  const beams = [-1, 1].map(() => new Mesh(beam, material));
  const floor = new Mesh(new PlaneGeometry(60, 80).rotateX(-Math.PI / 2), material);
  const lamp = new PointLight(0xffffff, 72, 0, 1.7);
  scene.add(columns, ...beams, floor, lamp, new AmbientLight(0xffffff, 0.05));

  return {
    scene,
    camera,
    resize(aspect) {
      // A phone sees a narrow slice, so the rows stand closer together there.
      const half = MathUtils.clamp(5.2 * (aspect / 1.4), 2, 5.6);
      const matrix = new Matrix4();
      for (let i = 0; i < PAIRS; i += 1) {
        for (const [row, side] of [-1, 1].entries()) {
          columns.setMatrixAt(i * 2 + row, matrix.makeTranslation(side * half, 0, -6.5 - i * SPACING));
        }
      }
      columns.instanceMatrix.needsUpdate = true;
      beams.forEach((mesh, i) => mesh.position.set((i * 2 - 1) * half, 8, -6.5 - ((PAIRS - 1) * SPACING) / 2));
    },
    update({ x, y, scroll }) {
      const z = -MathUtils.clamp(scroll * 0.007, 0, 12);
      camera.position.set(x * 0.9, 2.3 - y * 0.35, z);
      camera.lookAt(x * 0.2, 3.5, z - 10);
      lamp.position.set(x * 2, 3.4, z - 4.5);
    },
  };
}

/** The temple of the demo. Its doors hold back the light behind them. */
function gate(): World {
  const scene = new Scene();
  const camera = new PerspectiveCamera(26, 2, 0.1, 80);
  const material = stone();
  const solid = (geometry: BufferGeometry): Mesh => {
    const mesh = new Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  };

  const roof = new Shape([new Vector2(-5.1, 0), new Vector2(5.1, 0), new Vector2(0, 1.5)]);
  const recess = new Shape([new Vector2(-4.1, 0.16), new Vector2(4.1, 0.16), new Vector2(0, 1.32)]);
  roof.holes.push(recess);
  const triglyphs = Array.from({ length: 11 }, (_, i) => i * 0.92 - 4.6).flatMap((x) =>
    [-0.13, 0, 0.13].map((offset) => box(0.08, 0.42, 0.08, x + offset, 4.32, 2.92)),
  );
  const columns = [-4.2, -2.6, -1.25, 1.25, 2.6, 4.2].map((x) => columnGeometry(3.5, 0.34).translate(x, 0.45, 2.3));
  const building = mergeGeometries(
    [
      box(10.6, 0.15, 7, 0, 0.075, 0.2),
      box(10.2, 0.15, 6.6, 0, 0.225, 0.2),
      box(9.8, 0.15, 6.2, 0, 0.375, 0.2),
      box(3.95, 3.5, 0.3, -2.725, 2.2, 0),
      box(3.95, 3.5, 0.3, 2.725, 2.2, 0),
      box(1.5, 0.75, 0.3, 0, 3.575, 0),
      box(9.6, 0.6, 5.6, 0, 4.25, 0.05),
      box(10.2, 0.14, 6.1, 0, 4.62, 0.1),
      ...triglyphs,
      ...columns,
    ].map((geometry) => geometry.toNonIndexed()),
  );
  const back = new ExtrudeGeometry(new Shape([new Vector2(-4.6, 0.05), new Vector2(4.6, 0.05), new Vector2(0, 1.42)]), {
    depth: 0.1,
    bevelEnabled: false,
  }).translate(0, 4.69, 2.5);
  const pediment = new ExtrudeGeometry(roof, { depth: 0.6, bevelEnabled: false }).translate(0, 4.69, 2.55);

  const leaves = [-1, 1].map((side) => {
    const hinge = new Group();
    hinge.position.set(side * 0.75, 0.45, 0.12);
    const panels = [0.75, 1.95].map((y) => box(0.46, 0.85, 0.05, -side * 0.375, y, 0.06));
    hinge.add(solid(mergeGeometries([box(0.74, 2.74, 0.08, -side * 0.375, 1.37, 0), ...panels])));
    scene.add(hinge);
    return { hinge, side };
  });

  const inside = new Mesh(new PlaneGeometry(2.4, 3.4).translate(0, 2.1, -0.9), stone(1, 1.4));
  const ground = solid(new PlaneGeometry(60, 40).rotateX(-Math.PI / 2));
  ground.castShadow = false;

  const beam = new SpotLight(0xffffff, 260, 0, 0.75, 0.3, 1.6);
  beam.position.set(0, 2.9, -0.8);
  beam.target.position.set(0, 0, 5);
  beam.castShadow = true;
  beam.shadow.mapSize.set(1024, 1024);
  beam.shadow.camera.near = 0.2;
  beam.shadow.bias = -0.002;
  const moon = new DirectionalLight(0xffffff, 1.5);
  moon.position.set(9, 7, 8);
  moon.castShadow = true;
  moon.shadow.mapSize.set(1024, 1024);
  moon.shadow.bias = -0.002;
  Object.assign(moon.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, far: 30 });
  scene.add(solid(building), solid(back), solid(pediment), inside, ground, beam, beam.target, moon);
  scene.add(new AmbientLight(0xffffff, 0.16));
  scene.fog = new Fog(0x000000, 18, 34);

  return {
    scene,
    camera,
    resize(aspect) {
      camera.fov = aspect < 1.4 ? 38 : 24;
    },
    update({ x, y, value }) {
      const yaw = x * 0.75;
      camera.position.set(Math.sin(yaw) * 19, 3.4 - y * 1.8, Math.cos(yaw) * 19);
      camera.lookAt(0, 2.75, 1);
      for (const { hinge, side } of leaves) hinge.rotation.y = side * value * 1.75;
    },
  };
}

/** Three gateways, one for each check. The request is a ball of light, and each grille lifts when it comes near. */
function checks(): World {
  const scene = new Scene();
  const camera = new PerspectiveCamera(24, 2, 0.1, 60);
  const material = stone();
  const places = [-3.4, 0, 3.4];
  const gateway = mergeGeometries([
    box(0.7, 3, 0.7, 0, 1.5, -1.25),
    box(0.7, 3, 0.7, 0, 1.5, 1.25),
    box(0.9, 0.55, 3.6, 0, 3.27, 0),
    box(1.1, 0.16, 3.9, 0, 3.62, 0),
  ]);
  const bars = [-0.75, -0.375, 0, 0.375, 0.75].map((z) => box(0.09, 2.9, 0.09, 0, 1.45, z));
  const rails = [0.6, 1.4, 2.2].map((y) => box(0.09, 0.09, 1.8, 0, y, 0));
  const grille = mergeGeometries([...bars, ...rails]);
  const grilles = places.map((x) => {
    const mesh = new Mesh(grille, material);
    mesh.position.x = x;
    const frame = new Mesh(gateway, material);
    frame.position.x = x;
    scene.add(mesh, frame);
    return mesh;
  });
  const ball = new Mesh(new SphereGeometry(0.42, 40, 24), stone(1, 2));
  const glow = new PointLight(0xffffff, 14, 0, 1.6);
  const moon = new DirectionalLight(0xffffff, 0.9);
  moon.position.set(-4, 6, 8);
  const floor = new Mesh(new PlaneGeometry(50, 30).rotateX(-Math.PI / 2), material);
  scene.fog = new Fog(0x000000, 17, 27);
  scene.add(ball, glow, moon, floor, new AmbientLight(0xffffff, 0.12));

  return {
    scene,
    camera,
    resize(aspect) {
      camera.fov = aspect < 1.8 ? 36 : 24;
    },
    update({ x, y, scroll }) {
      const at = MathUtils.clamp(scroll * 0.018 + 1.7, -6.2, 6.2);
      ball.position.set(at, 1.1, 0);
      glow.position.copy(ball.position);
      for (const mesh of grilles) {
        mesh.position.y = 2.75 * (1 - MathUtils.smoothstep(Math.abs(at - mesh.position.x), 0.9, 2));
      }
      camera.position.set(-12.5 + x * 3, 4.6 - y * 1.2, 11);
      camera.lookAt(0.3, 1.75, 0);
    },
  };
}

/** The left pan holds the permissions of the role. The right pan holds what its editor may give. */
function scale(): World {
  const scene = new Scene();
  const camera = new PerspectiveCamera(26, 2, 0.1, 60);
  const material = stone();
  const WEIGHTS = 5;
  const post = mergeGeometries([
    new CylinderGeometry(1.25, 1.4, 0.22, 64).translate(0, 0.11, 0),
    new CylinderGeometry(0.9, 1, 0.2, 64).translate(0, 0.32, 0),
    fluted(0.17, 0.26, 3.6).translate(0, 2.2, 0),
    new SphereGeometry(0.3, 32, 20).translate(0, 4.15, 0),
  ]);
  const arm = new Mesh(
    mergeGeometries([
      new CylinderGeometry(0.09, 0.09, 5.6, 24).rotateZ(Math.PI / 2),
      new SphereGeometry(0.17, 24, 16).translate(-2.8, 0, 0),
      new SphereGeometry(0.17, 24, 16).translate(2.8, 0, 0),
    ]),
    material,
  );
  arm.position.y = 4.15;
  const chains = [0, 1, 2].map((i) =>
    new CylinderGeometry(0.022, 0.022, 2.12, 6)
      .translate(0, -1.06, 0)
      .rotateZ(0.42)
      .rotateY((i * Math.PI * 2) / 3 + 0.5),
  );
  const dish = new LatheGeometry(
    [
      new Vector2(0, -2.2),
      new Vector2(0.6, -2.15),
      new Vector2(1, -1.92),
      new Vector2(0.94, -1.92),
      new Vector2(0, -2.08),
    ],
    64,
  );
  const pan = mergeGeometries([...chains, dish]);
  const weight = new BoxGeometry(0.5, 0.5, 0.5);
  const spots = [
    [-0.45, 0, 0.1],
    [0.05, 0, 0.3],
    [0.48, 0, -0.05],
    [-0.2, 0.42, 0.15],
    [0.26, 0.42, 0.12],
  ] as const;
  const pans = [-1, 1].map((side) => {
    const group = new Group();
    group.add(new Mesh(pan, material));
    const weights = spots.map(([x, y, z]) => {
      const mesh = new Mesh(weight, material);
      mesh.position.set(x * 1.1, y * 1.2 - 1.8, z);
      mesh.rotation.y = x;
      group.add(mesh);
      return mesh;
    });
    scene.add(group);
    return { group, weights, side };
  });
  const lamp = new DirectionalLight(0xffffff, 2);
  lamp.position.set(5, 6, 6);
  scene.add(new Mesh(post, material), arm, lamp, new AmbientLight(0xffffff, 0.12));

  return {
    scene,
    camera,
    update({ x, y, value }) {
      const angle = (value - 1) * 0.32;
      arm.rotation.z = angle;
      for (const { group, weights, side } of pans) {
        group.position.set(side * 2.8 * Math.cos(angle), 4.15 + side * 2.8 * Math.sin(angle), 0);
        weights.forEach((mesh, i) => {
          mesh.scale.setScalar(side === 1 ? 1 : Math.max(MathUtils.clamp(value * WEIGHTS - i, 0, 1), 0.001));
        });
      }
      const yaw = x * 0.6;
      camera.position.set(Math.sin(yaw) * 13, 6.2 - y * 1.5, Math.cos(yaw) * 13);
      camera.lookAt(0, 2.25, 0);
    },
  };
}

/** Two columns that put themselves together, stone by stone, on both sides of the code. */
function drums(): World {
  const scene = new Scene();
  const camera = new PerspectiveCamera(20, 2, 0.1, 80);
  const DISTANCE = 31;
  camera.position.set(0, 4.6, DISTANCE);
  const material = stone(0.8);
  const COUNT = 6;
  const HEIGHT = 1.18;
  const radius = (level: number): number => 0.98 - level * 0.035;
  const pieces = Array.from({ length: COUNT }, (_, i) => fluted(radius(i + 1), radius(i), HEIGHT - 0.03));
  pieces.push(capital(1, 0.95).translate(0, -HEIGHT / 2, 0));
  const columns = [-1, 1].map((side) => {
    const group = new Group();
    const stones = pieces.map((geometry) => new Mesh(geometry, material));
    group.add(...stones, new Mesh(box(2.5, 0.3, 2.5, 0, -0.15, 0), material));
    scene.add(group);
    return { group, stones, side };
  });
  const lamp = new DirectionalLight(0xffffff, 1.9);
  lamp.position.set(0, 7, 9);
  scene.add(lamp, new AmbientLight(0xffffff, 0.06));

  return {
    scene,
    camera,
    resize(aspect) {
      const halfWidth = Math.tan(MathUtils.degToRad(camera.fov / 2)) * DISTANCE * aspect;
      for (const { group, side } of columns) group.position.x = side * (halfWidth - 1.95);
    },
    update({ x, scroll }) {
      const progress = MathUtils.clamp((scroll + 520) / 480, 0, 1) * pieces.length;
      for (const { group, stones, side } of columns) {
        stones.forEach((mesh, i) => {
          const lift = 1 - MathUtils.smoothstep(progress, i * 0.8, i * 0.8 + 1.8);
          mesh.position.y = HEIGHT * (i + 0.5) + lift * (3 + i * 0.5);
          mesh.rotation.set(lift * 0.5 * side, lift * 2.2, lift * 0.35);
        });
        group.rotation.y = x * 0.5;
      }
      camera.lookAt(0, 4, 0);
    },
  };
}

/** The sand runs down while the visitor scrolls. */
function hourglass(): World {
  const scene = new Scene();
  const camera = new PerspectiveCamera(26, 1, 0.1, 60);
  const material = stone();
  const sand = stone(1, 0.35);
  const plate = (y: number): BufferGeometry => new CylinderGeometry(1.75, 1.75, 0.28, 64).translate(0, y, 0);
  const posts = [0, 1, 2].map((i) => {
    const angle = (i * Math.PI * 2) / 3 + 0.6;
    return new CylinderGeometry(0.1, 0.1, 5, 20).translate(Math.cos(angle) * 1.5, 0, Math.sin(angle) * 1.5);
  });
  const outline = Array.from({ length: 41 }, (_, i) => {
    const y = i / 20 - 1;
    return new Vector2(0.1 + 1.12 * Math.sin((Math.abs(y) ** 0.8 * Math.PI) / 1.7), y * 2.36);
  });
  const glass = new Mesh(new LatheGeometry(outline, 72), stone(0.9, 0, true));
  const upper = new Mesh(new ConeGeometry(1, 1.7, 56).rotateX(Math.PI).translate(0, 0.85, 0), sand);
  const lower = new Mesh(new ConeGeometry(1.08, 1.5, 56).translate(0, 0.75, 0), sand);
  lower.position.y = -2.36;
  const stream = new Mesh(new CylinderGeometry(0.035, 0.035, 2.3, 8).translate(0, -1.15, 0), sand);
  const model = new Group();
  model.add(new Mesh(mergeGeometries([plate(2.5), plate(-2.5), ...posts]), material), glass, upper, lower, stream);
  const lamp = new DirectionalLight(0xffffff, 2);
  lamp.position.set(5, 5, 6);
  scene.add(model, lamp, new AmbientLight(0xffffff, 0.1));
  camera.position.set(0, 1.4, 13.6);
  camera.lookAt(0, 0, 0);

  return {
    scene,
    camera,
    update({ x, y, scroll }) {
      const fallen = MathUtils.clamp(0.5 + scroll / 900, 0.02, 0.98);
      upper.scale.setScalar(Math.cbrt(1 - fallen));
      lower.scale.setScalar(Math.cbrt(fallen));
      stream.visible = fallen < 0.98;
      model.rotation.set(y * 0.25, x * 0.9 + scroll * 0.002, 0.14);
    },
  };
}

function key(): World {
  const scene = new Scene();
  const camera = new PerspectiveCamera(30, 1, 0.1, 40);
  camera.position.set(0, 0, 12);
  const upright = (geometry: BufferGeometry, y: number): BufferGeometry => geometry.translate(0, y, 0);
  const model = new Mesh(
    mergeGeometries([
      upright(new TorusGeometry(0.95, 0.24, 24, 72), 1.75),
      upright(new TorusGeometry(0.42, 0.13, 20, 48), 1.75),
      box(0.18, 0.5, 0.2, 0, 2.4, 0),
      box(0.18, 0.5, 0.2, 0, 1.1, 0),
      box(0.5, 0.18, 0.2, -0.65, 1.75, 0),
      box(0.5, 0.18, 0.2, 0.65, 1.75, 0),
      upright(new CylinderGeometry(0.36, 0.36, 0.16, 40), 0.55),
      upright(new CylinderGeometry(0.28, 0.28, 0.14, 40), 0.3),
      upright(new CylinderGeometry(0.17, 0.17, 3.4, 40), -1.1),
      box(0.95, 0.3, 0.2, 0.55, -1.6, 0),
      box(0.7, 0.3, 0.2, 0.45, -2.05, 0),
      box(0.95, 0.3, 0.2, 0.55, -2.5, 0),
      box(0.26, 1.1, 0.2, 0.28, -2.05, 0),
    ]),
    stone(),
  );
  const tilt = new Group();
  tilt.rotation.z = -0.75;
  tilt.add(model);
  const lamp = new DirectionalLight(0xffffff, 2.1);
  lamp.position.set(5, 5, 6);
  scene.add(tilt, lamp, new AmbientLight(0xffffff, 0.08));
  return {
    scene,
    camera,
    update({ x, y, scroll }) {
      model.rotation.y = 0.45 + scroll * 0.0045 + x * 0.8;
      tilt.rotation.x = y * 0.35;
    },
  };
}

function aboveMiddle(canvas: HTMLCanvasElement): number {
  const { y, height } = canvas.getBoundingClientRect();
  return innerHeight / 2 - y - height / 2;
}

const WORLDS: Readonly<Record<SceneName, () => World>> = {
  hall,
  gate,
  checks,
  scale,
  drums,
  hourglass,
  key,
};

/**
 * Draws a scene until `dispose`. It draws only after something changed, and only while the canvas is on the screen.
 * Throws when the browser cannot use WebGL.
 */
export function mountScene(canvas: HTMLCanvasElement, name: SceneName, dotSize: number, onLost: () => void): Handle {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: 'low-power' });
  renderer.shadowMap.enabled = name === 'gate';
  const { scene, camera, resize, update } = WORLDS[name]();
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const events = new AbortController();
  const now = { x: 0, y: 0, scroll: still ? 0 : aboveMiddle(canvas), value: 0 };
  const goal = { ...now };
  let frame = 0;
  let last = 0;
  let isVisible = false;

  const draw = (time: number): void => {
    frame = 0;
    // After a pause the first step must not jump.
    const step = Math.min((time - last) / 1000, 0.05);
    last = time;
    let isMoving = false;
    for (const field of ['x', 'y', 'scroll', 'value'] as const) {
      const isClose = Math.abs(goal[field] - now[field]) < (field === 'scroll' ? 0.5 : 0.002);
      now[field] = still || isClose ? goal[field] : MathUtils.damp(now[field], goal[field], 5, step);
      isMoving ||= now[field] !== goal[field];
    }
    update(now);
    renderer.render(scene, camera);
    if (isMoving) request();
  };
  const request = (): void => {
    if (isVisible && frame === 0) frame = requestAnimationFrame(draw);
  };

  const sizes = new ResizeObserver(() => {
    const { clientWidth, clientHeight } = canvas;
    if (clientWidth === 0 || clientHeight === 0) return;
    renderer.setSize(Math.ceil(clientWidth / dotSize), Math.ceil(clientHeight / dotSize), false);
    camera.aspect = clientWidth / clientHeight;
    resize?.(camera.aspect);
    camera.updateProjectionMatrix();
    request();
  });
  sizes.observe(canvas);
  const visibility = new IntersectionObserver(([entry]) => {
    isVisible = entry?.isIntersecting ?? false;
    request();
  });
  visibility.observe(canvas);

  const listen = { passive: true, signal: events.signal } as const;
  if (!still) {
    addEventListener(
      'pointermove',
      ({ clientX, clientY }) => {
        const area = canvas.getBoundingClientRect();
        goal.x = MathUtils.clamp((clientX - area.x - area.width / 2) / (innerWidth / 2), -1, 1);
        goal.y = MathUtils.clamp((clientY - area.y - area.height / 2) / (innerHeight / 2), -1, 1);
        request();
      },
      listen,
    );
    addEventListener(
      'scroll',
      () => {
        goal.scroll = aboveMiddle(canvas);
        request();
      },
      listen,
    );
  }

  const dispose = (): void => {
    events.abort();
    sizes.disconnect();
    visibility.disconnect();
    cancelAnimationFrame(frame);
    isVisible = false;
    scene.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      (object.geometry as BufferGeometry).dispose();
      (object.material as Material).dispose();
    });
    renderer.dispose();
  };
  canvas.addEventListener('webglcontextlost', onLost, { signal: events.signal });

  return {
    setValue(value) {
      goal.value = MathUtils.clamp(value, 0, 1);
      request();
    },
    dispose,
  };
}
