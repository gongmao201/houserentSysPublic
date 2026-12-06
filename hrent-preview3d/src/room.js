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
