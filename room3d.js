/* 3D view of the lab room. Draws the same state the floor plan does (DoseApp.Survey), and drags write back through the
   same calls. One WebGL canvas is kept and re-attached when the panel redraws, so contexts are not leaked. */
(function (root) {
  'use strict';
  const T = root.THREE, A = root.DoseApp, S = A && A.Survey;
  const OX = 3.2, OZ = 1.8, TOP = 0.9;               // plan metres -> world: x-3.2, y-1.8; bench top at 0.9 m
  const wx = x => x - OX, wz = y => y - OZ;
  const COL = { 'Lu-177': 0xc58cff, 'F-18': 0xff8a6b, 'Tc-99m': 0x5fe0a0, 'Ga-68': 0xff8a6b, 'I-131': 0xf2d35e };
  const SHORT = { cs: 'Cs-137', co57: 'Co-57', ba: 'Ba-133', co60: 'Co-60', ra: 'Ra-226', lu_ref: 'Lu ref', tc_v1: 'Tc vial', f18_v: 'F-18 vial', lu_v: 'Lu vial', pkg: 'Package' };
  const label = e => SHORT[e.id] || e.nuc + (/^syr/.test(e.id) ? ' syringe' : /^geo/.test(e.id) ? ' kit' : '');
  let ctx = null;                                     // created once

  function sprite(text, w, color) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d');
    g.font = 'bold 30px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = 'rgba(8,12,16,.72)'; const tw = Math.min(246, g.measureText(text).width + 22); g.fillRect(128 - tw / 2, 8, tw, 48);
    g.fillStyle = color || '#e6f1f7'; g.fillText(text, 128, 33);
    const t = new T.CanvasTexture(c), m = new T.SpriteMaterial({ map: t, depthTest: false, transparent: true });
    const s = new T.Sprite(m); s.scale.set(w || 0.5, (w || 0.5) / 4, 1); s.renderOrder = 10; s.userData.text = text; return s;
  }
  const box = (w, h, d, col, o) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshStandardMaterial(Object.assign({ color: col, roughness: .7, metalness: .1 }, o || {}))); m.castShadow = m.receiveShadow = true; return m; };
  const cyl = (r, h, col, o, seg) => { const m = new T.Mesh(new T.CylinderGeometry(r, r, h, seg || 28), new T.MeshStandardMaterial(Object.assign({ color: col, roughness: .55, metalness: .25 }, o || {}))); m.castShadow = m.receiveShadow = true; return m; };

  function build() {
    const canvas = document.createElement('canvas'); canvas.className = 'r3dc';
    const renderer = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
    const scene = new T.Scene(); scene.background = new T.Color(0x0c1217); scene.fog = new T.Fog(0x0c1217, 12, 26);
    const cam = new T.PerspectiveCamera(42, 1.6, 0.1, 60);
    scene.add(new T.HemisphereLight(0xdfeaf2, 0x2a323a, 0.9));
    const sun = new T.DirectionalLight(0xffffff, 1.0); sun.position.set(-2.5, 6, 4); sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 4, bottom: -4, near: 1, far: 16 }); scene.add(sun);
    // room shell
    const floor = new T.Mesh(new T.PlaneGeometry(14, 9), new T.MeshStandardMaterial({ color: 0x1b242c, roughness: .9 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
    const wall = box(7.2, 3, 0.1, 0x26323b); wall.position.set(0, 1.5, -2.05); scene.add(wall);
    [[S.ZONES[0], 0x4cc9e0], [S.ZONES[1], 0xe8892c], [S.ZONES[2], 0x2fb37a]].forEach(([z, col], i) => {
      const x0 = wx(z[2]), x1 = wx(z[3]), s = sprite(z[1].toUpperCase(), 1.1, '#' + col.toString(16).padStart(6, '0')); s.position.set((x0 + x1) / 2, 2.3, -1.98); s.scale.set(1.6, .4, 1); scene.add(s);
      const strip = box(x1 - x0 - 0.06, 0.012, 0.06, col, { emissive: col, emissiveIntensity: .35 }); strip.position.set((x0 + x1) / 2, 0.006, 0.0); scene.add(strip);   // tape on the aisle
    });
    // benches (aisle between plan y 1.7 and 1.95)
    const benches = [[0.1, 1.7], [1.95, 3.5]];
    benches.forEach(([a, b]) => {
      const top = box(6.5, 0.06, b - a, 0xcfd6dc, { roughness: .35, metalness: .15 }); top.position.set(0, TOP - 0.03, wz((a + b) / 2)); scene.add(top);
      const body = box(6.4, TOP - 0.06, b - a - 0.1, 0x3a4650); body.position.set(0, (TOP - 0.06) / 2, wz((a + b) / 2)); scene.add(body);
    });
    const root3 = new T.Group(); scene.add(root3);
    const plane = new T.Plane(new T.Vector3(0, 1, 0), -TOP);
    ctx = { canvas, renderer, scene, cam, root3, plane, objs: {}, dist: 7.4, tdist: 7.4, theta: 0.0, ttheta: 0.0, phi: 0.95, tphi: 0.95, tgt: new T.Vector3(0, 0.6, 0), ttgt: new T.Vector3(0, 0.6, 0), api: null, drag: null, host: null, line: null, dsprite: null, w: 0, h: 0 };
    const objs = ctx.objs;
    // fixed dose calibrator
    const dc = new T.Group(), R0 = () => S.ensure().crc;
    const cons = box(0.36, 0.34, 0.26, 0x2c3944); cons.position.set(0, 0.17, -0.34); dc.add(cons);
    const scr = box(0.26, 0.08, 0.01, 0x0c3a1c, { emissive: 0x1fbb4f, emissiveIntensity: .7 }); scr.position.set(0, 0.27, -0.205); scr.rotation.x = -0.25; dc.add(scr);
    const well = cyl(0.17, 0.4, 0x8f9aa3, { metalness: .6, roughness: .35 }); well.position.y = 0.2; dc.add(well);
    const hole = cyl(0.12, 0.012, 0x05080b); hole.position.y = 0.402; dc.add(hole);
    const tag = sprite('Dose calibrator', 0.7, '#4cc9e0'); tag.position.set(0, 0.78, 0); dc.add(tag);
    const inb = cyl(0.08, 0.02, 0xffffff, { emissive: 0xffffff, emissiveIntensity: .9 }); inb.position.y = 0.4; inb.visible = false; dc.add(inb); dc.userData.inb = inb;
    scene.add(dc); ctx.dc = dc; ctx.R0 = R0;
    // meters
    function meter(kind) {
      const g = new T.Group(); g.userData.drag = kind;
      if (kind === 'cp') {
        const b = box(0.2, 0.15, 0.13, 0xe8892c); b.position.y = 0.075; g.add(b);
        const face = cyl(0.045, 0.01, 0xf2efe0); face.rotation.x = Math.PI / 2; face.position.set(0, 0.09, 0.07); g.add(face);
        const h = box(0.1, 0.03, 0.03, 0x333c44); h.position.set(0, 0.165, 0); g.add(h);
        const pr = cyl(0.03, 0.2, 0x39434b); pr.rotation.x = Math.PI / 2; pr.position.set(0, 0.07, 0.17); g.add(pr);
      } else {
        const b = box(0.15, 0.09, 0.08, 0x2fb37a); b.position.y = 0.045; g.add(b);
        const lcd = box(0.07, 0.03, 0.005, 0x0c1a10, { emissive: 0x7dff9a, emissiveIntensity: .5 }); lcd.position.set(0, 0.07, 0.042); g.add(lcd);
        const cab = cyl(0.008, 0.28, 0x111111, {}, 8); cab.rotation.x = Math.PI / 2; cab.position.set(0, 0.03, 0.2); g.add(cab);
        const pan = cyl(0.045, 0.016, 0x555d63); pan.position.set(0, 0.03, 0.34); g.add(pan);
      }
      const ring = new T.Mesh(new T.TorusGeometry(0.2, 0.012, 8, 40), new T.MeshBasicMaterial({ color: 0x4cc9e0 })); ring.rotation.x = Math.PI / 2; ring.position.y = 0.01; ring.visible = false; g.add(ring); g.userData.ring = ring;
      const s = sprite(kind === 'cp' ? 'Cutie Pie' : 'GM pancake', 0.5, kind === 'cp' ? '#e8892c' : '#2fb37a'); s.position.y = 0.38; g.add(s);
      scene.add(g); objs[kind] = g; return g;
    }
    meter('cp'); meter('gm');
    // measuring line + distance tag
    const lg = new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3()]);
    ctx.line = new T.Line(lg, new T.LineBasicMaterial({ color: 0x4cc9e0, depthTest: false })); ctx.line.renderOrder = 9; scene.add(ctx.line);
    ctx.dsprite = sprite('', 0.4, '#4cc9e0'); scene.add(ctx.dsprite);
    wire();
  }

  function srcObj(e) {
    const g = new T.Group(); g.userData.drag = 'src:' + e.id; const col = COL[e.nuc] || 0x8fb2c4;
    if (e.pkg) {
      const b = box(0.42, 0.32, 0.34, 0xb08a55); b.position.y = 0.16; g.add(b);
      const l = box(0.14, 0.14, 0.004, 0xffc531, { emissive: 0x7a5a00, emissiveIntensity: .5 }); l.rotation.z = Math.PI / 4; l.position.set(0, 0.18, 0.172); g.add(l);
    } else if (e.bare) {
      const gl = cyl(0.045, 0.14, 0xcfe8f5, { transparent: true, opacity: .45, metalness: 0 }); gl.position.y = 0.07; g.add(gl);
      const li = cyl(0.036, 0.07, col, { emissive: col, emissiveIntensity: .8 }); li.position.y = 0.04; g.add(li);
      const ring = new T.Mesh(new T.TorusGeometry(0.1, 0.008, 6, 28), new T.MeshBasicMaterial({ color: 0xff6b5e })); ring.rotation.x = Math.PI / 2; ring.position.y = 0.006; g.add(ring);
    } else if (/^(cs|co57|ba|co60|ra)$/.test(e.id) || e.id === 'lu_ref') {
      const p = cyl(0.07, 0.035, 0x22292f); p.position.y = 0.018; g.add(p);
      const d = cyl(0.04, 0.012, col, { emissive: col, emissiveIntensity: .6 }); d.position.y = 0.041; g.add(d);
    } else {
      const r = 0.09 + e.pb * 0.0028, h = 0.2;
      const p = cyl(r, h, 0x6e7a84, { metalness: .5 }); p.position.y = h / 2; g.add(p);
      const lid = cyl(r * 0.8, 0.03, col, { emissive: col, emissiveIntensity: .45 }); lid.position.y = h + 0.012; g.add(lid);
      const knob = cyl(0.02, 0.03, 0x2b3238); knob.position.y = h + 0.04; g.add(knob);
    }
    const s = sprite(label(e), 0.5); s.position.y = e.pkg ? 0.6 : 0.46; g.add(s);
    const ring = new T.Mesh(new T.TorusGeometry(0.2, 0.012, 8, 40), new T.MeshBasicMaterial({ color: 0x4cc9e0 })); ring.rotation.x = Math.PI / 2; ring.position.y = 0.01; ring.visible = false; g.add(ring); g.userData.ring = ring;
    ctx.scene.add(g); return g;
  }

  /* bring the scene in line with the lab state; called every frame */
  function sync() {
    const R = S.ensure(), em = S.emitters(), c = ctx, seen = {};
    em.forEach(e => {
      if (e.inC) return;
      const sig = [e.bare ? 1 : 0, e.pkg ? 1 : 0, Math.round(e.pb)].join(':');
      let o = c.objs['s_' + e.id];
      if (o && o.userData.sig !== sig) { c.scene.remove(o); o = null; }
      if (!o) { o = srcObj(e); o.userData.sig = sig; c.objs['s_' + e.id] = o; }
      seen['s_' + e.id] = 1;
      const lift = c.drag && c.drag.obj === o ? 0.08 : 0;
      o.position.set(wx(e.x), TOP + lift, wz(e.y)); o.userData.ring.visible = R.sel === e.id;
    });
    Object.keys(c.objs).forEach(k => { if (k.startsWith('s_') && !seen[k]) { c.scene.remove(c.objs[k]); delete c.objs[k]; } });
    ['cp', 'gm'].forEach(k => { const o = c.objs[k], m = R[k]; o.position.set(wx(m.x), TOP + (c.drag && c.drag.obj === o ? 0.08 : 0), wz(m.y)); o.userData.ring.visible = c.api && c.api.meter() === k; });
    c.dc.position.set(wx(R.crc.x), TOP, wz(R.crc.y));
    const inE = em.find(e => e.inC); c.dc.userData.inb.visible = !!inE; if (inE) c.dc.userData.inb.material.color.setHex(COL[inE.nuc] || 0xffffff), c.dc.userData.inb.material.emissive.setHex(COL[inE.nuc] || 0xffffff);
    // measuring line between the selected meter and source
    const sel = em.find(e => e.id === R.sel), mk = c.api ? c.api.meter() : 'cp', m = R[mk];
    c.line.visible = c.dsprite.visible = !!sel && !sel.inC;
    if (sel && !sel.inC) {
      const a = new T.Vector3(wx(m.x), TOP + 0.1, wz(m.y)), b = new T.Vector3(wx(sel.x), TOP + 0.1, wz(sel.y));
      c.line.geometry.setFromPoints([a, b]);
      const d = Math.hypot(sel.x - m.x, sel.y - m.y) * 100, txt = d >= 100 ? (d / 100).toFixed(2) + ' m' : Math.round(d) + ' cm';
      if (c.dsprite.userData.text !== txt) { const n = sprite(txt, 0.4, '#4cc9e0'); c.dsprite.material.map.dispose(); c.dsprite.material.map = n.material.map; c.dsprite.userData.text = txt; }
      c.dsprite.position.copy(a).add(b).multiplyScalar(0.5); c.dsprite.position.y += 0.12;
    }
  }

  function frame() {
    const c = ctx; if (!c || !c.canvas.isConnected) { if (c) c.running = false; return; }
    requestAnimationFrame(frame);
    const w = c.canvas.clientWidth, h = c.canvas.clientHeight;
    if (w && h && (w !== c.w || h !== c.h)) { c.w = w; c.h = h; c.renderer.setSize(w, h, false); c.cam.aspect = w / h; c.cam.updateProjectionMatrix(); }
    const k = 0.14;
    const fit = Math.max(1, (c.tdist > 5 ? 1.75 : 1.25) / (c.cam.aspect || 1.6)); c.dist += (c.tdist * fit - c.dist) * k; c.theta += (c.ttheta - c.theta) * k; c.phi += (c.tphi - c.phi) * k; c.tgt.lerp(c.ttgt, k);
    c.cam.position.set(c.tgt.x + c.dist * Math.sin(c.phi) * Math.sin(c.theta), c.tgt.y + c.dist * Math.cos(c.phi), c.tgt.z + c.dist * Math.sin(c.phi) * Math.cos(c.theta));
    c.cam.lookAt(c.tgt);
    try { sync(); } catch (e) { /* state mid-change */ }
    c.renderer.render(c.scene, c.cam);
  }

  const VIEWS = { all: [0, 0.5, 0.2, 6.4, 0, 0.85], receiving: [-2.3, 0.9, 0.05, 3.7, 0.1, 0.95], bench: [0, 0.9, 0.05, 3.7, 0, 0.95], prep: [2.3, 0.9, 0.05, 3.7, -0.1, 0.95] };
  function look(name) {
    const v = VIEWS[name === 'receiving' || name === 'bench' || name === 'prep' ? name : 'all'], c = ctx;
    c.ttgt.set(v[0], v[1], v[2]); c.tdist = v[3]; c.ttheta = v[4]; c.tphi = v[5];
  }

  function wire() {
    const c = ctx, cv = c.canvas, ray = new T.Raycaster(), pt = new T.Vector2(), pts = new Map(); let pinch = 0, orbit = null;
    const setPt = ev => { const r = cv.getBoundingClientRect(); pt.set((ev.clientX - r.left) / r.width * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(pt, c.cam); };
    const groundHit = () => { const v = new T.Vector3(); return ray.ray.intersectPlane(c.plane, v) ? v : null; };
    const clampPlan = (x, y) => { x = Math.max(0.1, Math.min(6.3, x)); y = Math.max(0.1, Math.min(3.5, y)); if (y > 1.7 && y < 1.95) y = y < 1.825 ? 1.7 : 1.95; return [x, y]; };
    cv.addEventListener('pointerdown', ev => {
      cv.setPointerCapture(ev.pointerId); pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY }); ev.preventDefault();
      if (pts.size === 2) { const a = [...pts.values()]; pinch = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y); c.drag = null; orbit = null; return; }
      setPt(ev);
      const hits = ray.intersectObjects(Object.keys(c.objs).map(k => c.objs[k]).filter(o => o.userData.drag), true);
      let o = hits.length ? hits[0].object : null; while (o && !o.userData.drag) o = o.parent;
      if (o) { const g = groundHit(), p = o.position; c.drag = { obj: o, key: o.userData.drag, dx: g ? p.x - g.x : 0, dz: g ? p.z - g.z : 0 }; c.api.select(o.userData.drag); }
      else orbit = { x: ev.clientX, y: ev.clientY };
    });
    cv.addEventListener('pointermove', ev => {
      const p = pts.get(ev.pointerId); if (!p) return;
      if (pts.size === 2) { p.x = ev.clientX; p.y = ev.clientY; const a = [...pts.values()], d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y); if (pinch) c.tdist = Math.max(1.6, Math.min(11, c.tdist * pinch / d)); pinch = d; return; }
      if (c.drag) { setPt(ev); const g = groundHit(); if (g) { const [x, y] = clampPlan(g.x + c.drag.dx + OX, g.z + c.drag.dz + OZ); c.api.move(c.drag.key, x, y); } }
      else if (orbit) { c.ttheta -= (ev.clientX - orbit.x) * 0.006; c.tphi = Math.max(0.25, Math.min(1.45, c.tphi - (ev.clientY - orbit.y) * 0.005)); c.theta = c.ttheta; c.phi = c.tphi; orbit.x = ev.clientX; orbit.y = ev.clientY; }
      p.x = ev.clientX; p.y = ev.clientY;
    });
    const up = ev => { pts.delete(ev.pointerId); pinch = 0; orbit = null; if (c.drag) { c.drag = null; if (c.api) c.api.end(); } };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('wheel', ev => { ev.preventDefault(); c.tdist = Math.max(1.6, Math.min(11, c.tdist * (ev.deltaY > 0 ? 1.1 : 0.9))); }, { passive: false });
  }

  root.Room3D = {
    ok() { try { const t = document.createElement('canvas'); return !!(T && (t.getContext('webgl2') || t.getContext('webgl'))); } catch (e) { return false; } },
    mount(el, api, view) {
      if (!ctx) build();
      ctx.api = api; el.appendChild(ctx.canvas); if (!ctx.set) { ctx.set = 1; look(view || 'all'); }
      if (!ctx.running) { ctx.running = true; requestAnimationFrame(frame); }
    },
    look(v) { if (ctx) look(v); },
    project(key) { const o = ctx && ctx.objs[key]; if (!o) return null; const v = o.position.clone(); v.y += 0.08; v.project(ctx.cam); const r = ctx.canvas.getBoundingClientRect(); return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height]; }
  };
})(window);
