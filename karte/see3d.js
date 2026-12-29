// 3D-Karte des Dümmers mit Wassertiefen zum gewählten Wasserstand (Three.js, Dateien in karte/daten).
// Gelände in daten/terrain.q.bin (int16, Schritt meta.zscale). Vermessenes Wasser steht als z = -(0,5 + Tiefe bei meta.level),
// unvermessenes als genau -1. Die Tiefe zum gewählten Stand rechnet der Shader, deshalb folgt die Karte dem Regler sofort.
import * as THREE from './three.module.js';
import { OrbitControls } from './OrbitControls.js';
import { initGestures } from './gesten.js';

// Wassertiefe in m -> Farbe
// Stufenloser Verlauf; zwischen 0,7 und 1,3 m (der größte Teil des Sees) alle 10 cm ein deutlich anderer Ton
const DEPTH = [[0, '#f4f8dc'], [0.5, '#d2eeb9'], [0.7, '#a2dfba'], [0.8, '#6fcdc0'], [0.9, '#48b6c8'], [1, '#359bc6'], [1.1, '#2c7fb9'],
  [1.2, '#2a62a8'], [1.3, '#2b4894'], [1.5, '#29307a'], [2, '#1e1f5a'], [3.5, '#0e0f33']];
const DRY = '#d9c99a', FLAT = '#e8883a', LAKE = '#5f9fc7';
const LAND = [[0, '#c5d29a'], [10, '#b1c183'], [50, '#a2a877'], [150, '#8f8a68']];
const FOREST = ['#7f9b55', '#4a7a3f', '#2f5a37'];
const SHORE = new THREE.Color('#cbbf8a');               // Schilf- und Sandsaum am Ufer
// Straßen und Bahn (OpenStreetMap), Breiten bewusst übertrieben, damit sie in der Übersicht sichtbar sind
const ROADS = [[13, '#f6efdc'], [9, '#f1e9d4'], [6, '#ebe3cf'], [3.5, '#cdb98f'], [4.5, '#58565a']];  // Haupt, Land, Ort, Feldweg, Bahn
const RIVER = '#2f6fb0';
const CLOSED = '#6f8f4a', BUOY = '#f57c00';          // Schutzgebiet (Tönung), Regattatonnen
const comma = (x, d = 2) => x.toFixed(d).replace('.', ',');
const rnd = (i) => { const s = Math.sin(i * 12.9898) * 43758.5453; return s - Math.floor(s); };

function ramp(out, stops, v) {
  if (v <= stops[0][0]) return out.set(stops[0][1]);
  for (let i = 1; i < stops.length; i++) {
    const [b, cb] = stops[i], [a, ca] = stops[i - 1];
    if (v <= b) return out.set(ca).lerp(new THREE.Color(cb), (v - a) / (b - a));
  }
  return out.set(stops.at(-1)[1]);
}

// Farbverlauf als Shader-Ausdruck; THREE.Color rechnet die Farben in den linearen Farbraum um
const glsl = (hex) => { const c = new THREE.Color(hex); return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`; };
const depthRamp = () => DEPTH.slice(1).reduce((out, [b, hex], i) => {
  const a = DEPTH[i][0];
  return `mix(${out}, ${glsl(hex)}, clamp((d - ${a.toFixed(2)}) / ${(b - a).toFixed(2)}, 0.0, 1.0))`;
}, glsl(DEPTH[0][1]));

export async function initSee3d({ box, info, base = 'karte/daten/' }) {
  const get = async (file) => {
    const r = await fetch(base + file, { cache: 'no-cache' });
    if (!r.ok) throw new Error(`${file}: ${r.status}`);
    return r;
  };
  const meta = await (await get('meta.json')).json();
  const [zq, cq, shade, buildings, revier, sperr] = await Promise.all([
    get('terrain.q.bin').then((r) => r.arrayBuffer()).then((b) => new Int16Array(b)),
    get('canopy.q.bin').then((r) => r.arrayBuffer()).then((b) => new Uint8Array(b)),
    get('shade.bin').then((r) => r.arrayBuffer()).then((b) => new Uint8Array(b)),
    get('buildings.json').then((r) => r.json()),
    // Tonnenkreis und Schutzgebiet; fehlen die Dateien, bleibt die Karte ohne sie nutzbar
    get('revier.json').then((r) => r.json()).catch(() => null),
    get('sperr.bin').then((r) => r.arrayBuffer()).then((b) => new Uint8Array(b)).catch(() => null),
  ]);
  const z = Float32Array.from(zq, (v) => v * meta.zscale), canopy = Float32Array.from(cq, (v) => v * meta.cscale);
  const { width: W, height: H, res, depthOffset: OFF } = meta;
  const sizeX = (W - 1) * res, sizeY = (H - 1) * res;
  const measured = (h) => h < 0 && Math.abs(h + 1) > 0.004;

  let dirty = true;
  const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.domElement.style.cssText = 'display:block;width:100%;height:100%';
  box.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#cddfee');
  const camera = new THREE.PerspectiveCamera(40, 1, 5, 100000);
  camera.up.set(0, 0, 1);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.zoomToCursor = true;
  controls.minDistance = 80;
  controls.maxDistance = 40000;
  // links bzw. ein Finger verschiebt; Mausrad gedrückt, rechts oder Umschalt+links dreht und kippt; zwei Finger: gesten.js
  controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.ROTATE, RIGHT: THREE.MOUSE.ROTATE };
  controls.touches = { ONE: THREE.TOUCH.PAN, TWO: null };
  controls.screenSpacePanning = false;
  initGestures({ dom: renderer.domElement, camera, controls });
  renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
  scene.add(new THREE.HemisphereLight('#f4f8ff', '#6b6455', 1.05));
  const sun = new THREE.DirectionalLight('#fff4e2', 2.5);
  sun.position.set(-1, 1, 0.75);
  scene.add(sun);
  const world = new THREE.Group();
  world.scale.z = 1;                                     // echte Höhen, keine Überhöhung
  scene.add(world);

  // ---- Gelände
  const geo = new THREE.PlaneGeometry(sizeX, sizeY, W - 1, H - 1), pos = geo.attributes.position;
  const colors = new Float32Array(W * H * 3), color = new THREE.Color(), forest = new THREE.Color();
  for (let i = 0; i < W * H; i++) {
    const h = z[i], veg = canopy[i];
    pos.setZ(i, h < 0 ? h : h + veg);
    if (h < 0) color.set(LAKE);
    else {
      ramp(color, LAND, h);
      if (veg > 1.5) {
        const f = Math.min(1, (veg - 1.5) / 18) * 2;
        if (f < 1) forest.set(FOREST[0]).lerp(new THREE.Color(FOREST[1]), f); else forest.set(FOREST[1]).lerp(new THREE.Color(FOREST[2]), f - 1);
        color.lerp(forest.multiplyScalar(0.88 + 0.24 * rnd(i)), 0.92);
      }
      else if (h < 0.7) color.lerp(SHORE, 0.65 * (1 - h / 0.7));
      color.multiplyScalar(shade[i] / 255);
    }
    color.toArray(colors, i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('elev', new THREE.BufferAttribute(z, 1));
  geo.setAttribute('closed', new THREE.BufferAttribute(Float32Array.from({ length: W * H }, (_, i) => (sperr ? sperr[i] : 0)), 1));
  geo.computeVertexNormals();

  const uniforms = { uDepthOff: { value: OFF }, uFlat: { value: 0.8 } };
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = 'attribute float elev; attribute float closed; varying float vElev; varying float vClosed; varying vec2 vXY;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vElev = elev; vClosed = closed; vXY = position.xy;');
    shader.fragmentShader = 'uniform float uDepthOff; uniform float uFlat; varying float vElev; varying float vClosed; varying vec2 vXY;\n' +
      shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        if (vElev < -0.5 && abs(vElev + 1.0) > 0.004) {
          float d = -(vElev + uDepthOff);                                  // Tiefe beim gewählten Wasserstand
          diffuseColor.rgb = ${depthRamp()};
          if (d <= 0.0) diffuseColor.rgb = ${glsl(DRY)};
          else if (d < uFlat && fract((vXY.x + vXY.y) / 60.0) < 0.45) diffuseColor.rgb = ${glsl(FLAT)};
          float f = d / 0.25;                                              // Tiefenlinien alle 25 cm
          float line = 1.0 - smoothstep(0.0, 1.2, abs(fract(f - 0.5) - 0.5) / max(fwidth(f), 1e-5));
          line *= step(1e-4, fwidth(f));                                 // ebene Fläche genau auf einem Linienwert: nicht ganz einfärben
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.01, 0.04, 0.10), line * 0.5);
        }
        if (vClosed > 0.5) diffuseColor.rgb = mix(diffuseColor.rgb, ${glsl(CLOSED)}, 0.8);`);
  };
  const terrain = new THREE.Mesh(geo, material);
  world.add(terrain);

  // ---- Bäume: kleine Kegel auf den bewachsenen Zellen
  const spots = [];
  const stride = Math.max(1, Math.round(34 / res));
  for (let r = 0; r < H; r += stride) {
    for (let c = 0; c < W; c += stride) {
      const i = r * W + c;
      if (canopy[i] > 3 && z[i] >= 0) spots.push(i);
    }
  }
  const cone = new THREE.ConeGeometry(1, 1, 6);
  cone.rotateX(Math.PI / 2);
  cone.translate(0, 0, 0.5);
  const trees = new THREE.InstancedMesh(cone, new THREE.MeshLambertMaterial({ flatShading: true }), Math.max(1, spots.length));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), scale = new THREE.Vector3(), at = new THREE.Vector3();
  spots.forEach((i, n) => {
    const veg = canopy[i], k = rnd(i * 7.3), height = Math.min(20, 4 + veg * 0.45), width = Math.max(4, height * (0.4 + 0.2 * k));
    const x = (i % W - (W - 1) / 2) * res + (rnd(i * 3.1) - 0.5) * stride * res;
    const y = ((H - 1) / 2 - Math.floor(i / W)) * res + (rnd(i * 5.7) - 0.5) * stride * res;
    at.set(x, y, z[i] + veg - height * 0.55);
    trees.setMatrixAt(n, m.compose(at, q, scale.set(width, width, height)));
    trees.setColorAt(n, color.set(k < 0.35 ? '#2d5233' : k < 0.75 ? '#3f6e3b' : '#5c8346').multiplyScalar(0.85 + 0.3 * rnd(n)));
  });
  trees.count = spots.length;
  world.add(trees);

  // ---- Gebäude als Prismen
  const verts = [], vcols = [];
  const ROOF = ['#a8503c', '#8e4a3b', '#6f6c6e', '#7d6c60', '#b36a4a', '#5f5a5c'].map((c) => new THREE.Color(c));
  const WALL = ['#ece6dc', '#e3dccf', '#f0ebe3'].map((c) => new THREE.Color(c));
  buildings.forEach(({ p, base: ground, h }, n) => {
    const ring = p.map(([x, y]) => new THREE.Vector2(x, y));
    if (THREE.ShapeUtils.isClockWise(ring)) ring.reverse();
    const top = ground + h, roof = ROOF[Math.floor(rnd(n + 1) * ROOF.length)], wall = WALL[Math.floor(rnd(n * 2.3 + 2) * WALL.length)];
    for (const face of THREE.ShapeUtils.triangulateShape(ring, [])) {
      for (const k of face) { verts.push(ring[k].x, ring[k].y, top); vcols.push(roof.r, roof.g, roof.b); }
    }
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      verts.push(a.x, a.y, ground, b.x, b.y, ground, b.x, b.y, top, a.x, a.y, ground, b.x, b.y, top, a.x, a.y, top);
      for (let k = 0; k < 6; k++) vcols.push(wall.r, wall.g, wall.b);
    });
  });
  const bGeo = new THREE.BufferGeometry();
  bGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  bGeo.setAttribute('color', new THREE.Float32BufferAttribute(vcols, 3));
  bGeo.computeVertexNormals();
  world.add(new THREE.Mesh(bGeo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: true })));

  // ---- Straßen, Bahn und Flüsse: flache Bänder knapp über dem Gelände (Daten aus der Revieranalyse)
  const ribbon = (lines, half, hex, lift, order) => {
    const posi = [], index = [], limX = sizeX / 2, limY = sizeY / 2;
    for (const line of lines) {
      let prev = false;
      line.forEach(([x, y, h], i) => {
        if (Math.abs(x) >= limX || Math.abs(y) >= limY) { prev = false; return; }
        const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
        for (const side of [-1, 1]) posi.push(x + nx * side * half, y + ny * side * half, Math.max(0, h) + lift);
        if (prev) { const n = posi.length / 3; index.push(n - 4, n - 3, n - 2, n - 3, n - 1, n - 2); }
        prev = true;
      });
    }
    if (!posi.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(posi, 3));
    g.setIndex(index);
    world.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({
      color: hex, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -order, polygonOffsetUnits: -order,
    })));
  };
  // fehlen die Dateien, bleibt die Karte ohne Linien nutzbar
  const optional = (file) => get(file).then((r) => r.json()).catch(() => []);
  optional('rivers.json').then((rivers) => { ribbon(rivers.map((r) => r.p), 11, RIVER, 0.8, 4); dirty = true; });
  optional('roads.json').then((roads) => {
    ROADS.forEach(([half, hex], kind) => ribbon(roads.filter((r) => r.k === kind).map((r) => r.p), half, hex, 0.6, 3 + (4 - kind) * 0.2));
    dirty = true;
  });

  // ---- Regattatonnen und weiße Bojen am Schutzgebiet
  const buoys = [];
  if (revier) {
    const white = new THREE.InstancedMesh(new THREE.SphereGeometry(11, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffffff' }),
      revier.linien.reduce((n, l) => n + l.length, 0));
    const spot = new THREE.Matrix4();
    revier.linien.flat().forEach(([x, y], i) => white.setMatrixAt(i, spot.makeTranslation(x, y, 6)));
    scene.add(white);
    // Tonne wie auf dem Wasser: orange Kugel, kurzer Stab, weißes Fähnchen mit der Nummer. Maße in Kugelradien.
    const ball = new THREE.SphereGeometry(1, 24, 18, 0, 2 * Math.PI, 0, 0.74 * Math.PI);   // unten abgeschnitten: liegt im Wasser
    ball.rotateX(Math.PI / 2);
    ball.translate(0, 0, 0.68);
    const orange = new THREE.MeshLambertMaterial({ color: BUOY, emissive: BUOY, emissiveIntensity: 0.55 });
    const water = new THREE.RingGeometry(0.72, 1.15, 32);
    const foam = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.6, side: THREE.DoubleSide });
    const from = new THREE.Vector3(0, 0, 1.6), to = new THREE.Vector3(0.5, 1.5, 2.4);
    const staff = new THREE.CylinderGeometry(0.09, 0.09, from.distanceTo(to), 8);
    staff.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize()));
    staff.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
    const metal = new THREE.MeshLambertMaterial({ color: '#8d9297' });
    for (const [nr, [x, y]] of Object.entries(revier.tonnen)) {
      const pic = document.createElement('canvas');
      pic.width = pic.height = 128;
      const c = pic.getContext('2d');
      c.fillStyle = '#fbf8ec'; c.strokeStyle = '#444'; c.lineWidth = 6;
      c.fillRect(8, 8, 112, 112); c.strokeRect(8, 8, 112, 112);
      c.fillStyle = '#111'; c.font = 'bold 92px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(nr, 64, 70);
      const map = new THREE.CanvasTexture(pic);
      map.colorSpace = THREE.SRGBColorSpace;
      const flag = new THREE.Sprite(new THREE.SpriteMaterial({ map }));   // dreht sich immer zum Betrachter
      flag.position.set(to.x, to.y, to.z + 0.8);
      flag.scale.set(2.2, 2.2, 1);
      const buoy = new THREE.Group();
      buoy.add(new THREE.Mesh(ball, orange), new THREE.Mesh(water, foam), new THREE.Mesh(staff, metal), flag);
      buoy.position.set(x, y, 4);
      scene.add(buoy);
      buoys.push(buoy);
    }
  }
  // Größe vor jedem Zeichnen: in der Übersicht klein, aber erkennbar; beim Heranzoomen wachsend bis zu einer Obergrenze
  const sizeBuoys = () => {
    const h = box.clientHeight || 1, perPixel = 2 * Math.tan(camera.fov * Math.PI / 360) / h;
    for (const b of buoys) {
      const d = camera.position.distanceTo(b.position);
      const pixels = Math.min(34, Math.max(9, 10 * Math.sqrt(9000 / d)));   // Durchmesser der Kugel auf dem Bildschirm
      b.scale.setScalar(pixels / 2 * perPixel * d);
    }
  };

  // ---- Ansicht, Antippen, Zeichnen nur bei Änderungen
  const redraw = () => { dirty = true; };
  controls.addEventListener('change', redraw);
  // Ausdehnung des Sees (vermessene Zellen): in 2D füllt er das Fenster
  let c0 = W, c1 = 0, r0 = H, r1 = 0;
  for (let i = 0; i < z.length; i++) if (measured(z[i])) {
    const c = i % W, r = Math.floor(i / W);
    c0 = Math.min(c0, c); c1 = Math.max(c1, c); r0 = Math.min(r0, r); r1 = Math.max(r1, r);
  }
  const lake = { x: ((c0 + c1) / 2 - (W - 1) / 2) * res, y: ((H - 1) / 2 - (r0 + r1) / 2) * res, w: (c1 - c0) * res, h: (r1 - r0) * res };
  // flat: 2D wie eine normale Karte (senkrecht von oben, Norden oben, nur verschieben und zoomen), sonst 3D schräg
  function view(flat) {
    const half = 2 * Math.tan(camera.fov * Math.PI / 360);
    controls.enableRotate = !flat;                        // gilt auch für die Zwei-Finger-Gesten
    if (flat) {
      const d = Math.max(lake.h, lake.w / camera.aspect) / half * 1.08;
      controls.target.set(lake.x, lake.y, 0);
      camera.position.set(lake.x, lake.y - d * 0.0001, d);
    } else {
      const fit = Math.max(sizeY, sizeX / camera.aspect) / half;
      controls.target.set(0, 0, 0);
      camera.position.set(0, -fit * 0.6, fit * 0.55);
    }
    controls.update();
    for (const [button, on] of [[flatButton, flat], [deepButton, !flat]]) {
      button.setAttribute('aria-pressed', String(on));
      button.style.background = on ? '#1f6fa8' : '#fff';
      button.style.color = on ? '#fff' : '#1b2733';
    }
    redraw();
  }
  // Umschalter oben rechts auf der Karte; die gewählte Ansicht nochmals antippen stellt sie wieder her
  const toggle = document.createElement('div');
  toggle.setAttribute('role', 'group');
  toggle.setAttribute('aria-label', 'Ansicht');
  toggle.style.cssText = 'position:absolute;top:10px;right:10px;z-index:4;display:flex;border-radius:9px;overflow:hidden;'
    + 'box-shadow:0 2px 8px rgba(0,0,0,.3)';
  const [flatButton, deepButton] = ['2D', '3D'].map((label) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.style.cssText = 'border:0;margin:0;padding:8px 14px;font:600 15px system-ui,sans-serif;cursor:pointer';
    button.addEventListener('click', () => view(label === '2D'));
    toggle.appendChild(button);
    return button;
  });
  box.appendChild(toggle);
  function resize() {
    const w = box.clientWidth, h = box.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    redraw();
  }
  new ResizeObserver(resize).observe(box);
  resize();
  view(true);                                           // beim Öffnen immer 2D

  const marker = new THREE.Mesh(new THREE.SphereGeometry(30), new THREE.MeshBasicMaterial({ color: '#c0392b' }));
  marker.visible = false;
  scene.add(marker);
  let point = null;                                      // angetippte Zelle
  // Sprechblase direkt an der angetippten Stelle, damit man zum Ablesen nicht scrollen muss; Antippen schließt sie
  if (getComputedStyle(box).position === 'static') box.style.position = 'relative';
  const tip = document.createElement('button');
  tip.type = 'button';
  tip.title = 'Schließen';
  tip.style.cssText = 'position:absolute;z-index:5;display:none;margin:0;padding:6px 10px;border:0;border-radius:10px;'
    + 'background:#fff;color:#1b2733;box-shadow:0 2px 10px rgba(0,0,0,.35);font:600 15px/1.3 system-ui,sans-serif;'
    + 'white-space:nowrap;text-align:center;cursor:pointer';
  box.appendChild(tip);
  tip.addEventListener('click', () => { point = null; marker.visible = false; tip.style.display = 'none'; redraw(); });
  const placeTip = () => {
    if (point === null) return;
    const p = marker.position.clone().project(camera), w = box.clientWidth, h = box.clientHeight;
    const x = (p.x + 1) / 2 * w, y = (1 - p.y) / 2 * h;
    tip.style.display = p.z < 1 && x >= 0 && x <= w && y >= 0 && y <= h ? 'block' : 'none';   // Stelle aus dem Bild geschoben
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    tip.style.left = `${Math.min(w - tw - 6, Math.max(6, x - tw / 2))}px`;
    tip.style.top = `${y - th - 14 >= 6 ? y - th - 14 : y + 14}px`;       // über dem Punkt, am oberen Rand darunter
  };
  const describe = () => {
    if (point === null) return;
    const h = z[point], d = -(h + uniforms.uDepthOff.value);
    info.innerHTML = sperr && sperr[point] ? 'Naturschutzgebiet: <b>Befahren verboten</b>.'
      : h >= 0 ? 'Dort ist Land.' : !measured(h) ? 'Dort ist die Tiefe nicht vermessen.'
      : d <= 0 ? 'Dort läge der Grund <b>trocken</b>.' : `Wassertiefe an der Stelle: <b>${comma(d)} m</b>`;
    tip.textContent = sperr && sperr[point] ? 'Schutzgebiet: gesperrt'
      : h >= 0 ? 'Land' : !measured(h) ? 'Nicht vermessen' : d <= 0 ? 'Trocken' : `Tiefe ${comma(d)} m`;
  };
  const ray = new THREE.Raycaster();
  let down = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = e.isPrimary ? [e.clientX, e.clientY] : null; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    const slop = e.pointerType === 'touch' ? 14 : 4;              // ein Finger verrutscht beim Tippen leicht
    if (!down || e.button !== 0 || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > slop) return;
    const r = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), camera);
    scene.updateMatrixWorld();
    const hit = ray.intersectObject(terrain)[0];
    if (!hit) return;
    const col = Math.round((hit.point.x + sizeX / 2) / res), row = Math.round((sizeY / 2 - hit.point.y) / res);
    point = Math.min(H - 1, Math.max(0, row)) * W + Math.min(W - 1, Math.max(0, col));
    marker.position.copy(hit.point);
    marker.visible = true;
    describe();
    placeTip();
    redraw();
  });

  renderer.setAnimationLoop(() => {
    controls.update();
    if (!dirty) return;
    dirty = false;
    sizeBuoys();
    renderer.render(scene, camera);
    placeTip();
  });

  return {
    bands: DEPTH, dryColor: DRY, flatColor: FLAT,
    // level: Wasserstand in m ü. NN; flat: bis zu dieser Tiefe wird schraffiert (0 = nichts)
    setLevel(level, flat) {
      uniforms.uDepthOff.value = OFF - (level - meta.level);
      uniforms.uFlat.value = flat;
      describe();
      redraw();
    },
    // Anteil der vermessenen Seefläche außerhalb des Schutzgebiets, der beim Wasserstand level mindestens depth Meter tief ist
    share(level, depth) {
      const off = OFF - (level - meta.level);
      let all = 0, ok = 0;
      for (let i = 0; i < z.length; i++) if (measured(z[i]) && !(sperr && sperr[i])) { all++; if (-(z[i] + off) >= depth) ok++; }
      return all ? ok / all : 0;
    },
  };
}
