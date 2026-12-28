import * as THREE from "./vendor/three.module.min.js";

const peaks = [
  ["web", "Веб", -20, -11, 28, 12, 10],
  ["education", "Образование", 19, -13, 22, 10, 9],
  ["data", "Данные", 1, 5, 20, 11, 11],
  ["media", "Медиа", -26, 15, 12, 9, 7],
  ["ai", "Модели", -5, -23, 18, 8, 7],
  ["infra", "Сети", 29, 8, 15, 9, 8],
  ["games", "Игры", 10, 22, 10, 10, 7],
  ["archive", "Архив", -38, -1, 9, 8, 9],
  ["forks", "Форки", 39, -7, 11, 7, 9],
];
function height(x, z) {
  const u = x + 2.6 * Math.sin(z * 0.12) + 1.2 * Math.sin((x + z) * 0.23),
    v = z + 2 * Math.cos(x * 0.14);
  let h = 0;
  for (const p of peaks)
    h +=
      p[4] *
      Math.exp(
        -0.5 * ((u - p[2]) ** 2 / p[5] ** 2 + (v - p[3]) ** 2 / p[6] ** 2),
      );
  return h;
}
function makeTerrain() {
  const nx = 146,
    nz = 104,
    dx = 0.84,
    x0 = (-nx * dx) / 2,
    z0 = (-nz * dx) / 2,
    values = new Float32Array((nx + 1) * (nz + 1));
  const vertices = [],
    indices = [],
    layers = [];
  for (let j = 0; j <= nz; j++)
    for (let i = 0; i <= nx; i++) {
      const x = x0 + i * dx,
        z = z0 + j * dx,
        h = height(x, z);
      values[j * (nx + 1) + i] = h;
      vertices.push(x, h, z);
    }
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      if (
        Math.max(
          values[a],
          values[a + 1],
          values[a + nx + 1],
          values[a + nx + 2],
        ) < 0.85
      )
        continue;
      indices.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2);
    }
  for (let h = 0.85; h < 45; h += 0.8) {
    const pts = [];
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i,
          v = [
            values[a],
            values[a + 1],
            values[a + nx + 2],
            values[a + nx + 1],
          ];
        if (Math.min(...v) > h || Math.max(...v) < h) continue;
        const coords = [
          [i, j],
          [i + 1, j],
          [i + 1, j + 1],
          [i, j + 1],
        ];
        for (let k = 0; k < 4; k++) {
          const n = (k + 1) % 4;
          if (v[k] < h === v[n] < h) continue;
          const t = (h - v[k]) / (v[n] - v[k]);
          pts.push(
            x0 + (coords[k][0] + t * (coords[n][0] - coords[k][0])) * dx,
            h + 0.12,
            z0 + (coords[k][1] + t * (coords[n][1] - coords[k][1])) * dx,
          );
        }
      }
    if (pts.length)
      layers.push({
        pts,
        color: new THREE.Color("#a65239").lerp(
          new THREE.Color("#ffd091"),
          Math.min(1, h / 34),
        ),
      });
  }
  return { vertices, indices, layers };
}
export function createTerrain(select, groups) {
  const host = document.getElementById("terrain"),
    markers = document.getElementById("markers"),
    rotate = document.getElementById("rotate");
  const scene = new THREE.Scene(),
    camera = new THREE.OrthographicCamera(-60, 60, 40, -40, 0.1, 600);
  const { vertices, indices, layers } = makeTerrain();
  let renderer, ctx, canvas;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: "low-power",
    });
    canvas = renderer.domElement;
  } catch {
    canvas = document.createElement("canvas");
    ctx = canvas.getContext("2d");
  }
  host.append(canvas);
  if (renderer) {
    const mesh = new THREE.BufferGeometry();
    mesh.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(vertices, 3),
    );
    mesh.setIndex(indices);
    scene.add(
      new THREE.Mesh(
        mesh,
        new THREE.MeshBasicMaterial({
          color: 0x282e2d,
          polygonOffset: true,
          polygonOffsetFactor: 2,
          polygonOffsetUnits: 2,
        }),
      ),
    );
    for (const layer of layers) {
      const g = new THREE.BufferGeometry();
      g.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(layer.pts, 3),
      );
      scene.add(
        new THREE.LineSegments(
          g,
          new THREE.LineBasicMaterial({ color: layer.color }),
        ),
      );
    }
    const grid = new THREE.GridHelper(110, 22, 0x35403e, 0x35403e);
    grid.position.y = -0.7;
    scene.add(grid);
  }
  const pins = peaks.map(([key, label, x, z]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className =
      "pin" + (["web", "education", "media"].includes(key) ? " named" : "");
    const name = groups.find((g) => g.key === key)?.title || label;
    button.title = name;
    button.setAttribute("aria-label", "Выбрать направление «" + name + "»");
    const text = document.createElement("span");
    text.textContent = label;
    button.append(document.createElement("i"), text);
    button.onclick = () => select(key);
    markers.append(button);
    return { button, pos: new THREE.Vector3(x, height(x, z) + 1.5, z) };
  });
  let angle = 0.22,
    w,
    h;
  const vec = new THREE.Vector3();
  function draw() {
    const aspect = w / h,
      half = Math.max(29, 59 / aspect);
    camera.left = -half * aspect;
    camera.right = half * aspect;
    camera.top = half;
    camera.bottom = -half;
    camera.position.set(145 * Math.sin(angle), 91, 145 * Math.cos(angle));
    camera.lookAt(0, 10, 0);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    if (renderer) renderer.render(scene, camera);
    else if (ctx) {
      ctx.clearRect(0, 0, w, h);
      ctx.lineWidth = 0.85;
      for (const { pts, color } of layers) {
        ctx.strokeStyle = color.getStyle();
        ctx.beginPath();
        for (let i = 0; i < pts.length; i += 3) {
          vec.fromArray(pts, i).project(camera);
          const x = ((vec.x + 1) * w) / 2,
            y = ((1 - vec.y) * h) / 2;
          if (i % 6 === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }
    for (const p of pins) {
      vec.copy(p.pos).project(camera);
      p.button.style.left = (vec.x + 1) * 50 + "%";
      p.button.style.top = (1 - vec.y) * 50 + "%";
    }
  }
  function resize() {
    w = host.clientWidth;
    h = host.clientHeight;
    if (!w || !h) return;
    const d = Math.min(devicePixelRatio || 1, 2);
    if (renderer) {
      renderer.setPixelRatio(d);
      renderer.setSize(w, h, false);
    } else {
      canvas.width = w * d;
      canvas.height = h * d;
      ctx?.setTransform(d, 0, 0, d, 0, 0);
    }
    draw();
  }
  new ResizeObserver(resize).observe(host);
  resize();
  rotate.hidden = false;
  rotate.onclick = () => {
    angle += 0.38;
    draw();
  };
  let drag = null;
  host.onpointerdown = (e) => {
    drag = { id: e.pointerId, x: e.clientX, angle };
    host.setPointerCapture(e.pointerId);
  };
  host.onpointermove = (e) => {
    if (drag?.id === e.pointerId) {
      angle = drag.angle - (e.clientX - drag.x) * 0.008;
      draw();
    }
  };
  host.onlostpointercapture = () => {
    drag = null;
  };
  document.getElementById("map-caption").textContent =
    "3D-карта · потяните для поворота";
}
