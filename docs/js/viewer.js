// The 3D view of the playground: draws the parts that webapi.geometry gives (see geometry.py) with three.js.
//   const viewer = createViewer(host);      throws if the browser gives no WebGL
//   viewer.setScene(result, {reset})        result of webapi.geometry. The scene shown before stays until this call.
//                                           reset: frame the habitat from the standard direction. Otherwise the camera
//                                           keeps its place relative to the size of the habitat.
//                                           Without a result, the scene stays and only the camera is reset.
//   viewer.setVisible(group, on)            shows or hides the parts of a group: mirror, pv, radiator, helper
//   viewer.frame()                          moves the camera so that everything visible fits, keeping its direction
//   viewer.corotating                       the THREE.Group of all parts that rotate with the habitat
//   viewer.snapshot()                       the current picture as a PNG data URL
//   viewer.stats                            {parts, triangles, key, radius} of the scene shown
//   viewer.flight                           the view from a ship, for the flight overlay (flight.js):
//     enter(host, {rotationalRadius, solarDistance})   the canvas moves into host, the orbit camera is kept aside,
//                                           stars, Sun and the panel lines of hull and mirrors appear
//     draw({r, q, hullAngle, near, far, cable})   the picture from the point r [m] with the orientation q [x, y, z, w],
//                                           the co-rotating parts turned by hullAngle [rad]. cable: {taut} draws a
//                                           cable from the ship to the axis, at right angles to it.
//     nearest(r, hullAngle)                 the nearest surface to the point r: {distance, point, corotating, group},
//                                           or null while the search trees are not ready. Hidden parts do not count.
//     hit(from, to, angleFrom, angleTo, groups)   the first surface on the straight way between two points, with
//                                           the hull angles at its start and end: {fraction, point, corotating, group}
//                                           or null. groups: only parts of these groups count, else all visible ones.
//     leave()                               everything as it was before enter
//     active, fieldOfView                   whether a flight is shown, and its vertical field of view in degrees
//                                           (it can be set; the next draw uses it)
//   Distances and hits use three-mesh-bvh, which is loaded when the first flight starts. All points are in metres
//   in the frame that does not rotate.
// Units are metres, the z axis points to the Sun and is up on screen. The picture is drawn only when something
// changed, not in a loop. In flight the caller draws every picture.
//
// Floating origin: every material subtracts the place of the eye from the vertices before the camera matrix is
// applied, in two steps (the eye rounded to single precision, then the rest). The camera of a flight stays at the
// origin, so the graphics card never adds large numbers of opposite sign, and a hull seen from one metre does
// not jitter even when it is thousands of kilometres from the centre. In the orbit view the eye is zero.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const FIELD_OF_VIEW = 35;   // vertical, in degrees
const BACKGROUND = 0x0b0f17;
// the direction from which the matplotlib sketches look: azimuth -60 degrees, elevation 30 degrees
const STANDARD_DIRECTION = new THREE.Vector3(Math.cos(Math.PI / 6) * Math.cos(-Math.PI / 3), Math.cos(Math.PI / 6) * Math.sin(-Math.PI / 3), Math.sin(Math.PI / 6));
const MARGIN = 1.08;        // the habitat fills the view up to this factor
const SCALE_BAR_PX = 130;   // the longest scale bar
const DASHES = 90;          // dashes of a dashed circle
const CABLE_COLOR = [0.78, 0.81, 0.85];   // the sketch draws the cable of a dumbbell in black, which the dark background hides
const FLIGHT_FIELD_OF_VIEW = 60;  // vertical, in degrees
const HULL_PANELS = 24;     // panel lines around the hull, which make its rotation visible
const MIRROR_SEAMS = 12;    // radial seams of the mirrors and of the photovoltaics
const FLOOR_GRID = 10;      // metres: about the mesh of the lines on the floors, which show the motion of a ship inside
const STARS = 2600;
const STAR_SEED = 20261115;
const SUN_RADIUS = 6.957e8, ASTRONOMICAL_UNIT = 1.495978707e11;   // m

// Panel lines, drawn in the fragment shader from the place on the part: lines of equal angle about the rotation
// axis, and for the hull also rings of equal height. uSeams: lines around, spacing of the rings in metres (0: none),
// strength (0: off), how much a line adds to the opacity.
const SEAM_SHADER = `
  if (uSeams.z > 0.0) {
    float around = uSeams.x / 6.283185307;
    float a = atan(vLocal.y, vLocal.x) * around;
    float r2 = max(dot(vLocal.xy, vLocal.xy), 1e-20);
    // the change of the angle from pixel to pixel, without the jump of atan at 180 degrees
    float wa = (abs(vLocal.x * dFdx(vLocal.y) - vLocal.y * dFdx(vLocal.x)) + abs(vLocal.x * dFdy(vLocal.y) - vLocal.y * dFdy(vLocal.x))) / r2 * around;
    float seam = (1.0 - smoothstep(0.6 * wa, 1.6 * wa, abs(fract(a + 0.5) - 0.5))) * clamp(1.0 - 4.0 * wa, 0.0, 1.0);
    if (uSeams.y > 0.0) {
      float b = vLocal.z / uSeams.y;
      float wb = fwidth(b);
      if (wb > 1e-7) seam = max(seam, (1.0 - smoothstep(0.6 * wb, 1.6 * wb, abs(fract(b + 0.5) - 0.5))) * clamp(1.0 - 4.0 * wb, 0.0, 1.0));
    }
    seam *= uSeams.z;
    diffuseColor.rgb *= 1.0 - 0.5 * seam;
    diffuseColor.a = min(1.0, diffuseColor.a + uSeams.w * seam);
  }
`;

// small random numbers that are the same on every visit
function randomNumbers(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 1, 2 or 5 times a power of ten, at most max
function niceLength(max) {
  const power = Math.pow(10, Math.floor(Math.log10(max)));
  const f = max / power;
  return (f >= 5 ? 5 : f >= 2 ? 2 : 1) * power;
}
function lengthText(metres) {
  if (metres >= 1000) return (metres / 1000).toLocaleString('en-US') + ' km';
  return Number(metres.toPrecision(1)).toLocaleString('en-US', { maximumFractionDigits: 6 }) + ' m';
}

export function createViewer(home) {
  let host = home;   // where the canvas is: the view of the workbench, or the flight overlay
  const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
  renderer.setClearColor(BACKGROUND);
  const canvas = renderer.domElement;
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', '3D view of the habitat. Drag to turn it, use the wheel to zoom, drag with the right button or the arrow keys to move it.');
  const scaleBar = document.createElement('div');
  scaleBar.className = 'scale-bar';
  scaleBar.title = 'Scale at the centre of the view';
  const scaleLine = scaleBar.appendChild(document.createElement('span'));
  const scaleText = scaleBar.appendChild(document.createElement('b'));
  host.append(canvas, scaleBar);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, 0.1, 1e6);
  camera.up.set(0, 0, 1);
  camera.position.copy(STANDARD_DIRECTION);
  scene.add(camera);

  // the Sun shines from +z. A weak light from the camera keeps the night side from being black.
  const sun = new THREE.DirectionalLight(0xffffff, 2.4);
  sun.position.set(0, 0, 1);
  const headlight = new THREE.DirectionalLight(0xffffff, 1.3);
  headlight.position.set(0, 0, 1);
  camera.add(headlight, headlight.target);
  scene.add(sun, new THREE.AmbientLight(0xffffff, 0.8));

  const controls = new OrbitControls(camera, canvas);
  controls.listenToKeyEvents(canvas);
  controls.addEventListener('change', requestRender);

  let root = null;                                  // the scene shown: a group holding `corotating` and the rest
  let corotating = new THREE.Group();
  let fixed = new THREE.Group();                    // the parts that do not turn with the habitat
  let stats = { parts: 0, triangles: 0, key: null, radius: 0 };
  let size = null;                                  // {centre, radius} of all parts except helper lines
  const visible = { mirror: true, pv: true, radiator: true, helper: true };

  // the place of the eye in the frame of the co-rotating parts and in that of the others, and the panel lines
  const newEye = () => ({ high: { value: new THREE.Vector3() }, low: { value: new THREE.Vector3() } });
  const eyes = { corotating: newEye(), fixed: newEye() };
  const seams = { hull: { value: new THREE.Vector4(HULL_PANELS, 0, 0, 0) }, mirror: { value: new THREE.Vector4(MIRROR_SEAMS, 0, 0, 0.3) } };
  seams.pv = seams.mirror;   // the ring of photovoltaics has the seams of the mirrors
  seams.floors = { value: new THREE.Vector4(HULL_PANELS, 0, 0, 0) };
  let flying = null;                                // during a flight: what leave() has to put back
  function setEye(eye, x, y, z) {
    const hx = Math.fround(x), hy = Math.fround(y), hz = Math.fround(z);
    eye.high.value.set(hx, hy, hz);
    eye.low.value.set(x - hx, y - hy, z - hz);
  }
  function floatingOrigin(material, eye, seam) {
    material.onBeforeCompile = shader => {
      shader.uniforms.uEyeHigh = eye.high;
      shader.uniforms.uEyeLow = eye.low;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uEyeHigh;\nuniform vec3 uEyeLow;' + (seam ? '\nvarying vec3 vLocal;' : ''))
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (seam ? 'vLocal = position;\n' : '') + 'transformed = (transformed - uEyeHigh) - uEyeLow;');
      if (seam) {
        shader.uniforms.uSeams = seam;
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec4 uSeams;\nvarying vec3 vLocal;')
          .replace('#include <color_fragment>', '#include <color_fragment>\n' + SEAM_SHADER);
      }
    };
    material.customProgramCacheKey = () => (seam ? 'sh-seams' : 'sh-eye');
    return material;
  }

  // ---------- drawing ----------
  let queued = false;
  function requestRender() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; render(); });
  }
  // The picture always has the size of the host: every drawing checks it, so a size change that the browser
  // did not report yet (it reports none while the page is in the background) cannot distort the picture.
  let drawnSize = '';
  function fitToHost() {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return false;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const key = w + 'x' + h + '@' + ratio;
    if (key !== drawnSize) {
      drawnSize = key;
      renderer.setPixelRatio(ratio);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    return true;
  }
  function render() {
    if (!fitToHost()) return;
    renderer.render(scene, camera);
    updateScaleBar();
  }
  const resize = render;
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  window.addEventListener('resize', resize);
  canvas.addEventListener('webglcontextlost', event => event.preventDefault());
  canvas.addEventListener('webglcontextrestored', requestRender);

  function updateScaleBar() {
    if (flying) { scaleBar.hidden = true; return; }
    const h = host.clientHeight;
    const distance = camera.position.distanceTo(controls.target);
    if (!h || !root || !(distance > 0)) { scaleBar.hidden = true; return; }
    const metresPerPixel = 2 * distance * Math.tan(THREE.MathUtils.degToRad(FIELD_OF_VIEW) / 2) / h;
    const length = niceLength(SCALE_BAR_PX * metresPerPixel);
    scaleBar.hidden = false;
    scaleLine.style.width = (length / metresPerPixel).toFixed(1) + 'px';
    scaleText.textContent = lengthText(length);
  }

  // ---------- parts ----------
  function build(part) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(part.positions, 3));
    const rgb = part.group === 'cable' ? CABLE_COLOR : part.color;
    const color = new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace);
    let object;
    if (part.kind === 'line') {
      if (part.dashed) {
        geometry.computeBoundingSphere();
        const dash = 2 * Math.PI * geometry.boundingSphere.radius / DASHES;
        object = new THREE.Line(geometry, new THREE.LineDashedMaterial({ color, dashSize: 0.6 * dash, gapSize: 0.4 * dash }));
        object.computeLineDistances();
      } else {
        object = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color }));
      }
    } else {
      geometry.setIndex(new THREE.BufferAttribute(part.indices, 1));
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
      const transparent = part.opacity < 1;
      // see-through parts do not hide what lies behind them, whatever the order in which they are drawn
      object = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({
        color, side: THREE.DoubleSide, transparent, opacity: part.opacity, depthWrite: !transparent }));
    }
    floatingOrigin(object.material, part.corotating ? eyes.corotating : eyes.fixed, part.kind === 'line' ? null : seams[part.group]);
    object.frustumCulled = false;   // the floating origin moves the parts in the shader, where three.js does not see it
    object.name = part.name;
    object.userData = { group: part.group, helper: part.helper };
    object.visible = visible[part.group] !== false;
    return object;
  }

  function dispose(group) {
    group.traverse(object => {
      if (object.geometry) object.geometry.dispose();
      if (object.material) object.material.dispose();
    });
  }

  // centre and radius of a sphere around the parts, without the helper lines: all parts, or only the visible ones
  function extent(onlyVisible) {
    const spheres = [];
    if (root) root.traverse(object => {
      if (!object.isMesh || (onlyVisible && !object.visible)) return;
      spheres.push(object.geometry.boundingSphere);
    });
    if (!spheres.length) return null;
    const box = new THREE.Box3();
    for (const s of spheres) box.expandByPoint(s.center.clone().addScalar(s.radius)).expandByPoint(s.center.clone().addScalar(-s.radius));
    const centre = box.getCenter(new THREE.Vector3());
    let radius = 0;
    for (const s of spheres) radius = Math.max(radius, centre.distanceTo(s.center) + s.radius);
    return radius > 0 ? { centre, radius } : null;
  }

  // the distance from which a sphere of this radius fills the view
  function fitDistance(radius) {
    fitToHost();
    const vertical = THREE.MathUtils.degToRad(FIELD_OF_VIEW) / 2;
    const horizontal = Math.atan(Math.tan(vertical) * camera.aspect);
    return MARGIN * radius / Math.sin(Math.min(vertical, horizontal));
  }

  function setRange(radius) {
    camera.near = radius * 1e-5;
    camera.far = radius * 1e4;
    camera.updateProjectionMatrix();
    controls.minDistance = radius * 2e-3;
    controls.maxDistance = radius * 60;
    controls.keyPanSpeed = 14;
  }

  function lookFrom(direction, e) {
    controls.target.copy(e.centre);
    camera.position.copy(e.centre).addScaledVector(direction, fitDistance(e.radius));
    controls.update();
  }

  function frame() {
    const e = extent(true) || size;
    if (!e) return;
    const direction = camera.position.clone().sub(controls.target).normalize();
    lookFrom(direction.lengthSq() > 0 ? direction : STANDARD_DIRECTION, e);
    render();
  }

  function setScene(result, options) {
    if (!result) {
      if (size && options && options.reset && !flying) { lookFrom(STANDARD_DIRECTION, size); render(); }
      return;
    }
    const next = new THREE.Group(), nextCorotating = new THREE.Group(), nextFixed = new THREE.Group();
    next.add(nextCorotating, nextFixed);
    for (const part of result.parts) (part.corotating ? nextCorotating : nextFixed).add(build(part));
    nextCorotating.rotation.z = corotating.rotation.z;   // during a flight the hull stays where it has turned to
    if (root) { scene.remove(root); dispose(root); }
    root = next;
    corotating = nextCorotating;
    fixed = nextFixed;
    scene.add(root);
    // During a flight the scene changes when the pilot chooses hull or floors. The orbit camera, which is kept
    // aside, is the one to adapt, and the flight draws its next picture itself.
    const inFlight = flying;
    if (inFlight) {
      camera.position.copy(inFlight.position);
      buildTrees();
    }

    const before = size;
    size = extent(false);
    stats = { parts: result.parts.length, triangles: result.triangles, key: result.key, radius: size ? size.radius : 0 };
    if (size) {
      setRange(size.radius);
      if (!before || (options && options.reset)) {
        lookFrom(STANDARD_DIRECTION, size);
      } else {
        // the camera keeps its place relative to the habitat: a habitat twice as large is seen from twice as far
        const scale = size.radius / before.radius;
        const target = controls.target.clone().sub(before.centre).multiplyScalar(scale).add(size.centre);
        camera.position.sub(controls.target).multiplyScalar(scale).add(target);
        controls.target.copy(target);
        controls.update();
      }
    }
    if (inFlight) {
      inFlight.position.copy(camera.position);
      inFlight.quaternion.copy(camera.quaternion);
      inFlight.near = camera.near;
      inFlight.far = camera.far;
      camera.position.set(0, 0, 0);
      return;
    }
    render();
  }

  function setVisible(group, on) {
    visible[group] = !!on;
    if (root) root.traverse(object => { if (object.userData.group === group) object.visible = !!on; });
    requestRender();
  }

  // ---------- flight ----------
  // Stars and Sun sit on a sphere around the eye, which is the origin during a flight. The sphere is scaled to
  // lie behind everything else. The Sun is in the direction of +z, as large as it looks from the habitat.
  const sky = new THREE.Group();
  sky.visible = false;
  {
    const random = randomNumbers(STAR_SEED);
    for (const [share, pixels] of [[0.8, 1.3], [0.2, 2.3]]) {
      const count = Math.round(STARS * share);
      const positions = new Float32Array(3 * count), colors = new Float32Array(3 * count);
      for (let i = 0; i < count; i++) {
        const z = 2 * random() - 1, angle = 2 * Math.PI * random(), rho = Math.sqrt(1 - z * z);
        positions.set([rho * Math.cos(angle), rho * Math.sin(angle), z], 3 * i);
        const brightness = 0.25 + 0.75 * Math.pow(random(), 2.5), warmth = random();
        colors.set([brightness * (0.85 + 0.15 * warmth), brightness * 0.92, brightness * (1 - 0.15 * warmth)], 3 * i);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const stars = new THREE.Points(geometry, new THREE.PointsMaterial({ size: pixels, sizeAttenuation: false, vertexColors: true, depthWrite: false }));
      stars.frustumCulled = false;
      sky.add(stars);
    }
  }
  const sunDisc = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({ color: 0xfff4d6, side: THREE.DoubleSide, depthWrite: false }));
  const sunGlow = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({
    color: 0xfff4d6, side: THREE.DoubleSide, depthWrite: false, transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending }));
  for (const mesh of [sunDisc, sunGlow]) { mesh.position.set(0, 0, 1); mesh.frustumCulled = false; sky.add(mesh); }
  scene.add(sky);
  // the cable of a flight, from the ship to the axis. It is given relative to the eye, which is the origin.
  const cableLine = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3)),
    new THREE.LineBasicMaterial({ color: 0xffb454 }));
  cableLine.frustumCulled = false;
  cableLine.visible = false;
  scene.add(cableLine);

  // Search trees over the triangles of every surface, for distances and hits. The library comes from the CDN when
  // the first flight starts. Without it there are no distances and no contact, and the flight goes on.
  let MeshBVH = null, treesAsked = null;
  function buildTrees() {
    if (!MeshBVH || !root) return;
    root.traverse(object => {
      // indirect: the order of the triangles in the mesh stays as it is
      if (object.isMesh && !object.userData.tree) object.userData.tree = new MeshBVH(object.geometry, { indirect: true });
    });
  }
  function prepareSurfaces() {
    if (!treesAsked) treesAsked = import('three-mesh-bvh').then(module => { MeshBVH = module.MeshBVH; });
    treesAsked.then(buildTrees).catch(() => { treesAsked = null; });
  }
  const turnZ = (p, angle) => {
    const c = Math.cos(angle), s = Math.sin(angle);
    return [c * p[0] - s * p[1], s * p[0] + c * p[1], p[2]];
  };
  const probe = new THREE.Vector3(), found = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 }, ray = new THREE.Ray();
  function nearest(r, hullAngle) {
    if (!MeshBVH || !root) return null;
    let best = null;
    for (const [group, turns] of [[corotating, true], [fixed, false]]) {
      const local = turns ? turnZ(r, -hullAngle) : r;   // the point in the frame of these parts
      probe.set(local[0], local[1], local[2]);
      for (const object of group.children) {
        const tree = object.userData.tree;
        if (!tree || !object.visible) continue;
        const hit = tree.closestPointToPoint(probe, found, 0, best ? best.distance : Infinity);
        if (hit && (!best || hit.distance < best.distance)) {
          const p = [hit.point.x, hit.point.y, hit.point.z];
          best = { distance: hit.distance, point: turns ? turnZ(p, hullAngle) : p, corotating: turns, group: object.userData.group };
        }
      }
    }
    return best;
  }
  function hit(from, to, angleFrom, angleTo, groups) {
    if (!MeshBVH || !root) return null;
    let best = null;
    for (const [group, turns] of [[corotating, true], [fixed, false]]) {
      // seen from a part that turns, the way starts and ends at other angles. It is taken as straight in between.
      const a = turns ? turnZ(from, -angleFrom) : from, b = turns ? turnZ(to, -angleTo) : to;
      const way = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      if (!(way > 0)) continue;
      ray.origin.set(a[0], a[1], a[2]);
      ray.direction.set((b[0] - a[0]) / way, (b[1] - a[1]) / way, (b[2] - a[2]) / way);
      for (const object of group.children) {
        const tree = object.userData.tree;
        if (!tree || !object.visible || (groups && !groups.includes(object.userData.group))) continue;
        const first = tree.raycastFirst(ray, THREE.DoubleSide, 0, way);
        if (first && first.distance <= way && (!best || first.distance / way < best.fraction)) {
          const p = [first.point.x, first.point.y, first.point.z];
          best = { fraction: first.distance / way, point: turns ? turnZ(p, angleTo) : p, corotating: turns, group: object.userData.group };
        }
      }
    }
    return best;
  }

  function moveCanvas(to) {
    observer.unobserve(host);
    host = to;
    host.prepend(canvas);
    observer.observe(host);
    drawnSize = '';
  }

  let flightFieldOfView = FLIGHT_FIELD_OF_VIEW;
  const flight = {
    get active() { return !!flying; },
    get fieldOfView() { return flightFieldOfView; },
    set fieldOfView(degrees) { if (degrees > 0 && degrees < 180) flightFieldOfView = degrees; },
    enter(flightHost, info) {
      if (flying) return;
      flying = { position: camera.position.clone(), quaternion: camera.quaternion.clone(), near: camera.near, far: camera.far, fov: camera.fov };
      controls.enabled = false;
      moveCanvas(flightHost);
      camera.fov = flightFieldOfView;
      camera.position.set(0, 0, 0);
      // the angle under which the radius of the Sun is seen. Its glow is five times as wide.
      const sunAngle = Math.asin(Math.min(1, SUN_RADIUS / ((info.solarDistance > 0 ? info.solarDistance : 1) * ASTRONOMICAL_UNIT)));
      sunDisc.scale.setScalar(Math.tan(Math.min(sunAngle, 1.2)));
      sunGlow.scale.setScalar(Math.tan(Math.min(5 * sunAngle, 1.3)));
      sky.visible = true;
      // panels about as high as they are wide at the rim
      seams.hull.value.y = 2 * Math.PI * info.rotationalRadius / HULL_PANELS;
      // the floors get a finer grid, which fades with distance where its lines would run together
      const floorLines = Math.max(HULL_PANELS, Math.round(2 * Math.PI * info.rotationalRadius / FLOOR_GRID));
      seams.floors.value.x = floorLines;
      seams.floors.value.y = 2 * Math.PI * info.rotationalRadius / floorLines;
      seams.hull.value.z = seams.mirror.value.z = seams.floors.value.z = 1;
      prepareSurfaces();
    },
    nearest,
    hit,
    get surfacesReady() { return !!MeshBVH; },
    draw(view) {
      if (!flying || !fitToHost()) return;
      const [x, y, z] = view.r;
      const c = Math.cos(view.hullAngle), s = Math.sin(view.hullAngle);
      setEye(eyes.fixed, x, y, z);
      setEye(eyes.corotating, c * x + s * y, c * y - s * x, z);   // the eye in the frame that turns with the hull
      corotating.rotation.z = view.hullAngle;
      camera.quaternion.fromArray(view.q);
      camera.near = view.near;
      camera.far = view.far;
      camera.fov = flightFieldOfView;
      camera.updateProjectionMatrix();
      sky.scale.setScalar(view.far / 2);
      cableLine.visible = !!view.cable;
      if (view.cable) {
        // from a little below the eye, so that it can be seen, to the axis
        const positions = cableLine.geometry.attributes.position;
        const below = new THREE.Vector3(0, -2 * view.near, 0).applyQuaternion(camera.quaternion);
        positions.setXYZ(0, below.x, below.y, below.z);
        positions.setXYZ(1, -x, -y, 0);
        positions.needsUpdate = true;
        cableLine.material.color.setHex(view.cable.taut ? 0xffb454 : 0x8a7a63);
      }
      renderer.render(scene, camera);
    },
    leave() {
      if (!flying) return;
      const saved = flying;
      flying = null;
      sky.visible = false;
      cableLine.visible = false;
      seams.hull.value.z = seams.mirror.value.z = seams.floors.value.z = 0;
      setEye(eyes.fixed, 0, 0, 0);
      setEye(eyes.corotating, 0, 0, 0);
      corotating.rotation.z = 0;
      camera.position.copy(saved.position);
      camera.quaternion.copy(saved.quaternion);
      camera.near = saved.near;
      camera.far = saved.far;
      camera.fov = saved.fov;
      camera.updateProjectionMatrix();
      moveCanvas(home);
      controls.enabled = true;
      controls.update();
      render();
    }
  };

  resize();
  return {
    canvas, setScene, setVisible, frame, render, resize, flight,
    get corotating() { return corotating; },
    get stats() { return stats; },
    snapshot() { render(); return canvas.toDataURL('image/png'); }
  };
}
