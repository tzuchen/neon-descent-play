(function () {
  'use strict';
  var WATER_Y = 0;
  function mulberry32(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function tri(pos, cols, a, b, c, col) {
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    for (var i = 0; i < 3; i++) cols.push(col[0], col[1], col[2]);
  }
  function makeBodyGeometry(THREE) {
    var geo = new THREE.SphereGeometry(1, 14, 10);
    geo.scale(0.36, 0.11, 0.07);
    var g = geo.toNonIndexed();
    var p = g.attributes.position, n = g.attributes.normal;
    var colors = new Float32Array(p.count * 3);
    var dark = new THREE.Color(0x1c3540), pale = new THREE.Color(0x97a8aa);
    var tmp = new THREE.Color();
    for (var i = 0; i < p.count; i++) {
      var y = clamp(p.getY(i) / 0.11, -1, 1);
      var f = Math.pow(clamp((y + 0.3) / 1.3, 0, 1), 0.7);
      tmp.copy(pale).lerp(dark, f);
      colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    var fp = [], fc = [];
    var finCol = [0.18, 0.24, 0.26], eyeCol = [0.02, 0.02, 0.02];
    tri(fp, fc, [0.02, 0.09, 0], [-0.14, 0.20, 0], [-0.20, 0.09, 0], finCol);
    tri(fp, fc, [-0.22, -0.08, 0], [-0.32, -0.18, 0], [-0.34, -0.08, 0], finCol);
    tri(fp, fc, [0.08, -0.02, 0.06], [-0.04, -0.02, 0.16], [-0.08, -0.08, 0.06], finCol);
    tri(fp, fc, [0.08, -0.02, -0.06], [-0.04, -0.02, -0.16], [-0.08, -0.08, -0.06], finCol);
    tri(fp, fc, [0.20, 0.03, 0.065], [0.16, 0.03, 0.095], [0.16, -0.03, 0.095], eyeCol);
    tri(fp, fc, [0.20, 0.03, -0.065], [0.16, -0.03, -0.095], [0.16, 0.03, -0.095], eyeCol);
    var all = new Float32Array(p.count * 3 + fp.length);
    all.set(p.array, 0); all.set(fp, p.count * 3);
    var allN = new Float32Array(all.length);
    allN.set(n.array, 0);
    for (var j = p.count * 3; j < all.length; j += 3) { allN[j] = 0; allN[j + 1] = 1; allN[j + 2] = 0; }
    var allC = new Float32Array(colors.length + fc.length);
    allC.set(colors, 0); allC.set(fc, colors.length);
    var out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(all, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(allN, 3));
    out.setAttribute('color', new THREE.BufferAttribute(allC, 3));
    return out;
  }
  function makeTailGeometry(THREE) {
    var pos = [], cols = [];
    var c = [0.22, 0.28, 0.30];
    tri(pos, cols, [0, 0, 0], [-0.22, 0.13, 0], [-0.22, 0.02, 0], c);
    tri(pos, cols, [0, 0, 0], [-0.22, -0.02, 0], [-0.22, -0.13, 0], c);
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    var normals = new Float32Array(pos.length);
    for (var i = 1; i < normals.length; i += 3) normals[i] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(cols), 3));
    return g;
  }
  function create(scene, terrain) {
    var THREE = window.THREE;
    var rng = mulberry32(20240607);
    function shoreX(z) {
      if (terrain && typeof terrain.shoreX === 'function') return terrain.shoreX(z);
      return 0;
    }
    function floorAt(x, z) {
      if (terrain && typeof terrain.heightAt === 'function') return terrain.heightAt(x, z);
      return -5;
    }
    var group = new THREE.Group();
    group.name = 'fish';
    scene.add(group);
    var palette = [0xb8c0c2, 0x8fa0a8, 0x9aa88f, 0xc2c6bd, 0x7f8f96];
    var candidates = [];
    function addCandidate(x, z, d) {
      candidates.push({ x: x, z: z, d: d, score: Math.abs(x) + Math.abs(z) * 0.6 + d * 0.4 });
    }
    addCandidate(27, 0, 27-shoreX(0)); candidates[candidates.length-1].score=-100;
    addCandidate(12, 20, 12-shoreX(20)); candidates[candidates.length-1].score=-90;
    for (var z = -90; z <= 90; z += 15) { for (var d=28;d<=49;d+=7) addCandidate(shoreX(z)+d,z,d); }
    candidates.sort(function (a, b) { return a.score - b.score; });
    var schools = [], fishList = [];
    var used = [];
    for (var ci = 0; ci < candidates.length && schools.length < 8; ci++) {
      var cand = candidates[ci];
      var ok = true;
      for (var k = 0; k < used.length; k++) {
        var dx = cand.x - used[k].x, dz = cand.z - used[k].z;
        if (dx * dx + dz * dz < 100) { ok = false; break; }
      }
      if (!ok) continue;
      var a = 2.2 + rng() * 1.8, b = 1.4 + rng() * 1.4;
      var safe = true;
      for (var s = 0; s < 24; s++) {
        var ang = s / 24 * Math.PI * 2;
        var px = cand.x + Math.cos(ang) * a, pz = cand.z + Math.sin(ang) * b;
        var off = px - shoreX(pz);
        if (off < 20 || off > 51 || floorAt(px,pz)>-1.4 || floorAt(px-1.2,pz-1.2)>-1.3 || floorAt(px+1.2,pz+1.2)>-1.3 || floorAt(px-1.2,pz+1.2)>-1.3 || floorAt(px+1.2,pz-1.2)>-1.3) { safe=false;break; }
      }
      if (!safe) continue;
      used.push(cand);
      var school = {
        x: cand.x, z: cand.z, a: a, b: b,
        speed: (0.12 + rng() * 0.12) * (rng() > 0.5 ? 1 : -1),
        phase: rng() * Math.PI * 2, members: []
      };
      var n = 8 + Math.floor(rng() * 3);
      for (var m = 0; m < n; m++) {
        var f = {
          school: school, uOff: (rng()-.5)*0.28,
          tOff: (rng() - 0.5) * 1.6, nOff: (rng() - 0.5) * 1.2,
          y: -0.4 - rng() * 0.25, length: 0.30 + rng() * 0.35,
          phase: rng() * Math.PI * 2, freq: 7 + rng() * 3,
          color: new THREE.Color(palette[Math.floor(rng() * palette.length)])
        };
        school.members.push(f); fishList.push(f);
      }
      schools.push(school);
    }
    var count = fishList.length;
    var bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, color: 0x80999b, roughness: 0.55, metalness: 0.05, side: THREE.DoubleSide });
    var tailMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.3, side: THREE.DoubleSide });
    var bodies = new THREE.InstancedMesh(makeBodyGeometry(THREE), bodyMat, Math.max(count, 1));
    var tails = new THREE.InstancedMesh(makeTailGeometry(THREE), tailMat, Math.max(count, 1));
    bodies.frustumCulled = false; tails.frustumCulled = false;
    bodies.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    tails.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(bodies); group.add(tails);
    for (var i = 0; i < count; i++) bodies.setColorAt(i, fishList[i].color);
    if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
    var dummy = new THREE.Object3D();
    var positions = [];
    for (var q = 0; q < count; q++) positions.push({ x: 0, y: -0.5, z: 0, length: fishList[q].length });
    function update(t) {
      for (var idx = 0; idx < count; idx++) {
        var f = fishList[idx], sc = f.school;
        var u = t * sc.speed + sc.phase + f.uOff;
        var cu = Math.cos(u), su = Math.sin(u);
        var tx = -su * sc.a, tz = cu * sc.b;
        var tl = Math.sqrt(tx * tx + tz * tz) || 1;
        tx /= tl; tz /= tl; if(sc.speed<0){tx=-tx;tz=-tz;}
        var nx = -tz, nz = tx;
        var x = sc.x + cu * sc.a + tx * f.tOff + nx * f.nOff;
        var z = sc.z + su * sc.b + tz * f.tOff + nz * f.nOff;
        var y = f.y + Math.sin(t * 0.8 + f.phase) * 0.03;
        var yaw = Math.atan2(-tz, tx);
        var s = f.length / 0.94;
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        bodies.setMatrixAt(idx, dummy.matrix);
        var wig = Math.sin(t * f.freq + f.phase) * 0.38;
        dummy.position.set(x - tx * 0.36 * s, y, z - tz * 0.36 * s);
        dummy.rotation.set(0, yaw + wig, 0);
        dummy.updateMatrix();
        tails.setMatrixAt(idx, dummy.matrix);
        positions[idx].x = x; positions[idx].y = y; positions[idx].z = z; positions[idx].length = f.length;
      }
      bodies.instanceMatrix.needsUpdate = true;
      tails.instanceMatrix.needsUpdate = true;
    }
    function setDry(dry) { group.visible = !dry; }
    function snapshot() {
      var invalid = 0, minBed = Infinity, minSurf = Infinity;
      for (var i = 0; i < positions.length; i++) {
        var p = positions[i];
        var bed = p.y - floorAt(p.x, p.z);
        var surf = WATER_Y - p.y;
        if (bed < minBed) minBed = bed;
        if (surf < minSurf) minSurf = surf;
        if (p.y >= WATER_Y || bed < 0.1) invalid++;
      }
      if (!positions.length) { minBed = 0; minSurf = 0; }
      return {
        positions: positions.map(function (p) { return { x: p.x, y: p.y, z: p.z, length: p.length }; }),
        count: count, invalid: invalid,
        minBedClearance: minBed, minSurfaceClearance: minSurf
      };
    }
    update(0);
    return { group: group, count: count, schools: schools, update: update, setDry: setDry, snapshot: snapshot };
  }
  window.LFCoast = window.LFCoast || {};
  window.LFCoast.fish = { create: create };
})();
