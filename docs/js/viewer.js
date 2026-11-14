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
// Units are metres, the z axis points to the Sun and is up on screen. The picture is drawn only when something
// changed, not in a loop.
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

export function createViewer(host) {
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
  let stats = { parts: 0, triangles: 0, key: null, radius: 0 };
  let size = null;                                  // {centre, radius} of all parts except helper lines
  const visible = { mirror: true, pv: true, radiator: true, helper: true };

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
  new ResizeObserver(resize).observe(host);
  window.addEventListener('resize', resize);
  canvas.addEventListener('webglcontextlost', event => event.preventDefault());
  canvas.addEventListener('webglcontextrestored', requestRender);

  function updateScaleBar() {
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
      if (size && options && options.reset) { lookFrom(STANDARD_DIRECTION, size); render(); }
      return;
    }
    const next = new THREE.Group(), nextCorotating = new THREE.Group(), fixed = new THREE.Group();
    next.add(nextCorotating, fixed);
    for (const part of result.parts) (part.corotating ? nextCorotating : fixed).add(build(part));
    if (root) { scene.remove(root); dispose(root); }
    root = next;
    corotating = nextCorotating;
    scene.add(root);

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
    render();
  }

  function setVisible(group, on) {
    visible[group] = !!on;
    if (root) root.traverse(object => { if (object.userData.group === group) object.visible = !!on; });
    requestRender();
  }

  resize();
  return {
    canvas, setScene, setVisible, frame, render, resize,
    get corotating() { return corotating; },
    get stats() { return stats; },
    snapshot() { render(); return canvas.toDataURL('image/png'); }
  };
}
