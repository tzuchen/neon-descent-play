(function () {
  'use strict';

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smoothstep(a, b, x) {
    var t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }
  function hash2(x, y) {
    var h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
    return h - Math.floor(h);
  }

  function makeTexture() {
    var c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#6f7d7a';
    ctx.fillRect(0, 0, 256, 256);
    // Deterministic mottling: olive-gray / blue-gray patches.
    var i, x, y, r, g;
    for (i = 0; i < 900; i++) {
      x = hash2(i * 1.37, 11.3) * 256;
      y = hash2(i * 2.71, 47.9) * 256;
      r = 6 + hash2(i * 3.13, 5.1) * 22;
      var tone = hash2(i * 4.7, 9.2);
      if (tone < 0.4) ctx.fillStyle = 'rgba(88,102,92,0.28)';
      else if (tone < 0.7) ctx.fillStyle = 'rgba(112,128,132,0.26)';
      else ctx.fillStyle = 'rgba(96,110,84,0.24)';
      ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.55, hash2(i, 3.3) * 3.14, 0, 6.2832); ctx.fill();
    }
    // Subtle pale blue spots, sparse and small.
    for (i = 0; i < 70; i++) {
      x = hash2(i * 7.7, 21.1) * 256;
      y = hash2(i * 9.1, 33.7) * 256;
      r = 1.2 + hash2(i * 5.3, 8.8) * 2.4;
      ctx.fillStyle = 'rgba(178,205,214,0.55)';
      ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fill();
    }
    // Fine speckle.
    for (i = 0; i < 1600; i++) {
      x = hash2(i * 1.11, 77.7) * 256;
      y = hash2(i * 1.99, 88.1) * 256;
      g = 90 + Math.floor(hash2(i * 2.23, 4.4) * 70);
      ctx.fillStyle = 'rgba(' + g + ',' + (g + 8) + ',' + (g + 10) + ',0.35)';
      ctx.fillRect(x, y, 1.4, 1.4);
    }
    var tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4; tex.encoding=THREE.sRGBEncoding;
    return tex;
  }

  function buildDiscGeometry() {
    var NS = 26; // span divisions
    var NC = 12; // chord divisions
    var positions = [];
    var normals = [];
    var uvs = [];
    var colors = [];
    var indices = [];
    var base = []; // {x,y,z,s,u,side} side 0 top, 1 bottom

    function shape(s, u) {
      var as = Math.abs(s);
      var lead = 0.45 * (1 - 0.92 * Math.pow(as, 2.6));
      var trail = -0.55 * (1 - 0.92 * Math.pow(as, 2.6));
      var x = lerp(lead, trail, u);
      var z = s * 0.9;
      var camber = 0.055 * (1 - Math.pow(2 * u - 1, 2)) * (1 - 0.45 * as * as);
      return { x: x, z: z, y: camber };
    }

    function addGrid(side) {
      var start = positions.length / 3;
      var si, ci, p;
      for (si = 0; si <= NS; si++) {
        var s = -1 + 2 * si / NS;
        for (ci = 0; ci <= NC; ci++) {
          var u = ci / NC;
          p = shape(s, u);
          var y = side === 0 ? p.y : p.y - 0.045;
          positions.push(p.x, y, p.z);
          normals.push(0, side === 0 ? 1 : -1, 0);
          uvs.push(0.5 + s * 0.48, u);
          if (side === 0) colors.push(1, 1, 1);
          else colors.push(0.92, 0.96, 0.95); // lighter underside
          base.push({ x: p.x, y: y, z: p.z, s: s, u: u, side: side });
        }
      }
      for (si = 0; si < NS; si++) {
        for (ci = 0; ci < NC; ci++) {
          var a = start + si * (NC + 1) + ci;
          var b = a + NC + 1;
          if (side === 0) indices.push(a, a + 1, b, b, a + 1, b + 1);
          else indices.push(a, b, a + 1, b, b + 1, a + 1);
        }
      }
      return start;
    }

    var topStart = addGrid(0);
    var topIndices=indices.length;
    var botStart = addGrid(1);
    var botIndices=indices.length-topIndices;

    // Closed edge: connect top perimeter to bottom perimeter.
    function edgeQuad(t1, t2, b1, b2, reverse) {
      if(reverse) indices.push(t1,t2,b1,t2,b2,b1); else indices.push(t1,b1,t2,t2,b1,b2);
    }
    var si, ci;
    // Leading edge (u=0)
    for (si = 0; si < NS; si++) {
      edgeQuad(topStart + si * (NC + 1), topStart + (si + 1) * (NC + 1),
               botStart + si * (NC + 1), botStart + (si + 1) * (NC + 1), true);
    }
    // Trailing edge (u=NC)
    for (si = 0; si < NS; si++) {
      edgeQuad(topStart + si * (NC + 1) + NC, topStart + (si + 1) * (NC + 1) + NC,
               botStart + si * (NC + 1) + NC, botStart + (si + 1) * (NC + 1) + NC);
    }
    // Tips (s=-1 and s=+1)
    for (ci = 0; ci < NC; ci++) {
      edgeQuad(topStart + ci, topStart + ci + 1, botStart + ci, botStart + ci + 1);
      var last = NS * (NC + 1);
      edgeQuad(topStart + last + ci, topStart + last + ci + 1, botStart + last + ci, botStart + last + ci + 1,true);
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.addGroup(0,topIndices,0);geo.addGroup(topIndices,botIndices,1);geo.addGroup(topIndices+botIndices,indices.length-topIndices-botIndices,0);
    geo.userData.base = base;
    geo.userData.topStart = topStart;
    geo.userData.botStart = botStart;
    geo.userData.NS = NS;
    geo.userData.NC = NC;
    return geo;
  }

  function buildTailGeometry() {
    var SEG = 22;
    var RAD = 4; // cross-section points
    var positions = [], normals = [], uvs = [], colors = [], indices = [];
    var base = [];
    var i, j;
    for (i = 0; i <= SEG; i++) {
      var f = i / SEG; // 0 at disc, 1 at tip
      var x = -0.48 - f * 1.12;
      var halfW = 0.055 * (1 - f * 0.85) + 0.004;
      var halfH = 0.028 * (1 - f * 0.8) + 0.002;
      var y = -0.02 * f;
      for (j = 0; j < RAD; j++) {
        var ang = j / RAD * Math.PI * 2;
        var px = x, py = y + Math.sin(ang) * halfH, pz = Math.cos(ang) * halfW;
        positions.push(px, py, pz);
        normals.push(0, Math.sin(ang), Math.cos(ang));
        uvs.push(f, j / RAD);
        colors.push(1, 1, 1);
        base.push({ x: px, y: py, z: pz, f: f, ang: ang });
      }
    }
    for (i = 0; i < SEG; i++) {
      for (j = 0; j < RAD; j++) {
        var a = i * RAD + j;
        var b = a + RAD;
        var j2 = (j + 1) % RAD;
        indices.push(a, i*RAD+j2, b, b, i*RAD+j2, (i+1)*RAD+j2);
      }
    }
    // Tip cap (fan to centre point).
    var tipIndex = positions.length / 3;
    positions.push(-0.48 - 1.12 - 0.02, -0.02, 0);
    normals.push(-1, 0, 0); uvs.push(1, 0.5); colors.push(1, 1, 1);base.push({x:-1.62,y:-0.02,z:0,f:1});
    var lastRow = SEG * RAD;
    for (j = 0; j < RAD; j++) {
      indices.push(lastRow + j, lastRow + ((j + 1) % RAD), tipIndex);
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.userData.base = base;
    geo.userData.SEG = SEG;
    geo.userData.RAD = RAD;
    return geo;
  }

  function create(scene, terrain) {
    var tex = makeTexture();
    var mat = new THREE.MeshPhysicalMaterial({
      map: tex, roughnessMap: tex, roughness: 0.82, metalness: 0.0,
      vertexColors: true, side: THREE.FrontSide,
      clearcoat: 0.12, clearcoatRoughness: 0.7
    });
    var eyeMat = new THREE.MeshStandardMaterial({ color: 0x1a1c1a, roughness: 0.25, metalness: 0.1 });
    var gillMat = new THREE.MeshStandardMaterial({ color: 0x8a948e, roughness: 0.9 });

    var group = new THREE.Group();
    group.name = 'LFCoastRay';
    var root = new THREE.Group();
    root.name = 'LFCoastRayRoot';
    group.add(root);

    var discGeo = buildDiscGeometry();
    var underside = new THREE.MeshStandardMaterial({color:0xc9c8b7,roughness:0.9,side:THREE.FrontSide});
    var disc = new THREE.Mesh(discGeo, [mat,underside]);
    disc.name = 'rayDisc';
    root.add(disc);

    var tailGeo = buildTailGeometry();
    var tail = new THREE.Mesh(tailGeo, mat);
    tail.name = 'rayTail';
    root.add(tail);

    // Paired dorsal eye bulges.
    var eyeGeo = new THREE.SphereGeometry(0.032, 12, 10);
    var eyeL = new THREE.Mesh(eyeGeo, eyeMat);
    eyeL.position.set(0.30, 0.055, 0.11); eyeL.scale.set(1, 0.65, 1.25);
    var eyeR = new THREE.Mesh(eyeGeo, eyeMat);
    eyeR.position.set(0.30, 0.055, -0.11); eyeR.scale.set(1, 0.65, 1.25);
    root.add(eyeL); root.add(eyeR);

    // Small underside gill details (thin arcs approximated by short boxes).
    var gillGeo = new THREE.BoxGeometry(0.09, 0.006, 0.008);
    var gi;
    for (gi = 0; gi < 5; gi++) {
      var gL = new THREE.Mesh(gillGeo, gillMat);
      gL.position.set(-0.12 - gi * 0.018, -0.055, 0.09);
      gL.rotation.y = 0.25;
      var gR = new THREE.Mesh(gillGeo, gillMat);
      gR.position.set(-0.12 - gi * 0.018, -0.055, -0.09);
      gR.rotation.y = -0.25;
      root.add(gL); root.add(gR);
    }

    // ---- Coral AABBs (built once) ----
    var grid = new Map();
    var CELL = 4;
    var _m = new THREE.Matrix4();
    var _mw = new THREE.Matrix4();
    var _v = new THREE.Vector3();
    var _bb = new THREE.Box3();
    var coralCount = 0;

    function gridKey(cx, cz) { return cx + ',' + cz; }
    function addToGrid(aabb) {
      var x0 = Math.floor(aabb.min.x / CELL), x1 = Math.floor(aabb.max.x / CELL);
      var z0 = Math.floor(aabb.min.z / CELL), z1 = Math.floor(aabb.max.z / CELL);
      for (var cx = x0; cx <= x1; cx++) for (var cz = z0; cz <= z1; cz++) {
        var k = gridKey(cx, cz);
        var arr = grid.get(k);
        if (!arr) { arr = []; grid.set(k, arr); }
        arr.push(aabb);
      }
    }

    if (scene && scene.children) {
      for (var ci = 0; ci < scene.children.length; ci++) {
        var mesh = scene.children[ci];
        if (!mesh || !mesh.isInstancedMesh) continue;
        if (!/^LFCoastCoral-/.test(mesh.name || '')) continue;
        if (!mesh.geometry || !mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        var bb = mesh.geometry.boundingBox;
        if (!bb) continue;
        mesh.updateMatrixWorld(true);
        var count = mesh.count || 0;
        for (var inst = 0; inst < count; inst++) {
          mesh.getMatrixAt(inst, _m);
          _mw.multiplyMatrices(mesh.matrixWorld, _m);
          _bb.makeEmpty();
          var corner;
          for (corner = 0; corner < 8; corner++) {
            _v.set((corner & 1) ? bb.max.x : bb.min.x,
                   (corner & 2) ? bb.max.y : bb.min.y,
                   (corner & 4) ? bb.max.z : bb.min.z);
            _v.applyMatrix4(_mw);
            _bb.expandByPoint(_v);
          }
          addToGrid(_bb.clone());
          coralCount++;
        }
      }
    }

    function depthAt(x, z) {
      if (!terrain || typeof terrain.heightAt !== 'function') return 4;
      return -terrain.heightAt(x, z);
    }
    function collides(x, z, margin, minY) {
      var cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
      // Check neighbouring cells (margin < CELL, but be safe with 1 ring).
      for (var dx = -1; dx <= 1; dx++) for (var dz = -1; dz <= 1; dz++) {
        var arr = grid.get(gridKey(cx + dx, cz + dz));
        if (!arr) continue;
        for (var i = 0; i < arr.length; i++) {
          var b = arr[i];
          if (b.max.y > minY && x > b.min.x - margin && x < b.max.x + margin &&
              z > b.min.z - margin && z < b.max.z + margin) return true;
        }
      }
      return false;
    }

    // ---- Deterministic path selection ----
    var path = { cx: 80, cz: 0, rx: 5, rz: 3.5, speed: 0.5, fallback: true, samples: 128, coralCount: coralCount };

    function evaluate(cx, cz, rx, rz) {
      var i, a, x, z, d;
      var shallow = 0, deep = 0, badDepth = 0;
      for (i = 0; i < 128; i++) {
        a = i / 128 * Math.PI * 2;
        x = cx + Math.cos(a) * rx;
        z = cz + Math.sin(a) * rz;
        d = depthAt(x, z);
        // Glide above the reef when seabed is deeper, keeping the whole disc and tail clear.
        if (collides(x,z,2.0+Math.max(rx,rz)*Math.PI/128,Math.max(-1.1,-d+1.15)-0.45)) return null;
        if (d < 2.2 || d > 7) badDepth++;
        else if (d > 5.5) deep++;
        if (d < 2.2) shallow++;
      }
      if (badDepth > 0) return null;
      // Prefer depth < 7 and 2.2..5.5: score by deep count.
      return { cx: cx, cz: cz, rx: rx, rz: rz, deep: deep, shallow: shallow };
    }

    var candidates = [];
    var cx, cz, ri, rj;
    var radii = [[5, 3.5], [4.5, 3], [4, 3], [5.5, 3.5], [3.5, 2.5], [6, 4], [4, 2.5]];
    for (cx = 25; cx <= 65; cx += 5) {
      for (cz = -25; cz <= 25; cz += 5) {
        for (ri = 0; ri < radii.length; ri++) {
          var r = evaluate(cx, cz, radii[ri][0], radii[ri][1]);
          if (r) candidates.push(r);
        }
      }
    }
    if (candidates.length) {
      candidates.sort(function (a, b) {
        return (a.deep - b.deep) || (a.cx - b.cx) || (a.cz - b.cz) || (a.rx - b.rx);
      });
      var best = candidates[0];
      path.cx = best.cx; path.cz = best.cz; path.rx = best.rx; path.rz = best.rz;
      path.fallback = false;
    } else {
      var found = false;
      for (cx = 60; cx <= 100 && !found; cx += 5) {
        for (cz = -20; cz <= 20 && !found; cz += 5) {
          for (ri = 0; ri < radii.length && !found; ri++) {
            var r2 = evaluate(cx, cz, radii[ri][0], radii[ri][1]);
            if (r2) { path.cx = cx; path.cz = cz; path.rx = radii[ri][0]; path.rz = radii[ri][1]; path.fallback = true; found = true; }
          }
        }
      }
    }
    if (!candidates.length && !found) throw Error("No verified ray route");
    path.speed = 0.5;
    path.samples = 128;
    path.coralCount = coralCount;

    var dry = false;
    var _pos = new THREE.Vector3();
    var _prev = new THREE.Vector3();
    var _next = new THREE.Vector3();
    var phase = 0;

    function update(t) {
      if (typeof t !== 'number' || !isFinite(t)) t = 0;
      var avgR = 0.5 * (path.rx + path.rz);
      var angSpeed = path.speed / Math.max(avgR, 0.001);
      var a = t * angSpeed;
      var x = path.cx + Math.cos(a) * path.rx;
      var z = path.cz + Math.sin(a) * path.rz;
      var bed = (terrain && typeof terrain.heightAt === 'function') ? terrain.heightAt(x, z) : -4;
      var bob = Math.sin(t * 0.9) * 0.03 + Math.sin(t * 0.37) * 0.02;
      var y = Math.max(bed + 1.15, -1.1) + bob;
      root.position.set(x, y, z);

      // Heading from tangent (deterministic, no frame dependence).
      var da = 0.01;
      _prev.set(path.cx + Math.cos(a - da) * path.rx, 0, path.cz + Math.sin(a - da) * path.rz);
      _next.set(path.cx + Math.cos(a + da) * path.rx, 0, path.cz + Math.sin(a + da) * path.rz);
      var heading = Math.atan2(-(_next.z - _prev.z), (_next.x - _prev.x));
      // Local +X forward: rotate so +X aligns with tangent.
      root.rotation.y = heading;
      // Gentle bank on curving motion.
      root.rotation.z = Math.sin(a) * 0.08;

      // Glide modulation: bursts and glides, frequency ~0.9 Hz.
      var glide = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 0.37 + 1.2));
      var amp = 0.16 * glide + 0.03;
      var freq = 0.9;
      phase = t * Math.PI * 2 * freq;

      // Deform disc in place.
      var dp = discGeo.attributes.position;
      var base = discGeo.userData.base;
      var i, b, env, off;
      for (i = 0; i < base.length; i++) {
        b = base[i];
        env = smoothstep(0.12, 0.55, Math.abs(b.s));
        off = amp * env * Math.sin(phase - Math.abs(b.s) * 2.4 - b.u * 1.3);

        dp.setXYZ(i, b.x, b.y + off, b.z);
      }
      dp.needsUpdate = true;
      discGeo.computeVertexNormals();

      // Deform tail in place: smooth lateral undulation following body.
      var tp = tailGeo.attributes.position;
      var tbase = tailGeo.userData.base;
      for (i = 0; i < tbase.length; i++) {
        b = tbase[i];
        var lat = Math.sin(phase * 0.85 - b.f * 3.2) * 0.10 * b.f * (0.4 + 0.6 * glide);
        var lift = Math.sin(phase - b.f * 2.0) * 0.02 * b.f;
        tp.setXYZ(i, b.x, b.y + lift, b.z + lat);
      }
      tp.needsUpdate = true;
      tailGeo.computeVertexNormals();

      _pos.set(x, y, z);
    }

    function setDry(d) {
      dry = !!d;
      group.visible = !dry;
    }

    function snapshot() {
      var p = root.position;
      var dp = discGeo.attributes.position;
      var tipIdx = discGeo.userData.topStart + discGeo.userData.NS * (discGeo.userData.NC + 1) + Math.floor(discGeo.userData.NC / 2);
      var wingTipY = dp.getY(tipIdx) + p.y;
      var bed = (terrain && typeof terrain.heightAt === 'function') ? terrain.heightAt(p.x, p.z) : -4;
      var heading = 0;
      var avgR = 0.5 * (path.rx + path.rz);
      var a = (phase / (Math.PI * 2 * 0.9)) * (path.speed / Math.max(avgR, 0.001));
      // Recompute heading deterministically from stored position via ellipse angle.
      var ang = Math.atan2((p.z - path.cz) / Math.max(path.rz, 0.001), (p.x - path.cx) / Math.max(path.rx, 0.001));
      heading = Math.atan2(Math.cos(ang) * path.rz, -Math.sin(ang) * path.rx);
      return {
        x: p.x, y: p.y, z: p.z,
        heading: heading,
        visible: group.visible,
        dry: dry,
        finite: isFinite(p.x) && isFinite(p.y) && isFinite(p.z),
        phase: phase,
        wingTipY: wingTipY,
        bedClearance: p.y - bed,
        path: { cx: path.cx, cz: path.cz, rx: path.rx, rz: path.rz, speed: path.speed, fallback: path.fallback, samples: path.samples, coralCount: path.coralCount }
      };
    }

    if (scene) scene.add(group);
    update(0);
    return { group: group, ray: root, update: update, setDry: setDry, snapshot: snapshot };
  }

  window.LFCoast = window.LFCoast || {};
  window.LFCoast.ray = { create: create };
})();
