import * as THREE from 'three';

// Lambert 漫反射：环境光常量 + N·L，纯色 fallback，无贴图
const VERT = /* glsl */`
varying vec3 vNormal;
void main() {
  vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAG = /* glsl */`
precision mediump float;
varying vec3 vNormal;
uniform vec3 uColor;
uniform vec3 uDirLightPos; // 归一化的方向光向量
uniform vec3 uLightColor;
uniform float uAmbient;
void main() {
  vec3 N = normalize(vNormal);
  vec3 L = normalize(uDirLightPos);
  float ndl = max(dot(N, L), 0.0);
  vec3 c = uColor * (uAmbient + ndl * uLightColor);
  gl_FragColor = vec4(min(c, vec3(1.0)), 1.0);
}
`;

// 房间尺寸（米）：宽 5(x) × 深 4(z) × 高 2.8(y)
export const ROOM = { W: 5, D: 4, H: 2.8, T: 0.1 };

function makeMaterial(colorHex, shared) {
  return new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: Object.assign({ uColor: { value: new THREE.Color(colorHex) } }, shared)
  });
}

/**
 * 四面墙 + 地板 + 天花板，BoxGeometry 直接拼，无门窗洞口。
 * shared: 各面共用的光照 uniform 引用（uDirLightPos / uAmbient / uLightColor）
 */
export function createRoom(shared) {
  const { W, D, H, T } = ROOM;
  const group = new THREE.Group();

  const wallMain = '#e6ddcc';
  const wallAccent = '#d8c7a4';
  const parts = [
    // 地板
    { size: [W, T, D], pos: [0, -T / 2, 0], color: '#8a5a38' },
    // 天花板
    { size: [W, T, D], pos: [0, H + T / 2, 0], color: '#f2ede2' },
    // 北墙 (z = -D/2)
    { size: [W, H, T], pos: [0, H / 2, -D / 2 - T / 2], color: wallAccent },
    // 南墙 (z = +D/2)
    { size: [W, H, T], pos: [0, H / 2, D / 2 + T / 2], color: wallMain },
    // 西墙 (x = -W/2)
    { size: [T, H, D], pos: [-W / 2 - T / 2, H / 2, 0], color: wallMain },
    // 东墙 (x = +W/2)
    { size: [T, H, D], pos: [W / 2 + T / 2, H / 2, 0], color: wallMain }
  ];

  for (const p of parts) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(p.size[0], p.size[1], p.size[2]),
      makeMaterial(p.color, shared)
    );
    mesh.position.set(p.pos[0], p.pos[1], p.pos[2]);
    group.add(mesh);
  }
  return group;
}

/**
 * 按真实户型 JSON 生成房间（单位 cm，1:1 转米，居中到原点）。
 * layout 结构（见 hrent-wechat/pages/layout/editor/layout-model.js）：
 *   walls:   [{ from:[x,y], to:[x,y], thickness, height }]
 *   rooms:   [{ polygon:[[x,y],...] }]
 *   doors/windows: [{ wallId, offset, width }]
 * 返回 group.userData.radius 供相机取景。
 */
export function createRoomFromLayout(layout, shared) {
  const group = new THREE.Group();
  const walls = Array.isArray(layout && layout.walls) ? layout.walls : [];
  const rooms = Array.isArray(layout && layout.rooms) ? layout.rooms : [];
  const doors = Array.isArray(layout && layout.doors) ? layout.doors : [];
  const windows = Array.isArray(layout && layout.windows) ? layout.windows : [];

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const track = (x, y) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  };
  for (const w of walls) {
    if (!w || !Array.isArray(w.from) || !Array.isArray(w.to)) continue;
    track(Number(w.from[0]), Number(w.from[1]));
    track(Number(w.to[0]), Number(w.to[1]));
  }
  for (const r of rooms) {
    for (const p of (r && r.polygon) || []) {
      if (Array.isArray(p)) track(Number(p[0]), Number(p[1]));
    }
  }
  if (!Number.isFinite(minX)) {
    return createRoom(shared);
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const toX = (v) => (v - cx) / 100;
  const toZ = (v) => (v - cy) / 100;

  const wallMain = '#e6ddcc';
  const wallAccent = '#d8c7a4';
  const wallByIndex = (i) => (i % 3 === 0 ? wallAccent : wallMain);

  // 地板：每个房间多边形铺木地板（DoubleSide，避免法线方向导致黑面）
  rooms.forEach((room, idx) => {
    const polygon = (room && room.polygon) || [];
    if (polygon.length < 3) return;
    const shape = new THREE.Shape();
    polygon.forEach((p, i) => {
      const x = toX(Number(p[0]));
      const y = toZ(Number(p[1]));
      if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
    });
    shape.closePath();
    const geom = new THREE.ShapeGeometry(shape);
    const mat = new THREE.MeshBasicMaterial({
      color: idx % 2 === 0 ? '#b07a4e' : '#a06a42',
      side: THREE.DoubleSide
    });
    const floor = new THREE.Mesh(geom, mat);
    // Shape 在 XY 平面：绕 X 轴 +90° 后 y→z，正好与户型坐标系一致
    floor.rotation.x = Math.PI / 2;
    floor.position.y = 0.005;
    group.add(floor);
  });

  // 墙体：BoxGeometry 沿墙段方向摆放，厚度/高度取自户型
  walls.forEach((wall, idx) => {
    if (!wall || !Array.isArray(wall.from) || !Array.isArray(wall.to)) return;
    const x1 = Number(wall.from[0]), y1 = Number(wall.from[1]);
    const x2 = Number(wall.to[0]), y2 = Number(wall.to[1]);
    const dx = x2 - x1, dy = y2 - y1;
    const lenCm = Math.hypot(dx, dy);
    if (lenCm < 1) return;
    const len = lenCm / 100;
    const thickCm = Number(wall.thickness) > 0 ? Number(wall.thickness) : 24;
    const heightCm = Number(wall.height) > 0 ? Number(wall.height) : 280;
    const thick = thickCm / 100;
    const height = heightCm / 100;
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(len, height, thick),
      makeMaterial(wallByIndex(idx), shared)
    );
    mesh.position.set(toX((x1 + x2) / 2), height / 2, toZ((y1 + y2) / 2));
    mesh.rotation.y = -Math.atan2(dy, dx);
    group.add(mesh);

    // 门窗：贴在墙面上做可视化标记（不做洞口布尔运算，MVP 够用）
    registerOpening(group, wall, doors, true, dx, dy, lenCm, toX, toZ, heightCm);
    registerOpening(group, wall, windows, false, dx, dy, lenCm, toX, toZ, heightCm);
  });

  const radius = Math.max(Math.hypot((maxX - minX) / 100, (maxY - minY) / 100) / 2, 1.5);
  group.userData.radius = radius;
  return group;
}

function registerOpening(group, wall, list, isDoor, dx, dy, lenCm, toX, toZ, heightCm) {
  for (const item of list) {
    if (!item || item.wallId !== wall.id) continue;
    const widthCm = Number(item.width) > 0 ? Number(item.width) : (isDoor ? 90 : 120);
    if (lenCm < widthCm) continue;
    const offset = Math.min(Math.max(Number(item.offset) || 0, 0), lenCm - widthCm);
    const t = (offset + widthCm / 2) / lenCm;
    const px = Number(wall.from[0]) + dx * t;
    const py = Number(wall.from[1]) + dy * t;
    const width = widthCm / 100;
    const height = (isDoor ? Math.min(210, heightCm) : 120) / 100;
    // 厚度做出墙面两侧，避免相机在室外时门窗标记被墙体完全遮住
    const geom = new THREE.BoxGeometry(width, height, 0.16);
    const mat = isDoor
      ? new THREE.MeshBasicMaterial({ color: '#c2703a' })
      : new THREE.MeshBasicMaterial({ color: '#7fc3ef', transparent: true, opacity: 0.75 });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(toX(px), isDoor ? height / 2 : 1.35, toZ(py));
    mesh.rotation.y = -Math.atan2(dy, dx);
    group.add(mesh);
  }
}
