(function () {
  'use strict';

  var LFCoast = window.LFCoast = window.LFCoast || {};

  // Deterministic RNG (mulberry32)
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hash2(x, z, seed) {
    var h = Math.sin(x * 127.1 + z * 311.7 + seed * 0.731) * 43758.5453123;
    return h - Math.floor(h);
  }

  // Cheap deterministic 3D-ish value noise for vertex deformation
  function vnoise(x, y, z, seed) {
    var xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    var xf = x - xi, yf = y - yi, zf = z - zi;
    var u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
    function h(i, j, k) { return hash2(i * 17.13 + j * 7.7 + seed, k * 13.37 + i * 3.1, seed); }
    var x1 = h(xi, yi, zi) * (1 - u) + h(xi + 1, yi, zi) * u;
    var x2 = h(xi, yi, zi + 1) * (1 - u) + h(xi + 1, yi, zi + 1) * u;
    var y1 = x1 * (1 - v) + (h(xi, yi + 1, zi) * (1 - u) + h(xi + 1, yi + 1, zi) * u) * v;
    var y2 = x2 * (1 - v) + (h(xi, yi + 1, zi + 1) * (1 - u) + h(xi + 1, yi + 1, zi + 1) * u) * v;
    return y1 * (1 - w) + y2 * w;
  }

  function makeCoralTexture(THREE, seed) {
    // Shared procedural stochastic grayscale texture: fine pebbly coral,
    // small dark crevices and mottling. Used as map + bumpMap (r128).
    var S = 256;
    var canvas = document.createElement('canvas');
    canvas.width = S; canvas.height = S;
    var ctx = canvas.getContext('2d');
    var img = ctx.createImageData(S, S);
    var rng = mulberry32((seed ^ 0x51ED) >>> 0);
    // Pre-scatter pebble centres for a craggy, non-uniform grain
    var pebbles = [];
    for (var p = 0; p < 520; p++) pebbles.push({ x: rng() * S, y: rng() * S, r: 1.5 + rng() * 4.5, v: rng() });
    for (var y = 0; y < S; y++) {
      for (var x = 0; x < S; x++) {
        var base = vnoise(x * 0.055, y * 0.055, 0, seed + 101) * 0.55
                 + vnoise(x * 0.16, y * 0.16, 1, seed + 202) * 0.30
                 + vnoise(x * 0.45, y * 0.45, 2, seed + 303) * 0.15;
        var g = 118 + (base - 0.5) * 110; // mid-gray, mottled
        // Pebble shading: bright rim / dark underside gives fine relief
        var best = 1e9, bv = 0.5;
        for (var q = 0; q < pebbles.length; q++) {
          var dx = x - pebbles[q].x, dy = y - pebbles[q].y;
          var d2 = dx * dx + dy * dy;
          if (d2 < best) { best = d2; bv = pebbles[q].v; }
        }
        var bd = Math.sqrt(best);
        g += (bv - 0.5) * 46;
        if (bd < 1.6) g -= 52; // dark crevice between pebbles
        else if (bd < 3.2) g += 14;
        // Sparse dark pits / crevices
        if (hash2(x * 0.37, y * 0.37, seed + 404) > 0.985) g -= 70;
        g = Math.max(28, Math.min(205, g));
        var idx = (y * S + x) * 4;
        img.data[idx] = g; img.data[idx + 1] = g; img.data[idx + 2] = g; img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    var tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 2);
    tex.encoding = THREE.LinearEncoding; // grayscale: keep instance colours true
    return tex;
  }

  function makeKnobblyGeometry(THREE, seed, variant) {
    // Detail 1 icosahedron: 80 triangles. Multi-scale radial deformation
    // gives irregular, porous, knobby silhouettes without flat heads.
    var geo = new THREE.IcosahedronGeometry(1, 1);
    var pos = geo.attributes.position;
    var v = new THREE.Vector3();
    var freq = 1.7 + variant * 0.45;
    for (var i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      var n = vnoise(v.x * freq + variant * 11.3, v.y * freq + variant * 5.1, v.z * freq, seed + variant * 97);
      var n2 = vnoise(v.x * 4.4 + variant * 7.7, v.y * 4.4, v.z * 4.4, seed + variant * 31);
      var n3 = vnoise(v.x * 8.5 + variant * 3.3, v.y * 8.5, v.z * 8.5, seed + variant * 53);
      // Porous indentations: occasional deep crevice where n2 is low.
      var pore = n2 < 0.32 ? (0.32 - n2) * 1.1 : 0;
      var d = 1 + (n - 0.5) * 0.62 + (n2 - 0.5) * 0.30 + (n3 - 0.5) * 0.14 - pore;
      d = Math.max(0.45, d);
      v.x *= d;
      v.z *= d * (1.02 + variant * 0.10);
      v.y *= d * (0.62 + variant * 0.07); // rounded, not flat
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    geo.computeVertexNormals(); // smooth normals on non-indexed? icosahedron is indexed in r128
    return geo;
  }

  function _appendTransformed(arrays, geo, matrix) {
    var THREE = window.THREE;
    var ng = geo.index ? geo.toNonIndexed() : geo;
    var pos = ng.attributes.position, nor = ng.attributes.normal, uv = ng.attributes.uv;
    var v = new THREE.Vector3(), n = new THREE.Vector3();
    for (var i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(matrix);
      arrays.pos.push(v.x, v.y, v.z);
      if (nor) { n.fromBufferAttribute(nor, i).transformDirection(matrix); arrays.nor.push(n.x, n.y, n.z); }
      else arrays.nor.push(0, 1, 0);
      if (uv) arrays.uv.push(uv.getX(i), uv.getY(i)); else arrays.uv.push(0, 0);
    }
    if (ng !== geo) ng.dispose();
  }
  function _segment(arrays, THREE, from, to, r0, r1, sides) {
    var dir = new THREE.Vector3().subVectors(to, from);
    var len = dir.length() || 0.001; dir.normalize();
    var geo = new THREE.CylinderGeometry(r1, r0, len, sides, 1);
    var q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    var m = new THREE.Matrix4().compose(new THREE.Vector3().addVectors(from, to).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
    _appendTransformed(arrays, geo, m); geo.dispose();
  }
  function _finishGeometry(THREE, arrays) {
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(arrays.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(arrays.nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(arrays.uv, 2));
    return geo;
  }
  function makeBranchingCoralGeometry(THREE, seed, variant) {
    var rng = mulberry32((seed ^ (0xB1A6 + variant * 7919)) >>> 0);
    var arrays = { pos: [], nor: [], uv: [] };
    var count = 0;
    function branch(from, dir, len, r, depth) {
      if (count >= 8 || len < 0.12) return;
      var to = new THREE.Vector3().copy(from).addScaledVector(dir, len);
      to.x = Math.max(-1.1, Math.min(1.1, to.x)); to.z = Math.max(-1.1, Math.min(1.1, to.z));
      to.y = Math.max(-0.28, Math.min(0.92, to.y));
      _segment(arrays, THREE, from, to, r, Math.max(0.045, r * 0.62), 5 + Math.floor(rng() * 2));
      count++;
      if (depth <= 0) {
        // Distal knobs only (fewer than one per segment)
        var knob = new THREE.IcosahedronGeometry(Math.max(0.06, r * 0.85), 0);
        var m = new THREE.Matrix4().makeTranslation(to.x, to.y, to.z);
        _appendTransformed(arrays, knob, m); knob.dispose();
        return;
      }
      var n = depth === 2 ? 2 + Math.floor(rng() * 2) : 1 + Math.floor(rng() * 2);
      for (var i = 0; i < n && count < 8; i++) {
        var nd = dir.clone();
        nd.x += (rng() - 0.5) * 1.1; nd.z += (rng() - 0.5) * 1.1; nd.y += 0.25 + rng() * 0.45;
        nd.normalize();
        branch(to, nd, len * (0.55 + rng() * 0.25), Math.max(0.05, r * 0.6), depth - 1);
      }
    }
    // 2-3 basal shoots tilted away from centre for a wider silhouette (<=8 segments total)
    var shoots = 2 + Math.floor(rng() * 2);
    for (var s = 0; s < shoots && count < 8; s++) {
      var a = (s / shoots) * Math.PI * 2 + rng() * 0.6;
      var tilt = 0.45 + rng() * 0.45;
      var sd = new THREE.Vector3(Math.cos(a) * tilt, 1, Math.sin(a) * tilt).normalize();
      branch(new THREE.Vector3(0, -0.28, 0), sd, 0.55 + rng() * 0.20, 0.15, 1);
    }
    return _finishGeometry(THREE, arrays);
  }
  function makeTableCoralGeometry(THREE, seed, variant) {
    var rng = mulberry32((seed ^ (0x7AB1E + variant * 104729)) >>> 0);
    var arrays = { pos: [], nor: [], uv: [] };
    var lean = (rng() - 0.5) * 0.35;
    _segment(arrays, THREE, new THREE.Vector3(0, -0.28, 0), new THREE.Vector3(lean * 0.4, 0.28, (rng() - 0.5) * 0.2), 0.14, 0.09, 6);
    var plates = 2 + Math.floor(rng() * 2);
    for (var p = 0; p < plates; p++) {
      var radius = (p === 0 ? 0.95 : 0.72) + rng() * 0.18;
      var y = 0.55 + p * 0.16 + rng() * 0.08;
      var cx = lean * (0.4 + p * 0.3) + (rng() - 0.5) * 0.2;
      var cz = (rng() - 0.5) * 0.25;
      var phase = rng() * Math.PI * 2;
      var geo = new THREE.CylinderGeometry(radius, radius * 0.92, 0.07, 12, 1);
      var ng = geo.index ? geo.toNonIndexed() : geo;
      var pos = ng.attributes.position;
      for (var i = 0; i < pos.count; i++) {
        var x = pos.getX(i), z = pos.getZ(i), a = Math.atan2(z, x);
        var rf = 1 + 0.16 * Math.sin(3 * a + phase) + 0.09 * Math.sin(5 * a + phase * 1.7);
        pos.setXYZ(i, x * rf, pos.getY(i) + 0.05 * Math.sin(3 * a + phase) + 0.03 * Math.sin(6 * a), z * rf);
      }
      ng.computeVertexNormals();
      var q = new THREE.Quaternion().setFromEuler(new THREE.Euler((rng() - 0.5) * 0.35, rng() * Math.PI, (rng() - 0.5) * 0.35));
      var m = new THREE.Matrix4().compose(new THREE.Vector3(cx, y, cz), q, new THREE.Vector3(1, 1, 1));
      _appendTransformed(arrays, ng, m);
      if (ng !== geo) ng.dispose(); geo.dispose();
    }
    return _finishGeometry(THREE, arrays);
  }
  function makeProceduralRockGeometry(THREE, seed, variant) {
    var geo = new THREE.DodecahedronGeometry(1, 1);
    var pos = geo.attributes.position;
    var v = new THREE.Vector3();
    for (var i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      var n = vnoise(v.x * 1.8 + variant * 9.1, v.y * 1.8, v.z * 1.8, seed + variant * 211);
      var d = 1 + (n - 0.5) * 0.5;
      pos.setXYZ(i, v.x * d, v.y * d * 0.72, v.z * d * (1 + variant * 0.1));
    }
    geo.computeVertexNormals();
    return geo;
  }

  function pickCoralRadius(rng) {
    var p = rng();
    if (p < 0.85) return 0.07 + Math.pow(rng(), 1.3) * 0.48; // 0.07..0.55
    if (p < 0.97) return 0.55 + rng() * 0.40; // 0.55..0.95
    return 1.3; // sparse larger structures only
  }

  function makeCoralRockTextures(THREE, seed) {
    // Local verified CC0 rock_ground_02; procedural fallback if loader absent.
    var fallback = makeCoralTexture(THREE, seed);
    if (!THREE.TextureLoader) return { map: fallback, normalMap: null, roughnessMap: null };
    var loader = new THREE.TextureLoader();
    function load(path, srgb) {
      var t = loader.load(path);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(2, 2);
      if (srgb && THREE.sRGBEncoding !== undefined) t.encoding = THREE.sRGBEncoding;
      return t;
    }
    return {
      map: load('assets/textures/rock_ground_02_diff.jpg', true),
      normalMap: load('assets/textures/rock_ground_02_normal.jpg', false),
      roughnessMap: load('assets/textures/rock_ground_02_rough.jpg', false)
    };
  }

  function normalizeObjectToSize(obj, THREE, targetSize) {
    var box = new THREE.Box3().setFromObject(obj);
    var size = new THREE.Vector3();
    box.getSize(size);
    var maxDim = Math.max(size.x, size.y, size.z) || 1;
    var s = targetSize / maxDim;
    obj.scale.setScalar(s);
    // Recompute after scale
    box.setFromObject(obj);
    var center = new THREE.Vector3();
    box.getCenter(center);
    obj.position.x -= center.x;
    obj.position.z -= center.z;
    obj.position.y -= box.min.y; // sit on local origin
    return obj;
  }

  function loadGLTF(THREE, url) {
    return new Promise(function (resolve, reject) {
      if (!THREE.GLTFLoader) { reject(new Error('GLTFLoader missing')); return; }
      var loader = new THREE.GLTFLoader();
      loader.load(url, resolve, undefined, reject);
    });
  }

  LFCoast.reef = {
    populate: async function (scene, terrain) {
      var THREE = window.THREE;
      if (!THREE || !scene || !terrain) return { clusters: 0, corals: 0, rocks: 0 };

      var seed = (terrain.seed !== undefined ? terrain.seed : 20240613) >>> 0;
      var rng = mulberry32(seed ^ 0x9E3779B9);

      function heightAt(x, z) {
        if (typeof terrain.heightAt === 'function') return terrain.heightAt(x, z);
        if (typeof terrain.getHeight === 'function') return terrain.getHeight(x, z);
        return -2;
      }
      function reefAt(x, z) {
        if (typeof terrain.reefAt === 'function') return terrain.reefAt(x, z);
        if (typeof terrain.reefMask === 'function') return terrain.reefMask(x, z);
        return 0;
      }
      function waterLevel() {
        if (typeof terrain.waterLevel === 'number') return terrain.waterLevel;
        if (typeof terrain.waterY === 'number') return terrain.waterY;
        return 0;
      }
      var wl = waterLevel();

      // ---- Collect cluster centers ----
      // x = offshore distance (d), z = along-coast. Matches analytic bathymetry.
      var centers = [];
      var TARGET_CLUSTERS = 380;
      var attempts = 0;
      var MAX_ATTEMPTS = 20000;
      while (centers.length < TARGET_CLUSTERS && attempts < MAX_ATTEMPTS) {
        attempts++;
        var d = 10 + Math.pow(rng(), 0.85) * 52; // 10..62, denser near shore
        var z = -130 + rng() * 260;
        var gate = vnoise(d * 0.03, 0, z * 0.03, seed + 7);
        if (gate < 0.32 && rng() < 0.55) continue;
        var x = terrain.shoreX(z) + d;
        var h = heightAt(x, z);
        var depth = wl - h;
        if (depth < 0.4 || depth > 4.5) continue;
        var r = reefAt(x, z);
        if (r < 0.24 || rng() > Math.min(1, r * 1.6)) continue;
        var ok = true;
        for (var i = 0; i < centers.length; i++) {
          var dx = centers[i].x - x, dz = centers[i].z - z;
          if (dx * dx + dz * dz < 2.56) { ok = false; break; } // 1.6m spacing
        }
        if (!ok) continue;
        centers.push({ x: x, z: z, reef: r, depth: depth });
      }

      // ---- Build instance data ----
      var MAX_CORALS = 8500; // 7000..9000 cap; 380 centers * ~22 = ~8360
      var instances = [];
      var palette = [
        new THREE.Color(0x7a7a4e), new THREE.Color(0x8a7f52), new THREE.Color(0x6f7a52),
        new THREE.Color(0x9a8a5e), new THREE.Color(0x7d6f4a), new THREE.Color(0x8f8a5a),
        new THREE.Color(0x6b7d5e), new THREE.Color(0x9c8f66), new THREE.Color(0x7a6f55),
        new THREE.Color(0x8a7a4a), new THREE.Color(0x6e7a4e), new THREE.Color(0xa08a5c)
      ];
      var tmpColor = new THREE.Color();

      for (var c = 0; c < centers.length && instances.length < MAX_CORALS; c++) {
        var cen = centers[c];
        var count = 20 + Math.floor(rng() * 6); // 20..25 per center
        var radius = 2 + rng() * 2; // irregular 2..4m cluster radius
        var irregular = 0.75 + rng() * 0.5; // per-cluster shape variation
        for (var k = 0; k < count && instances.length < MAX_CORALS; k++) {
          var scatter = rng() < 0.08; // occasional low-probability scatter outside obvious clusters
          var ang = rng() * Math.PI * 2;
          var rad = scatter ? radius * (1.2 + rng() * 1.2) : Math.pow(rng(), 0.8) * radius * irregular;
          var ix = cen.x + Math.cos(ang) * rad;
          var iz = cen.z + Math.sin(ang) * rad;
          var ih = heightAt(ix, iz);
          var idepth = wl - ih;
          if (idepth < 0.25 || idepth > 5.0 || ih > wl - 0.15) continue; // preserve water boundary
          var ir = reefAt(ix, iz);
          if (scatter) { if (ir < 0.08) continue; }
          else if (ir < 0.18) continue; // filter each placed piece by actual reefAt
          var s = pickCoralRadius(rng);
          if (scatter) s *= 0.55; // natural small scale for scatter
          if (rad > radius * 0.7) s *= 0.7;
          var sy = Math.min(s * (0.55 + rng() * 0.45), idepth * 0.55);
          var sx = s * (0.85 + rng() * 0.5);
          var sz = s * (0.85 + rng() * 0.5);
          tmpColor.copy(palette[Math.floor(rng() * palette.length)]);
          tmpColor.multiplyScalar(0.85 + rng() * 0.3); // smooth variable, lighter warm olive-brown
          instances.push({
            x: ix, y: ih + sy * 0.28, z: iz, // rest near terrain
            sx: sx, sy: sy, sz: sz,
            rotY: rng() * Math.PI * 2,
            rotX: (rng() - 0.5) * 0.35,
            rotZ: (rng() - 0.5) * 0.35,
            variant: Math.floor(rng() * 3),
            color: tmpColor.clone()
          });
        }
      }

      // Calibrate existing colonies: subtly darker, more diverse, large heads darker.
      // Uses a dedicated RNG so shoreline-rock RNG sequence is preserved.
      var calibRng = mulberry32((seed ^ 0xC0FFEE) >>> 0);
      for (var ci = 0; ci < instances.length; ci++) {
        var inst = instances[ci];
        var maxScale = Math.max(inst.sx, inst.sy, inst.sz);
        var isLarge = maxScale > 0.55;
        var scalar = isLarge ? 0.68 + calibRng() * 0.16 : 0.68 + calibRng() * 0.24; // 0.68..0.92
        if (calibRng() < 0.10) {
          // Near-black olive accent (not pure black): keep textured rock visible.
          inst.color.setRGB(0.10 + calibRng() * 0.05, 0.11 + calibRng() * 0.05, 0.06 + calibRng() * 0.03);
        } else {
          inst.color.multiplyScalar(scalar);
          // Slight hue diversity: nudge warm/cool olive-brown without flattening texture.
          inst.color.r *= 0.96 + calibRng() * 0.08;
          inst.color.g *= 0.96 + calibRng() * 0.08;
          inst.color.b *= 0.92 + calibRng() * 0.10;
        }
      }

      // ---- Scatter layer: tiny rubble / solitary heads (independent RNG) ----
      // Preserves original shoreline-rock RNG; covers full mid-shelf, patch edges
      // and sparse sand channels, no regular grid.
      var scatterRng = mulberry32((seed ^ 0x5CA77E) >>> 0);
      var SCATTER_TARGET = 1200 + Math.floor(scatterRng() * 601); // 1200..1800
      var SCATTER_CAP = Math.max(0, 9800 - instances.length); // keep total < 10,000
      var scatterCount = Math.min(SCATTER_TARGET, SCATTER_CAP);
      var scatterAttempts = 0;
      var MAX_SCATTER_ATTEMPTS = scatterCount * 12 + 200;
      var scatterPalette = [
        new THREE.Color(0x6f6a45), new THREE.Color(0x7a6f4a), new THREE.Color(0x5f6b4a),
        new THREE.Color(0x6b6b52), new THREE.Color(0x57544a), new THREE.Color(0x6e6250),
        new THREE.Color(0x4f4f45), new THREE.Color(0x7d7a55), new THREE.Color(0x5a5f4a)
      ];
      while (instances.length < MAX_CORALS && scatterCount > 0 && scatterAttempts < MAX_SCATTER_ATTEMPTS) {
        scatterAttempts++;
        var sd = 7 + Math.pow(scatterRng(), 0.9) * 53; // 7..60, denser near shore
        var sz2 = -130 + scatterRng() * 260;
        var sx2 = terrain.shoreX(sz2) + sd;
        var sh = heightAt(sx2, sz2);
        var sdepth = wl - sh;
        if (sdepth < 0.3 || sdepth > 4.5 || sh > wl - 0.15) continue;
        var sr = reefAt(sx2, sz2);
        // Nearby-cluster mask: boost near existing colonies, allow sparse sand channels.
        var nearCluster = false;
        for (var nc = 0; nc < centers.length; nc++) {
          var ndx = centers[nc].x - sx2, ndz = centers[nc].z - sz2;
          if (ndx * ndx + ndz * ndz < 25) { nearCluster = true; break; } // within 5m
        }
        // Patch-edge concentration: reef values near threshold are favoured.
        var edgeBoost = (sr > 0.08 && sr < 0.35) ? 1.6 : 1.0;
        var acceptP = Math.min(1, (0.12 + sr * 0.9) * edgeBoost * (nearCluster ? 1.5 : 0.55));
        if (scatterRng() > acceptP) continue;
        var ss = scatterRng() < 0.05 ? 0.5 + scatterRng() * 0.3 : 0.07 + Math.pow(scatterRng(), 1.2) * 0.31; // 0.07..0.38, ~5% 0.5..0.8
        var ssy = Math.min(ss * (0.55 + scatterRng() * 0.45), sdepth * 0.55);
        var ssx = ss * (0.85 + scatterRng() * 0.5);
        var ssz = ss * (0.85 + scatterRng() * 0.5);
        tmpColor.copy(scatterPalette[Math.floor(scatterRng() * scatterPalette.length)]);
        tmpColor.multiplyScalar(0.72 + scatterRng() * 0.22); // darker mix, avoid black
        instances.push({
          x: sx2, y: sh + ssy * 0.28, z: sz2,
          sx: ssx, sy: ssy, sz: ssz,
          rotY: scatterRng() * Math.PI * 2,
          rotX: (scatterRng() - 0.5) * 0.35,
          rotZ: (scatterRng() - 0.5) * 0.35,
          variant: Math.floor(scatterRng() * 3),
          color: tmpColor.clone()
        });
        scatterCount--;
      }

      // ---- InstancedMesh batches (3 lower-detail geometries) ----
      var geos = [];
      for (var g = 0; g < 3; g++) geos.push(makeKnobblyGeometry(THREE, seed, g));
      geos.push(makeBranchingCoralGeometry(THREE, seed, 3), makeTableCoralGeometry(THREE, seed, 4));
      var texLoader = new THREE.TextureLoader();
      function loadRockTex(path, srgb) {
        var t = texLoader.load(path);
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(1, 1);
        if (srgb && THREE.sRGBEncoding !== undefined) t.encoding = THREE.sRGBEncoding;
        return t;
      }
      var rockMap = loadRockTex('assets/photoreal/rock_ground_02/diff.jpg', true);
      var rockNormal = loadRockTex('assets/photoreal/rock_ground_02/normal.jpg', false);
      var rockRough = loadRockTex('assets/photoreal/rock_ground_02/rough.jpg', false);
      var mat = new THREE.MeshStandardMaterial({
        roughness: 1.0, metalness: 0.0, color: 0xffffff,
        map: rockMap, normalMap: rockNormal, normalScale: new THREE.Vector2(0.65, 0.65),
        roughnessMap: rockRough, envMapIntensity: 0.2
      });
      // Branch/table morphologies: dedicated deterministic RNG, larger pieces only
      var morphRng = mulberry32((seed ^ 0xB7A6C3) >>> 0);
      var eligible = [];
      for (var mi = 0; mi < instances.length; mi++) {
        var mit = instances[mi];
        var mmaxXZ = Math.max(mit.sx, mit.sz);
        if (mmaxXZ <= 0.30) continue;
        var mdepth = wl - heightAt(mit.x, mit.z);
        if (!(mdepth > 1.5 * Math.max(mit.sx, mit.sy, mit.sz))) continue;
        eligible.push(mit);
      }
      // Size-weighted deterministic selection across all reef clusters.
      eligible = eligible.map(function (it) { return { it: it, score: -Math.log(Math.max(1e-7, morphRng())) / Math.pow(Math.max(it.sx, it.sz), 1.5) }; })
        .sort(function (a, b) { return a.score - b.score; }).map(function (v) { return v.it; });
      var morphSelect = Math.min(1300, Math.floor(eligible.length * 0.40)); // 35-45% of eligible
      var morphTints = [
        new THREE.Color(0x6f7a52), new THREE.Color(0x8a7f52), new THREE.Color(0x9c8f66),
        new THREE.Color(0x7d7a6e), new THREE.Color(0xa89a7a), new THREE.Color(0x6b7d5e)
      ];
      for (var ms = 0; ms < morphSelect; ms++) {
        var mt = eligible[ms];
        mt.variant = (ms % 2 === 0) ? 3 : 4; // equal branch/table proportions
        var tint = morphTints[Math.floor(morphRng() * morphTints.length)];
        mt.color.copy(tint).multiplyScalar(0.75 + morphRng() * 0.25); // muted matte olive/tan/cream/gray
      }
      var byVariant = [[], [], [], [], []];
      for (var ii = 0; ii < instances.length; ii++) byVariant[instances[ii].variant].push(instances[ii]);
      var dummy = new THREE.Object3D();
      var coralCount = 0;
      for (var vi = 0; vi < 5; vi++) {
        var list = byVariant[vi];
        if (!list.length) continue;
        var mesh = new THREE.InstancedMesh(geos[vi], mat, list.length);
        mesh.name = "LFCoastCoral-" + vi;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
        for (var j = 0; j < list.length; j++) {
          var it = list[j];
          dummy.position.set(it.x, it.y, it.z);
          dummy.rotation.set(it.rotX, it.rotY, it.rotZ);
          dummy.scale.set(it.sx, it.sy, it.sz);
          dummy.updateMatrix();
          mesh.setMatrixAt(j, dummy.matrix);
          mesh.setColorAt(j, it.color); // no double sRGB conversion
        }
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        scene.add(mesh);
        coralCount += list.length;
      }

      // ---- Shore rocks: grouped headlands, dry or just underwater ----
      var rockSpots = [];
      var rAttempts = 0;
      while (rockSpots.length < 12 && rAttempts < 3000) {
        rAttempts++;
        var rz = -130 + rng() * 260;
        var rx = terrain.shoreX(rz) - 3 + rng() * 9;
        var rh = heightAt(rx, rz);
        if (rh < wl - 0.6 || rh > wl + 1.4) continue;
        // Grouping: bias toward existing spots (headlands)
        if (rockSpots.length && rng() < 0.65) {
          var base = rockSpots[Math.floor(rng() * rockSpots.length)];
          rx = base.x + (rng() - 0.5) * 4;
          rz = base.z + (rng() - 0.5) * 5;
          rh = heightAt(rx, rz);
          if (rh < wl - 0.6 || rh > wl + 1.4) continue;
        }
        rockSpots.push({ x: rx, z: rz, h: rh });
      }
      // Ensure at least a few even if terrain is unusual
      if (rockSpots.length === 0) {
        for (var f = 0; f < 6; f++) {
          var fz = -100 + f * 40, fx = terrain.shoreX(fz) + rng() * 4;
          rockSpots.push({ x: fx, z: fz, h: heightAt(fx, fz) });
        }
      }

      var rockCount = 0;
      var walkObstacles = [];
      function recordWalkObstacle(b) {
        if (!b.isEmpty() && [b.min.x,b.max.x,b.min.z,b.max.z].every(Number.isFinite))
          walkObstacles.push({minX:b.min.x,maxX:b.max.x,minZ:b.min.z,maxZ:b.max.z});
      }
      var loaded = [];
      try {
        var results = await Promise.allSettled([
          loadGLTF(THREE, 'assets/photoreal/rock_09/rock_09_1k.gltf'),
          loadGLTF(THREE, 'assets/photoreal/boulder_01/boulder_01_1k.gltf')
        ]);
        results.forEach(function (res) {
          if (res.status === 'fulfilled' && res.value && res.value.scene) loaded.push(res.value.scene);
        });
      } catch (e) { /* fallback below */ }

      if (loaded.length) {
        // Clone only 8-12 real rocks, shared source geometry, 1-2 heroes
        var nRocks = Math.min(rockSpots.length, 12);
        var rockMat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0.0, color: 0x8a857c });
        for (var ri = 0; ri < nRocks; ri++) {
          var src = loaded[ri % loaded.length];
          var clone = src.clone(true);
          clone.traverse(function (o) {
            if (o.isMesh) {
              o.castShadow = true; o.receiveShadow = true;
              if (!o.material || o.material.isMeshStandardMaterial === false) o.material = rockMat;
              else { o.material.roughness = Math.max(o.material.roughness, 0.85); }
            }
          });
          var isHero = ri < 2 && loaded.length > 1;
          var target = isHero ? (2.4 + rng() * 1.2) : (0.6 + rng() * 0.9);
          normalizeObjectToSize(clone, THREE, target);
          var spot = rockSpots[ri];
          clone.position.add(new THREE.Vector3(spot.x, spot.h - 0.08, spot.z));
          clone.rotation.y = rng() * Math.PI * 2;
          clone.rotation.x = (rng() - 0.5) * 0.12;
          clone.rotation.z = (rng() - 0.5) * 0.12;
          scene.add(clone);
          clone.updateMatrixWorld(true); recordWalkObstacle(new THREE.Box3().setFromObject(clone));
          rockCount++;
        }
      } else {
        // Procedural fallback: instanced deformed dodecahedra, grouped
        var rockGeos = [makeProceduralRockGeometry(THREE, seed, 0), makeProceduralRockGeometry(THREE, seed, 1)];
        var rockMat2 = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0.0, color: 0xffffff });
        var rockLists = [[], []];
        for (var pi = 0; pi < rockSpots.length; pi++) {
          var sp = rockSpots[pi];
          var hero = pi < 2;
          var s2 = hero ? 1.6 + rng() * 0.8 : 0.45 + rng() * 0.7;
          rockLists[pi % 2].push({
            x: sp.x, y: sp.h + s2 * 0.22, z: sp.z,
            sx: s2 * (1 + rng() * 0.3), sy: s2 * 0.75, sz: s2 * (1 + rng() * 0.3),
            rotY: rng() * Math.PI * 2,
            color: new THREE.Color(0x7d786e).multiplyScalar(0.85 + rng() * 0.3)
          });
        }
        for (var rvi = 0; rvi < 2; rvi++) {
          if (!rockLists[rvi].length) continue;
          var rm = new THREE.InstancedMesh(rockGeos[rvi], rockMat2, rockLists[rvi].length);
          rm.castShadow = true; rm.receiveShadow = true;
          for (var rj = 0; rj < rockLists[rvi].length; rj++) {
            var rit = rockLists[rvi][rj];
            dummy.position.set(rit.x, rit.y, rit.z);
            dummy.rotation.set(0, rit.rotY, 0);
            dummy.scale.set(rit.sx, rit.sy, rit.sz);
            dummy.updateMatrix();
            rm.setMatrixAt(rj, dummy.matrix);
            rm.geometry.computeBoundingBox(); recordWalkObstacle(rm.geometry.boundingBox.clone().applyMatrix4(dummy.matrix));
            rm.setColorAt(rj, rit.color);
          }
          rm.instanceMatrix.needsUpdate = true;
          if (rm.instanceColor) rm.instanceColor.needsUpdate = true;
          scene.add(rm);
          rockCount += rockLists[rvi].length;
        }
      }

      var triangles = geos.map(function (geo) {
        return geo.index ? geo.index.count / 3 : geo.attributes.position.count / 3;
      });
      return {
        clusters: centers.length, corals: coralCount, rocks: rockCount, walkObstacles: walkObstacles,
        branch: byVariant[3].length, table: byVariant[4].length,
        branchCount: byVariant[3].length, tableCount: byVariant[4].length,
        triangles: triangles, geometryTriangles: triangles
      };
    }
  };
})();
