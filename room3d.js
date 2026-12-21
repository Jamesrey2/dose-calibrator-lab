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
    const s = new T.Sprite(m); s.scale.set(w || 0.5, (w || 0.5) / 4, 1); s.renderOrder = 10; s.userData.text = text; s.raycast = function () {}; return s;
  }
  const box = (w, h, d, col, o) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshStandardMaterial(Object.assign({ color: col, roughness: .7, metalness: .1 }, o || {}))); m.castShadow = m.receiveShadow = true; return m; };
  const cyl = (r, h, col, o, seg) => { const m = new T.Mesh(new T.CylinderGeometry(r, r, h, seg || 28), new T.MeshStandardMaterial(Object.assign({ color: col, roughness: .55, metalness: .25 }, o || {}))); m.castShadow = m.receiveShadow = true; return m; };

  const M = (col, o) => new T.MeshStandardMaterial(Object.assign({ color: col, roughness: .6, metalness: .1 }, o || {}));
  const put = (g, m, x, y, z) => { m.position.set(x, y, z); g.add(m); return m; };
  function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new T.CanvasTexture(c); t.anisotropy = 4; t.userData = { c }; return t; }
  function trefoil(g, cx, cy, r, fg) {
    g.fillStyle = fg;
    for (let i = 0; i < 3; i++) { const a0 = i * 2 * Math.PI / 3 - Math.PI / 2 - Math.PI / 6; g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, r, a0, a0 + Math.PI / 3); g.closePath(); g.fill(); }
    g.beginPath(); g.arc(cx, cy, r * 0.2, 0, 7); g.fill(); g.beginPath(); g.arc(cx, cy, r * 0.2, 0, 7); g.globalCompositeOperation = 'destination-out'; g.fill(); g.globalCompositeOperation = 'source-over';
    g.fillStyle = fg; g.beginPath(); g.arc(cx, cy, r * 0.17, 0, 7); g.fill();
  }
  function signTex(title, sub) {
    return canvasTex(256, 320, (g, w, h) => {
      g.fillStyle = '#f5c400'; g.fillRect(0, 0, w, h); g.strokeStyle = '#111'; g.lineWidth = 8; g.strokeRect(8, 8, w - 16, h - 16);
      g.fillStyle = '#111'; g.fillRect(8, 8, w - 16, 52); g.fillStyle = '#f5c400'; g.font = 'bold 34px sans-serif'; g.textAlign = 'center'; g.fillText(title, w / 2, 46);
      trefoil(g, w / 2, 150, 70, '#b0187c'); g.fillStyle = '#111'; g.font = 'bold 26px sans-serif'; g.fillText(sub, w / 2, 270); g.font = '20px sans-serif'; g.fillText('AUTHORIZED PERSONNEL', w / 2, 298);
    });
  }
  function lead(w, h, d) { return box(w, h, d, 0x9aa3aa, { metalness: .65, roughness: .45 }); }

  function dialTex() {
    return canvasTex(256, 256, (g, w, h) => {
      g.fillStyle = '#efe8d2'; g.fillRect(0, 0, w, h); g.strokeStyle = '#222'; g.lineWidth = 3; g.fillStyle = '#222'; g.textAlign = 'center'; g.font = 'bold 22px sans-serif';
      for (let i = 0; i <= 10; i++) { const a = (-58 + i * 11.6) * Math.PI / 180, r1 = 108, r2 = i % 2 ? 96 : 88, cx = 128, cy = 190; g.beginPath(); g.moveTo(cx + Math.sin(a) * r1, cy - Math.cos(a) * r1); g.lineTo(cx + Math.sin(a) * r2, cy - Math.cos(a) * r2); g.stroke(); if (!(i % 2)) g.fillText(String(i / 2), cx + Math.sin(a) * 70, cy - Math.cos(a) * 70 + 8); }
      g.font = '18px sans-serif'; g.fillText('mR/h', 128, 150);
    });
  }
  function makeCP() {
    const g = new T.Group(), body = M(0xe8892c, { roughness: .5 });
    const b = new T.Mesh(new T.BoxGeometry(0.2, 0.12, 0.15), body); b.castShadow = true; put(g, b, 0, 0.17, 0);
    const ch = cyl(0.05, 0.22, 0x9aa4ab, { metalness: .6 }); ch.rotation.x = Math.PI / 2; put(g, ch, 0, 0.07, 0.14);          // ion chamber can
    const ec = cyl(0.052, 0.01, 0x333c44); ec.rotation.x = Math.PI / 2; put(g, ec, 0, 0.07, 0.255);
    const sh = cyl(0.056, 0.1, 0xd9731a, { transparent: true, opacity: .9 }); sh.rotation.x = Math.PI / 2; put(g, sh, 0, 0.07, 0.17); g.userData.shield = sh;  // beta shield that slides off the window
    const hd = new T.Mesh(new T.TorusGeometry(0.06, 0.008, 8, 20, Math.PI), M(0x20262b)); hd.position.set(0, 0.23, 0); put(g, hd, 0, 0.23, 0);
    const fc = new T.Group(); fc.position.set(0, 0.236, 0.02); fc.rotation.x = -Math.PI / 2 + 0.5; g.add(fc);
    const face = new T.Mesh(new T.CircleGeometry(0.052, 32), new T.MeshBasicMaterial({ map: dialTex() })); fc.add(face);
    const rim = new T.Mesh(new T.TorusGeometry(0.054, 0.005, 8, 32), M(0x20262b)); fc.add(rim);
    const pv = new T.Group(); pv.position.set(0, -0.036, 0.002); fc.add(pv);
    const nd = new T.Mesh(new T.BoxGeometry(0.0025, 0.082, 0.001), new T.MeshBasicMaterial({ color: 0xd33a2c })); nd.position.y = 0.041; pv.add(nd); g.userData.needle = pv;
    const kn = cyl(0.016, 0.02, 0x20262b); put(g, kn, 0.06, 0.24, 0.05); g.userData.knob = kn;
    return g;
  }
  function makeGM() {
    const g = new T.Group(), b = box(0.17, 0.1, 0.09, 0x2fb37a, { roughness: .5 }); put(g, b, 0, 0.05, 0);
    const lcdTex = canvasTex(128, 48, (c, w, h) => { c.fillStyle = '#10201a'; c.fillRect(0, 0, w, h); }), lcd = new T.Mesh(new T.PlaneGeometry(0.08, 0.03), new T.MeshBasicMaterial({ map: lcdTex }));
    lcd.rotation.x = -0.9; put(g, lcd, 0, 0.1, 0.012); g.userData.lcd = lcdTex;
    const dial = cyl(0.014, 0.02, 0x1d2a24); put(g, dial, 0.06, 0.1, -0.02);
    const pts = []; for (let i = 0; i <= 60; i++) { const t = i / 60; pts.push(new T.Vector3(Math.sin(t * 40) * 0.012, 0.03 + Math.cos(t * 40) * 0.012, 0.05 + t * 0.32)); }   // coiled cable
    const cab = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts), 120, 0.004, 6), M(0x101010)); cab.castShadow = true; g.add(cab);
    const hl = cyl(0.014, 0.12, 0x20262b); hl.rotation.x = Math.PI / 2; put(g, hl, 0, 0.04, 0.45);
    const pan = cyl(0.05, 0.016, 0x7d858b, { metalness: .7 }); put(g, pan, 0, 0.034, 0.54);
    const win = cyl(0.039, 0.004, 0x3a3f43); put(g, win, 0, 0.044, 0.54);
    return g;
  }
  function makeDoseCal() {
    const dc = new T.Group(), steel = { metalness: .55, roughness: .35 };
    const cg = new T.Group(); cg.position.set(0.5, 0, 0.45); dc.add(cg);
    const base = box(0.4, 0.07, 0.3, 0x1f2a33); put(cg, base, 0, 0.035, -0.4);
    const wedge = new T.Mesh(new T.CylinderGeometry(0.1, 0.1, 0.38, 3), M(0x2c3944)); wedge.rotation.z = Math.PI / 2; wedge.rotation.y = 0; wedge.scale.set(1.6, 1, 1.6); wedge.castShadow = true; put(cg, wedge, 0, 0.07 + 0.07, -0.4);
    const bar = box(0.4, 0.012, 0.3, 0x2f9cc0, { emissive: 0x1a5d78, emissiveIntensity: .5 }); put(cg, bar, 0, 0.075, -0.4);
    const scrTex = canvasTex(256, 96, (c, w, h) => { c.fillStyle = '#071a0e'; c.fillRect(0, 0, w, h); c.fillStyle = '#34e26b'; c.font = '28px monospace'; c.fillText('Tc-99m   0.000 mCi', 12, 40); c.font = '18px monospace'; c.fillText('CRC-55tR', 12, 72); });
    const scr = new T.Mesh(new T.PlaneGeometry(0.2, 0.075), new T.MeshBasicMaterial({ map: scrTex })); scr.rotation.x = -0.55; put(cg, scr, 0, 0.21, -0.37);
    for (let r = 0; r < 3; r++) for (let q = 0; q < 6; q++) { const k = box(0.022, 0.008, 0.016, q > 4 ? 0x3b9b61 : 0xcfd6dc); k.position.set(-0.11 + q * 0.04, 0.178 - r * 0.012, -0.295 + r * 0.03); k.rotation.x = -0.55; cg.add(k); }
    const ped = cyl(0.19, 0.04, 0x4a5560, steel); put(dc, ped, 0, 0.02, 0.05);
    const out = cyl(0.17, 0.42, 0x9aa5ad, steel); put(dc, out, 0, 0.25, 0.05);
    const rim = new T.Mesh(new T.TorusGeometry(0.15, 0.012, 8, 36), M(0xb9c3ca, steel)); rim.rotation.x = Math.PI / 2; put(dc, rim, 0, 0.462, 0.05);
    const hole = cyl(0.125, 0.014, 0x04070a); put(dc, hole, 0, 0.456, 0.05);
    const liner = cyl(0.1, 0.012, 0xdfe6ea, { transparent: true, opacity: .6 }); put(dc, liner, 0, 0.44, 0.05);
    const band = cyl(0.172, 0.02, 0xd23a2b); put(dc, band, 0, 0.12, 0.05);
    const cp = []; for (let i = 0; i <= 20; i++) { const t = i / 20; cp.push(new T.Vector3(0.3 * (1 - t) + 0.16 * t, 0.03 + Math.sin(t * Math.PI) * 0.03, 0.05)); }
    const cab = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(cp), 30, 0.008, 6), M(0x111111)); cab.position.x = 0.0; dc.add(cab);
    const inb = cyl(0.07, 0.04, 0xffffff, { emissive: 0xffffff, emissiveIntensity: .9 }); put(dc, inb, 0, 0.44, 0.05); inb.visible = false; dc.userData.inb = inb;
    const tag = sprite('Dose calibrator', 0.7, '#4cc9e0'); put(dc, tag, 0, 0.8, 0);
    return dc;
  }
  function makeHotLab(scene) {
    const wallTex = canvasTex(64, 256, (g, w, h) => { g.fillStyle = '#4b5d69'; g.fillRect(0, 0, w, h); g.fillStyle = '#3a4954'; g.fillRect(0, 0, w, h * .42); g.fillStyle = '#1c262d'; g.fillRect(0, h * .42 - 2, w, 4); });
    wallTex.wrapS = wallTex.wrapT = T.ClampToEdgeWrapping;
    const wall = new T.Mesh(new T.PlaneGeometry(7.4, 3), new T.MeshStandardMaterial({ map: wallTex, roughness: .9 })); wall.position.set(0, 1.5, -2.0); wall.receiveShadow = true; scene.add(wall);
    const sideL = box(0.1, 3, 4.2, 0x26323b); sideL.position.set(-3.7, 1.5, 0); scene.add(sideL); const sideR = sideL.clone(); sideR.position.x = 3.7; scene.add(sideR);
    // hazard tape on the floor around the controlled area
    [[0, 2.3, 7.2, 0.07], [0, -2.0, 7.2, 0.07]].forEach(q => { const s = box(q[2], 0.008, q[3], 0xf5c400, { emissive: 0x3a2f00 }); s.position.set(q[0], 0.004, q[1]); scene.add(s); });
    // wall signs
    [[-2.2, 'CAUTION', 'RADIOACTIVE MATERIALS'], [2.2, 'CAUTION', 'RADIATION AREA']].forEach(([x, t, u]) => { const m = new T.Mesh(new T.PlaneGeometry(0.4, 0.5), new T.MeshBasicMaterial({ map: signTex(t, u === 'RADIATION AREA' ? 'RADIATION AREA' : 'RAM STORAGE') })); m.position.set(x + 0.9, 1.45, -1.94); scene.add(m); });
    // fume hood over the dose prep bench (rear, plan x 4.5..6.2, y .1..0.55)
    const hx = wx(5.35), hz = wz(0.35), hood = new T.Group(); hood.position.set(hx, TOP, hz);
    [[-0.85, 0], [0.85, 0]].forEach(p => hood.add(put(hood, box(0.06, 1.05, 0.42, 0xdfe5e9), p[0], 0.52, 0)));
    put(hood, box(1.76, 0.06, 0.44, 0xdfe5e9), 0, 1.05, 0); put(hood, box(1.7, 1.0, 0.04, 0xc7d0d6), 0, 0.5, -0.19);
    put(hood, box(1.7, 0.1, 0.05, 0x2a343b), 0, 0.98, 0.2);
    const glass = box(1.68, 0.55, 0.012, 0x9fd3ea, { transparent: true, opacity: .2, roughness: .1 }); put(hood, glass, 0, 0.62, 0.205);
    put(hood, box(1.68, 0.03, 0.03, 0x9aa5ad, { metalness: .6 }), 0, 0.33, 0.215);
    const lt = box(1.5, 0.02, 0.18, 0xffffff, { emissive: 0xffffff, emissiveIntensity: .9 }); put(hood, lt, 0, 1.0, 0.0);
    const ht = sprite('Fume hood', 0.5, '#2fb37a'); put(hood, ht, 0, 1.3, 0.1); scene.add(hood);
    // lead brick castle (bench zone, rear left of the dose calibrator)
    const bc = new T.Group(); bc.position.set(wx(2.55), TOP, wz(0.38));
    for (let r = 0; r < 4; r++) for (let q = 0; q < 4 - (r > 2 ? 1 : 0); q++) { const br = lead(0.2, 0.05, 0.1); br.position.set(-0.3 + q * 0.205 + (r % 2) * 0.1, 0.025 + r * 0.052, 0); bc.add(br); }
    for (let r = 0; r < 3; r++) { const br = lead(0.1, 0.05, 0.2); br.position.set(-0.3, 0.025 + r * 0.052, 0.15); bc.add(br); }
    const lg = box(0.4, 0.2, 0.022, 0x7fb3c8, { transparent: true, opacity: .35, roughness: .1 }); lg.position.set(0.14, 0.115, 0.2); bc.add(lg); scene.add(bc);
    const bt = sprite('Lead bricks', 0.5, '#9aa5ad'); bt.position.set(wx(2.55), TOP + 0.5, wz(0.38)); scene.add(bt);
    // sink (rear, between receiving and bench)
    const sk = new T.Group(); sk.position.set(wx(1.75), TOP, wz(0.38));
    put(sk, box(0.5, 0.012, 0.36, 0xb8c2c9, { metalness: .7, roughness: .3 }), 0, 0.006, 0); put(sk, box(0.4, 0.1, 0.26, 0x6b757c, { metalness: .7 }), 0, -0.04, 0);
    put(sk, cyl(0.014, 0.28, 0xaab4bb, { metalness: .8 }), -0.0, 0.14, -0.15); const sp = cyl(0.01, 0.16, 0xaab4bb, { metalness: .8 }); sp.rotation.x = Math.PI / 2; put(sk, sp, 0, 0.27, -0.08); scene.add(sk);
    const st = sprite('Sink', 0.35, '#9aa5ad'); st.position.set(wx(1.75), TOP + 0.55, wz(0.38)); scene.add(st);
    // radioactive waste bin on the floor + shielded storage safe
    const bin = new T.Group(); bin.position.set(3.05, 0, 0.05); put(bin, cyl(0.2, 0.55, 0xd9c21a), 0, 0.275, 0); put(bin, cyl(0.21, 0.04, 0x3a3f43), 0, 0.57, 0);
    const bl = new T.Mesh(new T.PlaneGeometry(0.22, 0.28), new T.MeshBasicMaterial({ map: signTex('CAUTION', 'RAD WASTE') })); bl.position.set(0, 0.3, 0.202); bin.add(bl); scene.add(bin);
    const safe = lead(0.5, 0.7, 0.45); safe.position.set(-3.1, 0.35, 0.02); scene.add(safe);
    const sl = new T.Mesh(new T.PlaneGeometry(0.2, 0.25), new T.MeshBasicMaterial({ map: signTex('CAUTION', 'SEALED SRC') })); sl.position.set(-3.1, 0.45, 0.25); scene.add(sl);
    const stag = sprite('Source safe', 0.5, '#9aa5ad'); stag.position.set(-3.1, 0.9, 0.02); scene.add(stag);
    // PPE rack on the wall
    const rack = new T.Group(); rack.position.set(-3.0, 1.4, -1.95); put(rack, box(0.8, 0.03, 0.05, 0x9aa5ad), 0, 0.3, 0);
    [-0.28, -0.1, 0.08, 0.26].forEach((x, i) => { put(rack, box(0.12, 0.4, 0.06, 0xf1f4f6), x, 0.08, 0.03); const c = box(0.1, 0.06, 0.02, i % 2 ? 0x2f9cc0 : 0xf0f2f4); c.position.set(x, 0.18, 0.07); rack.add(c); }); scene.add(rack);
    const rt = sprite('PPE', 0.3, '#e6f1f7'); rt.position.set(-3.0, 1.95, -1.9); scene.add(rt);
  }

  function build() {
    const canvas = document.createElement('canvas'); canvas.className = 'r3dc';
    const renderer = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
    const scene = new T.Scene(); scene.background = new T.Color(0x0c1217); scene.fog = new T.Fog(0x0c1217, 12, 26);
    const cam = new T.PerspectiveCamera(42, 1.6, 0.1, 60);
    scene.add(new T.HemisphereLight(0xeaf2f8, 0x3a444c, 1.35));
    const sun = new T.DirectionalLight(0xffffff, 1.0); sun.position.set(-2.5, 6, 4); sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 4, bottom: -4, near: 1, far: 16 }); scene.add(sun);
    const floor = new T.Mesh(new T.PlaneGeometry(14, 9), new T.MeshStandardMaterial({ color: 0x3a464f, roughness: .85 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
    makeHotLab(scene);
    [[S.ZONES[0], 0x4cc9e0], [S.ZONES[1], 0xe8892c], [S.ZONES[2], 0x2fb37a]].forEach(([z, col]) => {
      const x0 = wx(z[2]), x1 = wx(z[3]), s = sprite(z[1].toUpperCase(), 1.1, '#' + col.toString(16).padStart(6, '0')); s.position.set((x0 + x1) / 2, 2.55, -1.9); s.scale.set(1.6, .4, 1); scene.add(s);
      const strip = box(x1 - x0 - 0.06, 0.012, 0.06, col, { emissive: col, emissiveIntensity: .35 }); strip.position.set((x0 + x1) / 2, 0.006, 0.0); scene.add(strip);
    });
    [[0.1, 1.7], [1.95, 3.5]].forEach(([a, b]) => {
      const top = box(6.5, 0.06, b - a, 0x6f7f8b, { roughness: .35, metalness: .15 }); top.position.set(0, TOP - 0.03, wz((a + b) / 2)); scene.add(top);
      const edge = box(6.52, 0.012, b - a + 0.02, 0xd8dee3, { roughness: .4 }); edge.position.set(0, TOP - 0.065, wz((a + b) / 2)); scene.add(edge);
      const body = box(6.4, TOP - 0.07, b - a - 0.1, 0x55646f); body.position.set(0, (TOP - 0.07) / 2, wz((a + b) / 2)); scene.add(body);
      for (let i = -3; i <= 3; i++) { const dr = box(0.86, 0.34, 0.01, 0x6a7a86); dr.position.set(i * 0.92, 0.58, wz(b - 0.04)); if (a > 1) dr.position.z = wz(b) + 0.006; else dr.position.z = wz(b) - 0.04; scene.add(dr); const hn = box(0.2, 0.014, 0.014, 0xb9c3ca); hn.position.set(i * 0.92, 0.7, dr.position.z + 0.012); scene.add(hn); }
    });
    const plane = new T.Plane(new T.Vector3(0, 1, 0), -TOP);
    ctx = { canvas, renderer, scene, cam, plane, objs: {}, dist: 7.4, tdist: 7.4, theta: 0.0, ttheta: 0.0, phi: 0.95, tphi: 0.95, tgt: new T.Vector3(0, 0.6, 0), ttgt: new T.Vector3(0, 0.6, 0), api: null, drag: null, line: null, dsprite: null, w: 0, h: 0 };
    const dc = makeDoseCal(); scene.add(dc); ctx.dc = dc;
    ['cp', 'gm'].forEach(kind => {
      const g = kind === 'cp' ? makeCP() : makeGM(); g.userData.drag = kind;
      const ring = new T.Mesh(new T.TorusGeometry(0.2, 0.012, 8, 40), new T.MeshBasicMaterial({ color: 0x4cc9e0 })); ring.rotation.x = Math.PI / 2; ring.position.set(0, 0.01, kind === 'cp' ? 0.1 : 0.25); ring.visible = false; g.add(ring); g.userData.ring = ring;
      const s = sprite(kind === 'cp' ? 'Cutie Pie' : 'GM pancake', 0.5, kind === 'cp' ? '#e8892c' : '#2fb37a'); s.position.y = 0.46; g.add(s);
      scene.add(g); ctx.objs[kind] = g;
    });
    const lg = new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3()]);
    ctx.line = new T.Line(lg, new T.LineBasicMaterial({ color: 0x4cc9e0, depthTest: false })); ctx.line.renderOrder = 9; scene.add(ctx.line);
    ctx.dsprite = sprite('', 0.4, '#4cc9e0'); scene.add(ctx.dsprite);
    wire();
  }

  function srcObj(e) {
    const g = new T.Group(); g.userData.drag = 'src:' + e.id; const col = COL[e.nuc] || 0x8fb2c4, sr = A.srcById(e.id) || {}, cont = sr.container;
    if (e.pkg) {
      const b = box(0.44, 0.32, 0.34, 0xb58f5a, { roughness: .9 }); put(g, b, 0, 0.16, 0);
      put(g, box(0.06, 0.322, 0.342, 0xd9c9a0), 0, 0.16, 0);
      const lb = new T.Mesh(new T.PlaneGeometry(0.17, 0.17), new T.MeshBasicMaterial({ map: canvasTex(256, 256, (c, w, h) => {
        c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.save(); c.translate(128, 128); c.rotate(Math.PI / 4); c.fillStyle = '#fff'; c.fillRect(-84, -84, 168, 168); c.fillStyle = '#f5c400'; c.fillRect(-84, -84, 168, 84); c.strokeStyle = '#c0161b'; c.lineWidth = 8; c.strokeRect(-84, -84, 168, 168); c.restore();
        trefoil(c, 128, 105, 30, '#111'); c.fillStyle = '#111'; c.font = 'bold 22px sans-serif'; c.textAlign = 'center'; c.fillText('II', 128, 165); c.font = 'bold 14px sans-serif'; c.fillText('RADIOACTIVE', 128, 188); c.fillText('TI 0.3', 128, 206); }) }));
      put(g, lb, 0.08, 0.19, 0.173);
    } else if (e.bare) {
      if (cont === 'syringe') {
        const bar = cyl(0.016, 0.16, 0xdfeaf0, { transparent: true, opacity: .5, metalness: 0 }); bar.rotation.z = Math.PI / 2; put(g, bar, 0, 0.03, 0);
        const li = cyl(0.012, 0.09, col, { emissive: col, emissiveIntensity: .8 }); li.rotation.z = Math.PI / 2; put(g, li, -0.025, 0.03, 0);
        const pl = cyl(0.005, 0.09, 0x9aa5ad); pl.rotation.z = Math.PI / 2; put(g, pl, 0.12, 0.03, 0); put(g, box(0.006, 0.04, 0.04, 0xdfe5e9), 0.17, 0.03, 0);
        put(g, box(0.006, 0.03, 0.05, 0xdfe5e9), 0.07, 0.03, 0);
      } else {
        const gl = cyl(0.04, 0.1, 0xcfe8f5, { transparent: true, opacity: .4, metalness: 0 }); put(g, gl, 0, 0.05, 0);
        const li = cyl(0.034, 0.055, col, { emissive: col, emissiveIntensity: .8 }); put(g, li, 0, 0.032, 0);
        put(g, cyl(0.02, 0.018, 0x2a2f33), 0, 0.108, 0); put(g, cyl(0.026, 0.012, 0xb8c2c9, { metalness: .8 }), 0, 0.118, 0);
      }
      const ring = new T.Mesh(new T.TorusGeometry(0.1, 0.008, 6, 28), new T.MeshBasicMaterial({ color: 0xff6b5e })); ring.rotation.x = Math.PI / 2; ring.position.y = 0.006; g.add(ring);
    } else if (cont === 'ampoule') {
      put(g, cyl(0.05, 0.016, 0x3a4650), 0, 0.008, 0);
      put(g, cyl(0.028, 0.1, 0xcfe8f5, { transparent: true, opacity: .45, metalness: 0 }), 0, 0.066, 0); put(g, cyl(0.026, 0.05, col, { emissive: col, emissiveIntensity: .5 }), 0, 0.04, 0);
      const nk = new T.Mesh(new T.ConeGeometry(0.028, 0.05, 16), M(0xcfe8f5, { transparent: true, opacity: .45, metalness: 0 })); put(g, nk, 0, 0.14, 0);
    } else if (/^(cs|co57|ba|co60|ra)$/.test(e.id)) {
      put(g, cyl(0.07, 0.03, 0x22292f), 0, 0.015, 0); put(g, cyl(0.045, 0.012, 0x3a4650), 0, 0.036, 0);
      put(g, cyl(0.022, 0.014, col, { emissive: col, emissiveIntensity: .6 }), 0, 0.045, 0);
      const ring = new T.Mesh(new T.TorusGeometry(0.058, 0.005, 6, 28), new T.MeshBasicMaterial({ color: col })); ring.rotation.x = Math.PI / 2; ring.position.y = 0.032; g.add(ring);
    } else if (cont === 'syringe') {                           // syringe in a tungsten shield with a lead-glass window
      const barr = cyl(0.036, 0.22, 0x5a646c, { metalness: .8, roughness: .3 }); barr.rotation.z = Math.PI / 2; put(g, barr, 0, 0.04, 0);
      const win = box(0.12, 0.012, 0.05, 0x8fc4dc, { transparent: true, opacity: .55, roughness: .1 }); put(g, win, -0.02, 0.078, 0);
      const bd = cyl(0.037, 0.03, col, { emissive: col, emissiveIntensity: .4 }); bd.rotation.z = Math.PI / 2; put(g, bd, 0.08, 0.04, 0);
      put(g, cyl(0.014, 0.1, 0x9aa5ad), 0.17, 0.04, 0).rotation.z = Math.PI / 2; put(g, box(0.006, 0.05, 0.05, 0xdfe5e9), 0.22, 0.04, 0);
      put(g, box(0.05, 0.03, 0.09, 0x3a4650), -0.06, 0.012, 0);
    } else {                                                    // vial pig: lead body with seam bands, lid and handle
      const r = 0.075 + e.pb * 0.0028, h = 0.2;
      put(g, cyl(r, h, 0x6a737b, { metalness: .6, roughness: .4 }), 0, h / 2, 0);
      const base = cyl(r * 1.04, 0.025, 0x3a4047); put(g, base, 0, 0.0125, 0);
      const mid = cyl(r * 1.015, 0.012, 0x4b535a); put(g, mid, 0, h * 0.62, 0);
      const band = cyl(r * 1.02, 0.026, col, { emissive: col, emissiveIntensity: .35 }); put(g, band, 0, h * 0.4, 0);
      const lid = cyl(r * 0.92, 0.04, 0x7e8890, { metalness: .6 }); put(g, lid, 0, h + 0.02, 0);
      const hl = new T.Mesh(new T.TorusGeometry(0.03, 0.007, 8, 16, Math.PI), M(0x2b3238)); hl.position.set(0, h + 0.04, 0); put(g, hl, 0, h + 0.04, 0);
      const lab = new T.Mesh(new T.PlaneGeometry(0.06, 0.06), new T.MeshBasicMaterial({ map: signTex('', '') , transparent: true })); lab.position.set(0, h * 0.4, r * 1.02); g.add(lab);
    }
    const s = sprite(label(e), 0.5); s.position.y = e.pkg ? 0.62 : 0.4; g.add(s);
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
    const cpo = c.objs.cp, gmo = c.objs.gm, cpS = R.cp, gmS = R.gm;
    const ang = (-58 + Math.min(Math.max(cpS.needle, 0), 1.15) * 116) * Math.PI / 180; cpo.userData.needle.rotation.z = -ang;
    cpo.userData.shield.position.z = cpS.window === 'open' ? 0.3 : 0.17; cpo.userData.knob.rotation.y = cpS.mode === 'off' ? 0 : 0.6 + cpS.range * 0.5;
    const txt = gmS.on ? Math.round(gmS.cpm) + ' cpm' : 'OFF';
    if (gmo.userData.lcdTxt !== txt) { gmo.userData.lcdTxt = txt; const cn = gmo.userData.lcd.userData.c, g2 = cn.getContext('2d'); g2.fillStyle = '#10201a'; g2.fillRect(0, 0, 128, 48); g2.fillStyle = gmS.on ? '#7dff9a' : '#3a5a46'; g2.font = 'bold 26px monospace'; g2.textAlign = 'center'; g2.fillText(txt, 64, 33); gmo.userData.lcd.needsUpdate = true; }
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
    const clampPlan = (x, y) => { x = Math.max(0.1, Math.min(6.3, x)); y = Math.max(0.65, Math.min(3.5, y)); if (y > 1.7 && y < 1.95) y = y < 1.825 ? 1.7 : 1.95; return [x, y]; };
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
    project(key) { const o = ctx && ctx.objs[key]; if (!o) return null; const v = o.position.clone(); v.y += key === 'cp' ? 0.17 : 0.06; v.project(ctx.cam); const r = ctx.canvas.getBoundingClientRect(); return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height]; }
  };
})(window);
