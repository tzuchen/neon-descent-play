(function () {
  'use strict';
  if (typeof window === 'undefined') return;
  window.LFCoast = window.LFCoast || {};
  if (!window.LFCoast.palms) window.LFCoast.palms = {};

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smooth(t) { return t * t * (3 - 2 * t); }

  // ---------- shared materials / textures ----------
  var _materials = null;
  function getMaterials() {
    if (_materials) return _materials;
    var THREE = window.THREE;
    var loader = new THREE.TextureLoader();
    var diff = loader.load('assets/photoreal/palm_tree_bark/diff.jpg');
    var norm = loader.load('assets/photoreal/palm_tree_bark/normal.jpg');
    var rough = loader.load('assets/photoreal/palm_tree_bark/rough.jpg');
    [diff, norm, rough].forEach(function (t) {
      t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 4;
    });
    if (THREE.sRGBEncoding !== undefined) diff.encoding = THREE.sRGBEncoding;

    // Procedural leaf grain / vein texture (subtle, multiplied by vertex colors)
    var cv = document.createElement('canvas'); cv.width = 128; cv.height = 128;
    var ctx = cv.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 128, 128);
    var rng = mulberry32(12345);
    for (var i = 0; i < 900; i++) {
      var g = 205 + Math.floor(rng() * 50);
      ctx.strokeStyle = 'rgba(' + g + ',' + g + ',' + g + ',0.35)';
      ctx.beginPath();
      var x = rng() * 128; ctx.moveTo(x, 0); ctx.lineTo(x + (rng() - 0.5) * 6, 128); ctx.stroke();
    }
    for (var j = 0; j < 24; j++) {
      ctx.strokeStyle = 'rgba(180,180,180,0.25)';
      ctx.beginPath(); ctx.moveTo(0, j * 5.3); ctx.lineTo(128, j * 5.3 + (rng() - 0.5) * 4); ctx.stroke();
    }
    var leafTex = new THREE.CanvasTexture(cv);
    leafTex.wrapS = THREE.RepeatWrapping; leafTex.wrapT = THREE.RepeatWrapping;
    if (THREE.sRGBEncoding !== undefined) leafTex.encoding = THREE.sRGBEncoding;

    _materials = {
      trunk: new THREE.MeshStandardMaterial({
        map: diff, normalMap: norm, roughnessMap: rough,
        color: 0xbfae9a, roughness: 0.95, metalness: 0.0
      }),
      rachis: new THREE.MeshStandardMaterial({
        vertexColors: true, color: 0xffffff, roughness: 0.85, metalness: 0.0,
        side: THREE.DoubleSide
      }),
      leaf: new THREE.MeshStandardMaterial({
        vertexColors: true, map: leafTex, color: 0xffffff,
        roughness: 0.68, metalness: 0.0, side: THREE.DoubleSide,
        emissive: 0x0d1a06, emissiveIntensity: 0.08
      })
    };
    return _materials;
  }

  // ---------- geometry builders (normalized height = 1) ----------
  function buildTrunk(rng, variant) {
    var THREE = window.THREE;
    var segs = 26, sides = 12;
    var baseR = 0.017 + rng() * 0.008;      // 0.017-0.025
    var topR = 0.009 + rng() * 0.005;       // 0.009-0.014
    var bendAmt = 0.04 + rng() * 0.06;      // <=0.10
    var bendDir = rng() * Math.PI * 2;
    var bendPhase = rng() * Math.PI * 2;
    var positions = [], normals = [], uvs = [], indices = [];
    var ringPhase = rng() * 10;
    for (var i = 0; i <= segs; i++) {
      var t = i / segs;
      var y = t;
      // gentle organic arc: horizontal offset grows with height, plus slight S
      var off = bendAmt * (t * t) + 0.012 * Math.sin(t * 3.1 + bendPhase) * t;
      var cx = Math.cos(bendDir) * off, cz = Math.sin(bendDir) * off;
      var r = lerp(baseR, topR, Math.pow(t, 0.85));
      // base flare
      if (t < 0.08) r *= 1.0 + (0.08 - t) * 1.2;
      // ring scars: radius modulation near surface, stronger lower/mid
      var ring = Math.sin(t * 90.0 + ringPhase) * 0.0016 * (1.0 - t * 0.45);
      ring += Math.sin(t * 23.0 + ringPhase * 2.0) * 0.0012;
      r += ring;
      for (var s = 0; s <= sides; s++) {
        var a = (s / sides) * Math.PI * 2;
        var px = cx + Math.cos(a) * r, pz = cz + Math.sin(a) * r;
        positions.push(px, y, pz);
        normals.push(Math.cos(a), 0.08, Math.sin(a));
        // ~1.3 m real per tile, average height 12.5 m => ~9.6 repeats over normalized height
        uvs.push(s / sides * 2.0, t * 9.6);
      }
    }
    for (var i2 = 0; i2 < segs; i2++) for (var s2 = 0; s2 < sides; s2++) {
      var a0 = i2 * (sides + 1) + s2, b0 = a0 + sides + 1;
      indices.push(a0, b0, a0 + 1, b0, b0 + 1, a0 + 1);
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(indices);
    // cx/cz after the ring loop are the exact top-center (t=1) offsets.
    g.userData.crownX = cx; g.userData.crownZ = cz;
    return g;
  }

  // Append a tapered 4-sided tube along points (array of Vector3) into arrays
  function appendTube(pos, col, idx, pts, r0, r1, colorFn) {
    var base = pos.length / 3;
    var n = pts.length;
    for (var i = 0; i < n; i++) {
      var p = pts[i];
      var tan = i === 0 ? pts[1].clone().sub(p) : (i === n - 1 ? p.clone().sub(pts[n - 2]) : pts[i + 1].clone().sub(pts[i - 1]));
      tan.normalize();
      var up = Math.abs(tan.y) > 0.9 ? new window.THREE.Vector3(1, 0, 0) : new window.THREE.Vector3(0, 1, 0);
      var side = new window.THREE.Vector3().crossVectors(tan, up).normalize();
      var up2 = new window.THREE.Vector3().crossVectors(side, tan).normalize();
      var r = lerp(r0, r1, i / (n - 1));
      var c = colorFn(i / (n - 1));
      for (var k = 0; k < 4; k++) {
        var ang = k * Math.PI / 2 + Math.PI / 4;
        var off = side.clone().multiplyScalar(Math.cos(ang) * r).add(up2.clone().multiplyScalar(Math.sin(ang) * r));
        pos.push(p.x + off.x, p.y + off.y, p.z + off.z);
        col.push(c.r, c.g, c.b);
      }
    }
    for (var i2 = 0; i2 < n - 1; i2++) for (var k2 = 0; k2 < 4; k2++) {
      var a = base + i2 * 4 + k2, b = a + 4, k3 = (k2 + 1) % 4;
      var aNext = base + i2 * 4 + k3, bNext = base + (i2 + 1) * 4 + k3;
      idx.push(a, b, aNext, b, bNext, aNext);
    }
  }

  function buildCrown(rng, variant) {
    var THREE = window.THREE;
    var leafPos = [], leafCol = [], leafUv = [], leafIdx = [];
    var rachPos = [], rachCol = [], rachIdx = [];

    var frondCount = 18 + Math.floor(rng() * 7); // 18-24
    var topY = 1.0;
    // spiral staggered whorls
    var golden = Math.PI * (3 - Math.sqrt(5));
    for (var f = 0; f < frondCount; f++) {
      var frac = f / Math.max(1, frondCount - 1); // 0 lower -> 1 upper
      var yaw = f * golden + rng() * 0.35 + variant * 0.7;
      var isSpear = frac > 0.82;
      var isDry = !isSpear && frac < 0.22 && rng() < 0.35;
      var length = isSpear ? 0.26 + rng() * 0.12 : 0.32 + rng() * 0.13; // uneven spears, 0.32-0.45 mature
      length = clamp(length, 0.26, 0.45);
      var startAngle = isSpear ? 1.05 + rng() * 0.45 : lerp(0.55, 1.05, frac) + rng() * 0.15; // from horizontal
      var droop = isSpear ? 0.25 + rng() * 0.35 : lerp(2.6, 0.7, frac) * (0.75 + rng() * 0.55); // varied, lower fronds hang well below crown
      var origin = new THREE.Vector3(Math.cos(yaw) * 0.012, topY - 0.015 + frac * 0.012, Math.sin(yaw) * 0.012);
      var dir = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw));
      var sideVec = new THREE.Vector3(-dir.z, 0, dir.x);

      // Rachis curve by integrating direction
      var segs = 9, pts = [];
      var p = origin.clone(), ang = startAngle;
      for (var s = 0; s <= segs; s++) {
        pts.push(p.clone());
        var step = length / segs;
        var d = dir.clone().multiplyScalar(Math.cos(ang)).add(new THREE.Vector3(0, Math.sin(ang), 0));
        p = p.clone().add(d.multiplyScalar(step));
        ang -= droop * (0.55 / segs) * (0.6 + s / segs);
      }
      var rachColFn = function (t) {
        if (isDry) return new THREE.Color(0.55, 0.42, 0.24).lerp(new THREE.Color(0.35, 0.26, 0.14), t);
        return new THREE.Color(0.32, 0.42, 0.18).lerp(new THREE.Color(0.45, 0.52, 0.22), t);
      };
      appendTube(rachPos, rachCol, rachIdx, pts, 0.0065, 0.0012, rachColFn);

      // Leaflets
      var pairs = isSpear ? 6 + Math.floor(rng() * 4) : 22 + Math.floor(rng() * 14); // 22-35 mature
      var leafSegs = 4 + Math.floor(rng() * 2); // 4-5
      for (var li = 0; li < pairs; li++) {
        // Irregular gaps: occasionally skip a pair, jitter position along rachis.
        if (!isSpear && rng() < 0.12) continue;
        var lt = clamp((li + 0.5) / pairs + (rng() - 0.5) * 0.045, 0.02, 0.98); // along rachis
        var pi = Math.min(segs - 1, Math.floor(lt * segs));
        var basePt = pts[pi].clone().lerp(pts[pi + 1], lt * segs - pi);
        var tangent = pts[pi + 1].clone().sub(pts[pi]).normalize();
        var upW = new THREE.Vector3(0, 1, 0);
        var perp = new THREE.Vector3().crossVectors(tangent, upW);
        if (perp.lengthSq() < 1e-6) perp.copy(sideVec); else perp.normalize();
        // envelope: grows then narrows to tip
        var env = Math.sin(Math.PI * Math.pow(clamp(lt * 1.08, 0.02, 1), 0.8));
        env = clamp(env, 0.12, 1.0);
        var leafLen = (0.04 + 0.08 * env) * (isSpear ? 0.45 + rng() * 0.35 : 1.0) * (0.75 + rng() * 0.5); // ~0.03-0.14, uneven
        var leafWidth = (0.0025 + 0.003 * env) * 1.45 * (0.85 + rng() * 0.3); // broadened ~45%
        var sweep = 0.35 + 0.45 * lt + (rng() - 0.5) * 0.25; // forward sweep, varied
        var sag = isDry ? 0.45 + rng() * 0.25 : (isSpear ? 0.05 + rng() * 0.12 : 0.28 + 0.35 * lt + (rng() - 0.5) * 0.22);
        for (var sideSign = -1; sideSign <= 1; sideSign += 2) {
          var outDir = perp.clone().multiplyScalar(sideSign);
          // leaflet base color variation
          var hueShift = rng() * 0.06 - 0.03;
          var baseCol = isDry
            ? new THREE.Color(0.30 + rng() * 0.08, 0.22 + rng() * 0.06, 0.10 + rng() * 0.04)
            : new THREE.Color(0.045 + rng() * 0.035, 0.13 + rng() * 0.07, 0.035 + rng() * 0.025);
          var tipCol = isDry
            ? new THREE.Color(0.24 + rng() * 0.06, 0.17 + rng() * 0.05, 0.08)
            : new THREE.Color(0.13 + rng() * 0.06, 0.22 + rng() * 0.08, 0.06 + rng() * 0.03);
          var vBase = leafPos.length / 3;
          for (var r = 0; r <= leafSegs; r++) {
            var rt = r / leafSegs;
            var along = outDir.clone().multiplyScalar(leafLen * rt)
              .add(tangent.clone().multiplyScalar(leafLen * sweep * rt * rt))
              .add(new THREE.Vector3(0, -sag * leafLen * rt * rt, 0));
            var w = leafWidth * Math.sin(Math.PI * clamp(0.15 + 0.85 * rt, 0, 1)) * (1 - rt * 0.55);
            if (rt === 0) w = leafWidth * 0.35;
            if (rt === 1) w = 0.0008;
            var crease = 0.0014 * (1 - rt); // shallow V-fold, avoids bright striping
            var c = baseCol.clone().lerp(tipCol, rt);
            // subtle sunlit tips only, no yellow-white neon
            if (rt > 0.75) c.lerp(new THREE.Color(0.22, 0.28, 0.10), (rt - 0.75) * 0.5);
            // 3 vertices per row: left edge, center (raised), right edge
            var left = basePt.clone().add(along).add(tangent.clone().multiplyScalar(-w)).add(new THREE.Vector3(0, -crease, 0));
            var cent = basePt.clone().add(along).add(new THREE.Vector3(0, crease, 0));
            var right = basePt.clone().add(along).add(tangent.clone().multiplyScalar(w)).add(new THREE.Vector3(0, -crease, 0));
            leafPos.push(left.x, left.y, left.z, cent.x, cent.y, cent.z, right.x, right.y, right.z);
            leafCol.push(c.r * 0.92, c.g * 0.92, c.b * 0.92, c.r, c.g, c.b, c.r * 0.92, c.g * 0.92, c.b * 0.92);
            leafUv.push(0, rt * 2, 0.5, rt * 2, 1, rt * 2);
          }
          for (var r2 = 0; r2 < leafSegs; r2++) {
            var a0 = vBase + r2 * 3;
            leafIdx.push(a0, a0 + 3, a0 + 1, a0 + 1, a0 + 3, a0 + 4);
            leafIdx.push(a0 + 1, a0 + 4, a0 + 2, a0 + 2, a0 + 4, a0 + 5);
          }
        }
      }
    }

    // Small coconuts merged into rachis geometry (low-poly spheres)
    var nutCount = 2 + Math.floor(rng() * 3);
    for (var n = 0; n < nutCount; n++) {
      var nr = 0.006 + rng() * 0.003;
      var nc = new THREE.Vector3((rng() - 0.5) * 0.03, 0.985 - rng() * 0.02, (rng() - 0.5) * 0.03);
      var rings = 3, sidesN = 6;
      var base = rachPos.length / 3;
      for (var ri = 0; ri <= rings; ri++) {
        var phi = (ri / rings) * Math.PI;
        for (var si = 0; si <= sidesN; si++) {
          var th = (si / sidesN) * Math.PI * 2;
          rachPos.push(nc.x + Math.sin(phi) * Math.cos(th) * nr, nc.y + Math.cos(phi) * nr, nc.z + Math.sin(phi) * Math.sin(th) * nr);
          var cc = new THREE.Color(0.12, 0.28, 0.12);
          rachCol.push(cc.r, cc.g, cc.b);
        }
      }
      for (var ri2 = 0; ri2 < rings; ri2++) for (var si2 = 0; si2 < sidesN; si2++) {
        var a = base + ri2 * (sidesN + 1) + si2, b = a + sidesN + 1;
        rachIdx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }

    var leafGeo = new THREE.BufferGeometry();
    leafGeo.setAttribute('position', new THREE.Float32BufferAttribute(leafPos, 3));
    leafGeo.setAttribute('color', new THREE.Float32BufferAttribute(leafCol, 3));
    leafGeo.setAttribute('uv', new THREE.Float32BufferAttribute(leafUv, 2));
    leafGeo.setIndex(leafIdx);
    leafGeo.computeVertexNormals();

    var rachGeo = new THREE.BufferGeometry();
    rachGeo.setAttribute('position', new THREE.Float32BufferAttribute(rachPos, 3));
    rachGeo.setAttribute('color', new THREE.Float32BufferAttribute(rachCol, 3));
    rachGeo.setIndex(rachIdx);
    rachGeo.computeVertexNormals();
    return { leaf: leafGeo, rachis: rachGeo };
  }

  var _variants = null;
  function getVariants() {
    if (_variants) return _variants;
    _variants = [];
    for (var v = 0; v < 3; v++) {
      var rng = mulberry32(1000 + v * 7919);
      var trunk = buildTrunk(rng, v);
      var crown = buildCrown(rng, v);
      // Crown was built around x/z=0 at y=1; shift both parts to the
      // curved trunk's actual top center so fronds attach, not float.
      var ox = trunk.userData.crownX || 0, oz = trunk.userData.crownZ || 0;
      if (ox || oz) {
        crown.leaf.translate(ox, 0, oz);
        crown.rachis.translate(ox, 0, oz);
      }
      _variants.push({ trunk: trunk, leaf: crown.leaf, rachis: crown.rachis });
    }
    return _variants;
  }

  window.LFCoast.palms.populate = function (group, placements) {
    if (typeof window.THREE === 'undefined' || !group || !placements || !placements.length) return 0;
    var THREE = window.THREE;
    // remove previous palm batches
    if (group.userData && group.userData._palmMeshes) {
      group.userData._palmMeshes.forEach(function (m) { group.remove(m); });
    }
    group.userData._palmMeshes = [];
    var mats = getMaterials();
    var variants = getVariants();
    var byVariant = [[], [], []];
    placements.forEach(function (pl, i) {
      if (!pl || typeof pl.x !== 'number') return;
      var v = ((Math.floor(pl.x * 13.7 + pl.z * 7.3 + i * 3) % 3) + 3) % 3;
      byVariant[v].push(pl);
    });
    var rendered = 0;
    var dummy = new THREE.Object3D();
    byVariant.forEach(function (list, vi) {
      if (!list.length) return;
      var defs = [
        { geo: variants[vi].trunk, mat: mats.trunk },
        { geo: variants[vi].rachis, mat: mats.rachis },
        { geo: variants[vi].leaf, mat: mats.leaf }
      ];
      defs.forEach(function (d) {
        var mesh = new THREE.InstancedMesh(d.geo, d.mat, list.length);
        mesh.castShadow = true; mesh.receiveShadow = true;
        mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
        list.forEach(function (pl, k) {
          var h = clamp(pl.scale || 12, 9, 16);
          dummy.position.set(pl.x, pl.y || 0, pl.z);
          dummy.rotation.set(pl.pitch || 0, pl.yaw || 0, pl.roll || 0, 'YXZ');
          dummy.scale.set(h, h, h);
          dummy.updateMatrix();
          mesh.setMatrixAt(k, dummy.matrix);
        });
        mesh.instanceMatrix.needsUpdate = true;
        group.add(mesh);
        group.userData._palmMeshes.push(mesh);
      });
      rendered += list.length;
    });
    return rendered;
  };
})();
