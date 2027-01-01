(function (global) {
  'use strict';
  var THREE = global.THREE;
  if (!THREE) return;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smoothstep(a, b, x) {
    var t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function makeCarapaceTexture() {
    var seed = 987654321;
    function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
    var c = document.createElement('canvas');
    c.width = 1024; c.height = 512;
    var ctx = c.getContext('2d');
    // Dark olive-brown base (underwater lighting brightens it)
    var grad = ctx.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0, '#4d4a2e'); grad.addColorStop(0.5, '#5c5736'); grad.addColorStop(1, '#45422a');
    ctx.fillStyle = grad; ctx.fillRect(0, 0, 1024, 512);
    // Continuous mottling: many overlapping irregular blotches, no isolated stamps
    for (var i = 0; i < 2600; i++) {
      var x = rnd() * 1024, y = rnd() * 512, r = 3 + rnd() * 22;
      var tones = ['rgba(62,58,32,0.20)', 'rgba(88,82,48,0.18)', 'rgba(105,88,52,0.14)', 'rgba(48,52,34,0.20)', 'rgba(120,105,62,0.10)'];
      ctx.fillStyle = tones[(rnd() * tones.length) | 0];
      ctx.beginPath();
      for (var k = 0; k < 7; k++) {
        var a = k / 7 * Math.PI * 2, rr = r * (0.65 + rnd() * 0.55);
        var px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr * 0.7;
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath(); ctx.fill();
    }
    // Irregular polygonal scute: jittered vertices, shared-edge look via dark seam + inner shading
    function scute(cx, cy, rx, ry, fill, rot) {
      ctx.beginPath();
      var n = 6 + ((rnd() * 3) | 0);
      for (var k = 0; k < n; k++) {
        var a = rot + k / n * Math.PI * 2;
        var rr = 1 + (rnd() - 0.5) * 0.22;
        var px = cx + Math.cos(a) * rx * rr, py = cy + Math.sin(a) * ry * rr;
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = fill; ctx.fill();
      ctx.strokeStyle = 'rgba(28,26,14,0.85)'; ctx.lineWidth = 3; ctx.stroke();
      ctx.beginPath(); ctx.ellipse(cx, cy, rx * 0.62, ry * 0.62, rot, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,250,210,0.07)'; ctx.fill();
      ctx.beginPath(); ctx.ellipse(cx + rx * 0.18, cy + ry * 0.2, rx * 0.4, ry * 0.38, rot, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(20,18,8,0.12)'; ctx.fill();
    }
    // Sphere UV: u wraps around (x), v over dome. Central vertebral row runs along u centre band.
    // 5 vertebral scutes across the length (u), 4 lateral per side (offset in v), marginals at v edges.
    var shades = ['#5f5a38', '#57522f', '#66613c', '#4f4b2c', '#5d5836'];
    for (var v = 0; v < 5; v++) {
      var cx = 110 + v * 201;
      scute(cx, 256, 92, 78, shades[v % shades.length], rnd() * 0.4);
    }
    for (var s = -1; s <= 1; s += 2) {
      for (var l = 0; l < 4; l++) {
        var lx = 155 + l * 238 + (s > 0 ? 40 : -40);
        scute(lx, 256 + s * 118, 88, 62, shades[(l + (s > 0 ? 1 : 3)) % shades.length], rnd() * 0.5);
      }
    }
    // Marginal scutes: continuous band along top/bottom edges (rim)
    for (var m = 0; m < 12; m++) {
      var mx = 42 + m * 84;
      scute(mx, 28, 40, 26, '#4a462c', 0);
      scute(mx + 42, 484, 40, 26, '#454126', 0);
    }
    ctx.strokeStyle = 'rgba(30,28,14,0.9)'; ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 1016, 504);
    var tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.ClampToEdgeWrapping; tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = 4;
    if (THREE.SRGBColorSpace !== undefined && tex.colorSpace !== undefined) tex.colorSpace = THREE.SRGBColorSpace;
    else if (THREE.sRGBEncoding !== undefined) tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  function makeSkinTexture() {
    var seed = 424242;
    function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
    var c = document.createElement('canvas');
    c.width = 512; c.height = 256;
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#6b7260'; ctx.fillRect(0, 0, 512, 256);
    for (var i = 0; i < 1400; i++) {
      var x = rnd() * 512, y = rnd() * 256, r = 2 + rnd() * 10;
      ctx.fillStyle = (rnd() < 0.5 ? 'rgba(96,102,86,0.18)' : 'rgba(118,112,92,0.14)');
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    // Irregular polygon scales with pale seams
    for (var gy = 0; gy < 8; gy++) {
      for (var gx = 0; gx < 16; gx++) {
        var cx = gx * 32 + (gy % 2 ? 16 : 0) + (rnd() - 0.5) * 6;
        var cy = gy * 32 + (rnd() - 0.5) * 6;
        ctx.beginPath();
        for (var k = 0; k < 5; k++) {
          var a = k / 5 * Math.PI * 2 + rnd() * 0.3;
          var px = cx + Math.cos(a) * (13 + rnd() * 4), py = cy + Math.sin(a) * (11 + rnd() * 3);
          if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle = (rnd() < 0.5 ? '#6f7663' : '#626a57'); ctx.fill();
        ctx.strokeStyle = 'rgba(210,205,175,0.18)'; ctx.lineWidth = 1.0; ctx.stroke();
      }
    }
    var tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    if (THREE.SRGBColorSpace !== undefined && tex.colorSpace !== undefined) tex.colorSpace = THREE.SRGBColorSpace;
    else if (THREE.sRGBEncoding !== undefined) tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  function taperRear(geo, maxX) {
    var pos = geo.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (x < 0) {
        var t = clamp(-x / maxX, 0, 1);
        var s = lerp(1, 0.62, t * t); // teardrop: tapered rear, rounded shoulders
        pos.setXYZ(i, x, y * lerp(1, 0.78, t), z * s);
      }
    }
    geo.computeVertexNormals();
    return geo;
  }

  function taperGeometry(geo, axis, taper) {
    var pos = geo.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      var v = axis === 0 ? x : (axis === 1 ? y : z);
      var t = (v + 1) * 0.5; // 0..1
      var s = lerp(taper, 1, t);
      pos.setXYZ(i, axis === 0 ? x : x * s, axis === 1 ? y : y * s, axis === 2 ? z : z * s);
    }
    geo.computeVertexNormals();
    return geo;
  }

  function makeFlipperGeo(len, wid, thick, side) {
    side = side || 1;
    var g = new THREE.SphereGeometry(1, 14, 8);
    g.scale(len * 0.5, thick * 0.5, wid * 0.5);
    // Hydrofoil: tip (+X local) tapers, flattens, curves up and sweeps aft.
    // Sweep sign follows side so both tips sweep toward -X in world space
    // after the caller's mirrored rotation.y.
    var pos = g.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      var t = clamp((x / (len * 0.5) + 1) * 0.5, 0, 1); // 0 base, 1 tip
      var chord = lerp(1, 0.42, Math.pow(t, 1.4));
      var flat = lerp(1, 0.30, Math.pow(t, 1.2));
      pos.setY(i, y * flat + Math.pow(t, 2.2) * thick * 1.1);
      pos.setZ(i, z * chord + side * Math.pow(t, 2) * wid * 0.22);
    }
    g.computeVertexNormals();
    return g;
  }

  function buildTurtle() {
    var group = new THREE.Group();
    group.name = 'seaTurtle';

    var shellMat = new THREE.MeshStandardMaterial({
      map: makeCarapaceTexture(), color: 0xffffff, roughness: 0.9
    });
    var skinMat = new THREE.MeshStandardMaterial({ map: makeSkinTexture(), color: 0xecece2, roughness: 0.95 });
    var bellyMat = new THREE.MeshStandardMaterial({ color: 0x8a8065, roughness: 0.95 });
    var darkMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.6 });

    // Carapace: domed, length ~0.80, width ~0.55, height ~0.22
    var shellGeo = new THREE.SphereGeometry(0.5, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55);
    shellGeo.scale(0.82, 0.46, 0.56); // radius .5 -> 0.41 x, 0.23 y, 0.28 z
    taperRear(shellGeo, 0.41);
    // Top-project dorsal UVs from scaled X/Z so the five central scutes
    // run along X and flank rows follow Z, over the whole dome.
    if (shellGeo.attributes.uv) {
      var sp = shellGeo.attributes.position, suv = shellGeo.attributes.uv;
      for (var si = 0; si < sp.count; si++) {
        suv.setXY(si, clamp(0.5 + sp.getX(si) / 0.82, 0, 1), clamp(0.5 + sp.getZ(si) / 0.56, 0, 1));
      }
    }
    var shell = new THREE.Mesh(shellGeo, shellMat);
    shell.position.y = 0.02;
    group.add(shell);

    // Plastron (paler belly)
    var bellyGeo = new THREE.SphereGeometry(0.5, 16, 8, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55);
    bellyGeo.scale(0.78, 0.30, 0.52);
    taperRear(bellyGeo, 0.39);
    var belly = new THREE.Mesh(bellyGeo, bellyMat);
    belly.position.y = -0.03;
    group.add(belly);

    // Neck: rounded tapered ellipsoid, narrow end toward +X (head).
    // Positive scale and vertex taper preserve triangle winding.
    var neckGeo = new THREE.SphereGeometry(1, 12, 8);
    var np = neckGeo.attributes.position;
    for (var ni = 0; ni < np.count; ni++) {
      var ns = lerp(1, 0.55, (np.getX(ni) + 1) * 0.5);
      np.setXYZ(ni, np.getX(ni), np.getY(ni) * ns, np.getZ(ni) * ns);
    }
    neckGeo.computeVertexNormals();
    neckGeo.scale(0.09, 0.055, 0.055);
    neckGeo.rotateZ(0.25);
    var neck = new THREE.Mesh(neckGeo, skinMat);
    neck.position.set(0.43, 0.03, 0);
    group.add(neck);

    // Head: small tapered ellipsoid (not a pointed cone), local +X nose
    var headGeo = new THREE.SphereGeometry(0.055, 14, 10);
    taperGeometry(headGeo, 0, 0.55);
    var head = new THREE.Mesh(headGeo, skinMat);
    head.position.set(0.55, 0.07, 0);
    head.scale.set(1.6, 0.75, 0.85);
    group.add(head);

    // Eyes (tiny black) - children of head so they follow head/neck motion
    var eyeGeo = new THREE.SphereGeometry(0.011, 8, 6);
    var eyeL = new THREE.Mesh(eyeGeo, darkMat); eyeL.position.set(0.00625, 0.0267, 0.0447);
    var eyeR = new THREE.Mesh(eyeGeo, darkMat); eyeR.position.set(0.00625, 0.0267, -0.0447);
    head.add(eyeL); head.add(eyeR);

    // Tail: slight
    var tailGeo = new THREE.ConeGeometry(0.03, 0.14, 8);
    tailGeo.rotateZ(Math.PI / 2);
    var tail = new THREE.Mesh(tailGeo, skinMat);
    tail.position.set(-0.46, -0.02, 0);
    group.add(tail);

    // Flippers: pivots at shoulder/hip
    function makeFlipper(len, wid, thick, side, front) {
      var pivot = new THREE.Group();
      pivot.position.set(front ? 0.28 : -0.30, -0.02, side * 0.24);
      var geo = makeFlipperGeo(len, wid, thick, side);
      var mesh = new THREE.Mesh(geo, skinMat);
      // +X rotated by +Y goes to -Z, so use -side to point tip toward side*Z
      mesh.rotation.y = -side * Math.PI / 2;
      // Sweep front limbs aft slightly (tip toward -X) without crossing shell
      pivot.rotation.y = -side * 0.18;
      // Offset so base at pivot
      mesh.position.x = 0; // geometry centered; shift along outward dir via pivot child offset
      // Use a holder offset: move mesh along its local X by len*0.35
      mesh.translateX(len * 0.32);
      pivot.add(mesh);
      group.add(pivot);
      return pivot;
    }
    var flippers = {
      frontL: makeFlipper(0.42, 0.16, 0.035, 1, true),
      frontR: makeFlipper(0.42, 0.16, 0.035, -1, true),
      rearL: makeFlipper(0.26, 0.11, 0.03, 1, false),
      rearR: makeFlipper(0.26, 0.11, 0.03, -1, false)
    };
    // Store side for banking logic
    flippers.frontL.userData.side = 1; flippers.frontR.userData.side = -1;
    flippers.rearL.userData.side = 1; flippers.rearR.userData.side = -1;

    return { group: group, shell: shell, head: head, neck: neck, flippers: flippers };
  }

  function makeWingGeo(span, chord, tipChord) {
    // Tapered wing in XZ plane, root at origin, tip at +X, chord along Z
    // Proper triangulation: root leading, root trailing, mid leading, mid trailing, tip leading, tip trailing
    var verts = new Float32Array([
      0, 0, chord * 0.5,        // 0 root leading
      0, 0, -chord * 0.5,       // 1 root trailing
      span * 0.55, 0, chord * 0.32, // 2 mid leading
      span * 0.55, 0, -chord * 0.32, // 3 mid trailing
      span, 0, tipChord * 0.5,  // 4 tip leading
      span, 0, -tipChord * 0.5  // 5 tip trailing
    ]);
    var idx = [0, 2, 1, 1, 2, 3, 2, 4, 3, 3, 4, 5];
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  function buildBird(phase) {
    var group = new THREE.Group();
    var bodyMat = new THREE.MeshStandardMaterial({ color: 0xe8e8e6, roughness: 0.9 });
    var wingMat = new THREE.MeshStandardMaterial({ color: 0xd8d8d4, roughness: 0.9, side: THREE.DoubleSide });
    var darkMat = new THREE.MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.9 });

    // Slender body along +X (forward)
    var bodyGeo = new THREE.ConeGeometry(0.045, 0.42, 8);
    bodyGeo.rotateZ(-Math.PI / 2);
    var body = new THREE.Mesh(bodyGeo, bodyMat);
    group.add(body);
    // Tail: forked - two small flattened triangles
    var tailGeo = new THREE.BufferGeometry();
    var tv = new Float32Array([
      -0.20, 0, 0.02, -0.34, 0, 0.07, -0.34, 0, -0.07,
      -0.20, 0, -0.02, -0.34, 0, -0.07, -0.34, 0, 0.07
    ]);
    // Simpler fork: two quads via triangles
    tailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
      -0.19, 0, 0.015, -0.36, 0, 0.09, -0.36, 0, 0.03,
      -0.19, 0, -0.015, -0.36, 0, -0.03, -0.36, 0, -0.09
    ]), 3));
    tailGeo.computeVertexNormals();
    var tail = new THREE.Mesh(tailGeo, bodyMat);
    group.add(tail);
    // Beak
    var beakGeo = new THREE.ConeGeometry(0.012, 0.09, 6);
    beakGeo.rotateZ(-Math.PI / 2);
    var beak = new THREE.Mesh(beakGeo, new THREE.MeshStandardMaterial({ color: 0x222222 }));
    beak.position.set(0.25, 0, 0);
    group.add(beak);

    var span = 0.42; // half-span -> total ~0.84-0.95 with body
    var wingGeoL = makeWingGeo(span, 0.14, 0.035);
    var wingGeoR = makeWingGeo(span, 0.14, 0.035);
    // Dark terminal tips: small tip meshes
    var tipGeo = new THREE.BufferGeometry();
    tipGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
      span * 0.82, 0, 0.028, span, 0, 0.017, span, 0, -0.017,
      span * 0.82, 0, -0.028, span, 0, -0.017, span * 0.82, 0, 0.028
    ]), 3));
    tipGeo.computeVertexNormals();

    var pivotL = new THREE.Group(); pivotL.position.set(0.02, 0.02, 0.02);
    var wingL = new THREE.Mesh(wingGeoL, wingMat); wingL.rotation.y = -Math.PI / 2; // +X span -> +Z
    pivotL.add(wingL);
    var tipL = new THREE.Mesh(tipGeo, darkMat); tipL.rotation.y = -Math.PI / 2; pivotL.add(tipL);
    group.add(pivotL);

    var pivotR = new THREE.Group(); pivotR.position.set(0.02, 0.02, -0.02);
    var wingR = new THREE.Mesh(wingGeoR, wingMat); wingR.rotation.y = Math.PI / 2; // +X span -> -Z
    pivotR.add(wingR);
    var tipR = new THREE.Mesh(tipGeo, darkMat); tipR.rotation.y = Math.PI / 2; pivotR.add(tipR);
    group.add(pivotR);

    group.userData.phase = phase;
    return { group: group, pivotL: pivotL, pivotR: pivotR };
  }

  function create(scene, terrain) {
    var hasTerrain = !!(terrain && typeof terrain.heightAt === 'function');
    var group = new THREE.Group();
    group.name = 'LFCoastWildlife';

    var turtle = buildTurtle();
    group.add(turtle.group);

    var birds = [];
    for (var i = 0; i < 3; i++) {
      var b = buildBird(i * 2.1 + 0.7);
      group.add(b.group);
      birds.push(b);
    }

    if (scene && !group.parent) scene.add(group);

    // --- Deterministic safe ellipse path ---
    var path = { cx: 28, cz: 7, rx: 7, rz: 5, speed: 0.28, s: 0 };
    function depthAt(x, z) {
      if (!hasTerrain) return 3;
      try { return -terrain.heightAt(x, z); } catch (e) { return 3; }
    }
    function reefBlocked(x, z) {
      if (terrain && typeof terrain.reefAt === 'function') {
        try { return Number(terrain.reefAt(x, z)) >= 0.45; } catch (e) { return false; }
      }
      return false;
    }
    function shoreOk(x, z) {
      if (terrain && typeof terrain.shoreX === 'function') {
        try { return x > terrain.shoreX(z) + 0.8; } catch (e) { return true; }
      }
      return true;
    }
    function scorePath(cx, cz, rx, rz) {
      var minD = 1e9, bad = 0;
      for (var k = 0; k < 32; k++) {
        var a = k / 32 * Math.PI * 2;
        var x = cx + Math.cos(a) * rx, z = cz + Math.sin(a) * rz;
        var d = depthAt(x, z);
        if (d < minD) minD = d;
        if (d < 1.5 || reefBlocked(x, z) || !shoreOk(x, z)) bad++;
      }
      return { minD: minD, bad: bad };
    }
    // --- Stage 9: one-time coral-envelope check against actual reef geometry ---
    // Conservative sampled envelope only (instance AABBs, not exact triangle
    // collision); true geometry QA should follow. No per-frame scanning.
    var coralBoxes = [];
    if (scene && scene.children) {
      try { scene.updateMatrixWorld(true); } catch (e) {}
      for (var mi = 0; mi < scene.children.length; mi++) {
        var m = scene.children[mi];
        if (!m || !m.isInstancedMesh || !m.geometry || !m.instanceMatrix) continue;
        var mat = m.material;
        var src = mat && mat.map && mat.map.image && mat.map.image.src ? String(mat.map.image.src) : '';
        if (!/^LFCoastCoral-/.test(m.name || '') && src.slice(-'rock_ground_02/diff.jpg'.length) !== 'rock_ground_02/diff.jpg') continue;
        try {
          if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
          var baseBox = m.geometry.boundingBox;
          var _mm = new THREE.Matrix4(), _ib = new THREE.Box3();
          for (var ii = 0; ii < m.count; ii++) {
            m.getMatrixAt(ii, _mm);
            _mm.premultiply(m.matrixWorld);
            _ib.copy(baseBox).applyMatrix4(_mm);
            // Turtle stays y >= -1.55; keep boxes whose top is near/above that.
            if (_ib.max.y >= -1.65) coralBoxes.push({ minX: _ib.min.x, maxX: _ib.max.x, minZ: _ib.min.z, maxZ: _ib.max.z, maxY: _ib.max.y });
          }
        } catch (e) {}
      }
    }
    // Spatial grid (xz) of coral rectangles, cell 2 m.
    var coralGrid = {}, CELL = 2;
    for (var bi = 0; bi < coralBoxes.length; bi++) {
      var b = coralBoxes[bi];
      for (var gx = Math.floor(b.minX / CELL); gx <= Math.floor(b.maxX / CELL); gx++)
        for (var gz = Math.floor(b.minZ / CELL); gz <= Math.floor(b.maxZ / CELL); gz++) {
          var key = gx + ',' + gz;
          (coralGrid[key] || (coralGrid[key] = [])).push(b);
        }
    }
    function pointRectDist(x, z, r) {
      var dx = x < r.minX ? r.minX - x : (x > r.maxX ? x - r.maxX : 0);
      var dz = z < r.minZ ? r.minZ - z : (z > r.maxZ ? z - r.maxZ : 0);
      return Math.hypot(dx, dz);
    }
    function coralSafe(cx, cz, rx, rz) {
      if (!coralBoxes.length) return true;
      var N = 128, arcBound = Math.max(rx, rz) * Math.PI / N;
      for (var k = 0; k < N; k++) {
        var a = k / N * Math.PI * 2;
        var x = cx + Math.cos(a) * rx, z = cz + Math.sin(a) * rz;
        // Maximum arc length to nearest sample, including wraparound.
        var thr = 1.1 + arcBound;
        for (var gx = Math.floor((x - thr) / CELL); gx <= Math.floor((x + thr) / CELL); gx++)
          for (var gz = Math.floor((z - thr) / CELL); gz <= Math.floor((z + thr) / CELL); gz++) {
            var cell = coralGrid[gx + ',' + gz];
            if (!cell) continue;
            for (var j = 0; j < cell.length; j++)
              if (pointRectDist(x, z, cell[j]) < thr) return false;
          }
      }
      return true;
    }
    function ellipseViable(c) {
      var sc = scorePath(c[0], c[1], c[2], c[3]);
      return sc.bad === 0 && sc.minD > 1.9 && coralSafe(c[0], c[1], c[2], c[3]);
    }
    var candidates = [
      [28, 7, 7, 5], [27, 5, 6.5, 4.5], [30, 8, 7, 5], [25, 7, 6, 4.5],
      [28, 0, 7, 4], [29, 6, 6, 4], [26, 8, 6.5, 4.5], [31, 5, 6, 4],
      [27, 7, 5.5, 4], [28, 7, 5, 3.5],
      [35, 7, 7, 5], [36, 5, 8, 5], [34, 0, 7, 4], [38, 7, 6, 4.5],
      [33, 8, 6, 4], [40, 5, 7, 5], [32, 3, 5.5, 3.5], [37, 9, 5, 3.5]
    ];
    var best = null;
    for (var ci = 0; ci < candidates.length; ci++) {
      if (ellipseViable(candidates[ci])) { best = candidates[ci]; break; }
    }
    if (!best) {
      // Bounded deterministic search, nearest the previous viewpoint (35,0) first.
      var extra = [];
      for (var ex = 30; ex <= 65; ex += 5)
        for (var ez = -25; ez <= 30; ez += 5)
          [[7, 5], [5, 3.5], [4, 3]].forEach(function (r) { extra.push([ex, ez, r[0], r[1]]); });
      extra.sort(function (a, b) {
        return (Math.hypot(a[0] - 35, a[1]) - Math.hypot(b[0] - 35, b[1])) || (b[2] - a[2]);
      });
      for (var ei = 0; ei < extra.length; ei++) {
        if (ellipseViable(extra[ei])) { best = extra[ei]; break; }
      }
    }
    if (!best) {
      // Fallback: farther offshore, deep and coral-safe; validate, never blind.
      for (var fx = 65; fx <= 110 && !best; fx += 5)
        for (var fz = -20; fz <= 20 && !best; fz += 10)
          if (ellipseViable([fx, fz, 5, 3.5])) best = [fx, fz, 5, 3.5];
    }
    if (best) { path.cx = best[0]; path.cz = best[1]; path.rx = best[2]; path.rz = best[3]; }
    turtle.group.userData.path = { cx: path.cx, cz: path.cz, rx: path.rx, rz: path.rz, coralBoxes: coralBoxes.length, coralSafe: coralSafe(path.cx, path.cz, path.rx, path.rz), samples: 128, margin: 1.1 };
    // Approximate perimeter for speed->angle conversion
    var perimeter = Math.PI * (3 * (path.rx + path.rz) - Math.sqrt((3 * path.rx + path.rz) * (path.rx + 3 * path.rz)));

    var dry = false;
    var tmpV = new THREE.Vector3();
    var prevPos = new THREE.Vector3(path.cx + path.rx, -0.55, path.cz);
    turtle.group.position.copy(prevPos);

    // Bird path params (deterministic, offshore, 30-60m span)
    var birdParams = [
      { cx: 30, cz: -35, rx: 23, rz: 14, y: 8, speed: 4.2, phase: 0.0, dir: 1 },
      { cx: 28, cz: -45, rx: 20, rz: 12, y: 10.5, speed: 5.0, phase: 2.1, dir: -1 },
      { cx: 32, cz: -25, rx: 18, rz: 10, y: 6.5, speed: 3.6, phase: 4.2, dir: 1 }
    ];

    function update(t) {
      if (typeof t !== 'number' || !isFinite(t)) t = 0;
      // 32s deterministic cycle: 0-4 stroke, 4-9 glide, 9-13 stroke, 13-18 rise,
      // 18-21 breath, 21-26 dive, 26-32 glide. Analytic in t, circularly continuous.
      function waveHeight(wx, wz, wt) {
        var shoreX = -14.0 + 4.0 * Math.sin(wz * 0.035) + 1.8 * Math.sin(wz * 0.067 + 1.0);
        var damp = smoothstep(-2.0, 28.0, wx - shoreX), damp2 = 0.25 + 0.75 * damp;
        var d1x = 0.85, d1z = 0.30, l1 = Math.hypot(d1x, d1z); d1x /= l1; d1z /= l1;
        var d2x = 0.55, d2z = -0.83, l2 = Math.hypot(d2x, d2z); d2x /= l2; d2z /= l2;
        var d3x = -0.92, d3z = 0.39, l3 = Math.hypot(d3x, d3z); d3x /= l3; d3z /= l3;
        var d4x = 0.30, d4z = 0.95, l4 = Math.hypot(d4x, d4z); d4x /= l4; d4z /= l4;
        var y = 0.11 * damp2 * Math.sin((d1x * wx + d1z * wz) * (6.28318530718 / 38.0) + wt * 0.55)
              + 0.065 * damp2 * Math.sin((d2x * wx + d2z * wz) * (6.28318530718 / 19.0) + wt * 0.85)
              + 0.035 * damp2 * Math.sin((d3x * wx + d3z * wz) * (6.28318530718 / 8.5) + wt * 1.35)
              + 0.018 * damp2 * Math.sin((d4x * wx + d4z * wz) * (6.28318530718 / 4.2) + wt * 1.9);
        return damp < 1 ? (1 - damp) * clamp(y, -0.08, 0.08) + damp * y : y;
      }
      function keyAt(keys, ph) { // keys: [time, value] sorted, last time 32 wraps to first
        for (var i = 0; i < keys.length - 1; i++) {
          if (ph >= keys[i][0] && ph <= keys[i + 1][0]) {
            var u = smoothstep(keys[i][0], keys[i + 1][0], ph);
            return lerp(keys[i][1], keys[i + 1][1], u);
          }
        }
        return keys[0][1];
      }
      var phase = ((t % 32) + 32) % 32;
      // Speed modulation: integral of (1 + 0.25*sin(0.35t)) -> bounded, derivative > 0, never reverses.
      var ang = (t * path.speed / perimeter) * Math.PI * 2
              + 0.25 * (1 - Math.cos(t * 0.35)) / 0.35 * (path.speed / perimeter) * Math.PI * 2;
      var x = path.cx + Math.cos(ang) * path.rx;
      var z = path.cz + Math.sin(ang) * path.rz;
      var dx = -Math.sin(ang) * path.rx, dz = Math.cos(ang) * path.rz;
      var heading = Math.atan2(dz, dx);
      var fx = Math.cos(heading), fz = Math.sin(heading);
      var surfaceY = waveHeight(x, z, t);
      var noseX = x + fx * 0.63, noseZ = z + fz * 0.63;
      var noseSurfaceY = waveHeight(noseX, noseZ, t);
      // Pitch keyframes (rad): cruise 0, rise +0.22, breath ~0, dive -0.20.
      var pitch = keyAt([[0, 0], [4, 0], [9, 0], [13, 0], [18, 0.22], [21, 0.02], [26, -0.20], [32, 0]], phase);
      // Surface blend: 0 submerged (y=-0.65), 1 near-surface (surfaceY-0.08, shell mostly wet).
      var surfBlend = keyAt([[0, 0], [4, 0], [9, 0], [13, 0], [18, 1], [21, 1], [26, 0], [32, 0]], phase);
      var y = lerp(-0.65, surfaceY - 0.08, surfBlend);
      // Breath weight: full only inside 18-21, tapered at edges.
      var breathW = smoothstep(18, 18.7, phase) * (1 - smoothstep(20.3, 21, phase));
      // Head pitch: near-horizontal body, nose lifted during breath.
      var headPitch = breathW * 0.28 + Math.sin(t * 0.9) * 0.04 * (1 - breathW);
      var noseY;
      // Minimum 0.75 m centre bed clearance: raise if terrain is shallow (path already screened).
      if (hasTerrain) { try { var bedY = terrain.heightAt(x, z); if (y - bedY < 0.75) y = bedY + 0.75; } catch (e) {} }
      turtle.group.position.set(x, y, z);
      turtle.group.rotation.order = 'YXZ';
      turtle.group.rotation.y = -heading;
      turtle.group.rotation.z = pitch;
      turtle.group.rotation.x = Math.sin(t * 0.5 + 1) * 0.03 + Math.sin(t * 0.23) * 0.015;
      // Flippers: paired, asymmetric stroke (fast downstroke, relaxed recovery), tapered at edges.
      var strokeEnvelope = 0;
      [[0,4],[9,13],[13,18],[21,26]].forEach(function (r) {
        strokeEnvelope = Math.max(strokeEnvelope, smoothstep(r[0],r[0]+0.7,phase)*(1-smoothstep(r[1]-0.7,r[1],phase)));
      });
      var beat = ((t / 2.35) % 1 + 1) % 1;
      var sweep = beat < 0.40 ? lerp(-0.45,0.64,smoothstep(0,0.40,beat)) : lerp(0.64,-0.45,smoothstep(0.40,1,beat));
      var frontAngle = lerp(0.08+0.012*Math.sin(t*.6),sweep,strokeEnvelope);
      var rearAngle = 0.045*Math.sin(t*0.8+0.7)*(0.25+0.75*strokeEnvelope);
      turtle.flippers.frontL.rotation.x = frontAngle;
      turtle.flippers.frontR.rotation.x = -frontAngle;
      turtle.flippers.rearL.rotation.x = rearAngle;
      turtle.flippers.rearR.rotation.x = -rearAngle;
      turtle.flippers.frontL.rotation.y = Math.sin(t * 1.1) * 0.05 * (1 - surfBlend * 0.5);
      turtle.flippers.frontR.rotation.y = -Math.sin(t * 1.1) * 0.05 * (1 - surfBlend * 0.5);
      // Neck / head (eyes are children of head, so they follow).
      turtle.head.position.set(0.55, 0.07 + Math.sin(t * 0.9) * 0.012 * (1 - breathW), 0);
      turtle.head.rotation.z = headPitch;
      turtle.head.rotation.y = Math.sin(t * 0.45) * 0.12 * (1 - breathW);
      turtle.neck.rotation.z = Math.sin(t * 0.9) * 0.05 * (1 - breathW) + breathW * 0.18;
      // Measure actual transformed nose, then gently bring only its tip above the local wave.
      turtle.group.updateMatrixWorld(true);
      var nose = turtle.head.localToWorld(new THREE.Vector3(0.054,0,0));
      noseSurfaceY = waveHeight(nose.x,nose.z,t);
      if (breathW > 0) turtle.group.position.y += breathW * clamp(noseSurfaceY+0.05-nose.y,-0.22,0.22);
      turtle.group.updateMatrixWorld(true);
      nose = turtle.head.localToWorld(new THREE.Vector3(0.054,0,0));
      noseY = nose.y; noseSurfaceY = waveHeight(nose.x,nose.z,t);
      turtle.group.userData.phase = phase < 4 || (phase>=9 && phase<13) ? 'stroke' : phase<13 ? 'glide' : phase<18 ? 'rise' : phase<21 ? 'breath' : phase<26 ? 'dive' : 'glide';
      turtle.group.userData.time = phase;
      turtle.group.userData.pitch = pitch;
      turtle.group.userData.frontAngle = frontAngle;
      turtle.group.userData.surfaceY = surfaceY;
      turtle.group.userData.noseY = noseY;
      turtle.group.userData.noseSurfaceY = noseSurfaceY;
      turtle.group.userData.bodyDepth = surfaceY - turtle.group.position.y;

      // Birds
      for (var i = 0; i < birds.length; i++) {
        var p = birdParams[i];
        var a = p.phase + t * (p.speed / Math.max(1, p.rx)) * p.dir;
        var bx = p.cx + Math.cos(a) * p.rx;
        var bz = p.cz + Math.sin(a) * p.rz;
        var by = p.y + Math.sin(t * 0.8 + p.phase) * 0.6;
        by = clamp(by, 5, 12);
        var bdx = -Math.sin(a) * p.rx * p.dir, bdz = Math.cos(a) * p.rz * p.dir;
        var bg = birds[i].group;
        bg.position.set(bx, by, bz);
        bg.rotation.y = -Math.atan2(bdz, bdx);
        bg.rotation.z = Math.sin(t * 0.7 + p.phase) * 0.06;
        // Flap / glide: occasional glide via slow gate
        var gate = Math.sin(t * 0.5 + p.phase * 2);
        var flapAmp = gate > 0.35 ? 0.15 : 0.85;
        var flap = Math.sin(t * 6 + p.phase) * flapAmp;
        birds[i].pivotL.rotation.x = flap;
        birds[i].pivotR.rotation.x = -flap;
      }
    }

    function setDry(d) {
      dry = !!d;
      turtle.group.visible = !dry;
    }

    function snapshot() {
      var tp = turtle.group.position;
      var bed = hasTerrain ? terrain.heightAt(tp.x, tp.z) : -3;
      var clearance = tp.y - bed; // belly approx at y-0.05, still >0.45 if y-bed>0.5
      var birdPos = [];
      for (var i = 0; i < birds.length; i++) {
        var p = birds[i].group.position;
        birdPos.push({ x: p.x, y: p.y, z: p.z, finite: isFinite(p.x) && isFinite(p.y) && isFinite(p.z) });
      }
      return {
        turtle: Object.assign({ x: tp.x, y: tp.y, z: tp.z, visible: turtle.group.visible, dry: dry, finite: isFinite(tp.x) && isFinite(tp.y) && isFinite(tp.z) }, turtle.group.userData),
        birds: birdPos,
        counts: { turtles: 1, birds: birds.length, total: 1 + birds.length },
        clearance: clearance,
        bellyClearance: clearance - 0.05,
        depth: hasTerrain ? -bed : 3,
        path: { cx: path.cx, cz: path.cz, rx: path.rx, rz: path.rz, speed: path.speed },
        valid: isFinite(tp.x) && isFinite(tp.y) && isFinite(tp.z) && clearance > 0.45 && birdPos.every(function (b) { return b.finite; })
      };
    }

    return { group: group, turtles: [turtle.group], birds: birds.map(function (b) { return b.group; }), update: update, setDry: setDry, snapshot: snapshot };
  }

  global.LFCoast = global.LFCoast || {};
  global.LFCoast.wildlife = { create: create };
})(typeof window !== 'undefined' ? window : globalThis);
