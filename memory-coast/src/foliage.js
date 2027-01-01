(function () {
  'use strict';

  var NS = (window.LFCoast = window.LFCoast || {});
  var THREE = window.THREE;

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function finite(v, fb) { return (typeof v === 'number' && isFinite(v)) ? v : fb; }

  function terrainHeight(terrain, x, z) {
    try {
      if (terrain && typeof terrain.heightAt === 'function') return finite(terrain.heightAt(x, z), 0);
      if (terrain && typeof terrain.height === 'function') return finite(terrain.height(x, z), 0);
      if (terrain && typeof terrain.getHeight === 'function') return finite(terrain.getHeight(x, z), 0);
      if (terrain && typeof terrain.sampleHeight === 'function') return finite(terrain.sampleHeight(x, z), 0);
    } catch (e) {}
    return 0;
  }
  function shoreDist(terrain, x, z) {
    try {
      if (terrain && typeof terrain.shoreDist === 'function') return finite(terrain.shoreDist(x, z), 0);
    } catch (e) {}
    return 0;
  }
  function shoreXFor(terrain, z) {
    try {
      if (terrain && typeof terrain.shoreX === 'function') return finite(terrain.shoreX(z), -20);
      if (terrain && typeof terrain.shoreXAt === 'function') return finite(terrain.shoreXAt(z), -20);
    } catch (e) {}
    // Fallback: binary search shoreDist == 0 between -120 and 40
    var lo = -120, hi = 40;
    for (var i = 0; i < 24; i++) {
      var mid = (lo + hi) * 0.5;
      if (shoreDist(terrain, mid, z) < 0) lo = mid; else hi = mid;
    }
    return (lo + hi) * 0.5;
  }

  function makeLeafGeometry(rng) {
    // Simple tapered, curved leaf: 4x2 plane, tip narrowed, bent along length.
    var geo = new THREE.PlaneGeometry(0.28, 0.85, 2, 4);
    geo.translate(0, 0.425, 0);
    var pos = geo.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i), y = pos.getY(i);
      var t = clamp(y / 0.85, 0, 1);
      var taper = Math.sin(Math.PI * Math.min(1, 0.15 + t * 0.85)) * (1 - t * 0.55);
      pos.setX(i, x * taper * 1.6);
      pos.setZ(i, Math.sin(t * 2.2) * 0.14 + (x * x) * 0.35); // curve + V-fold
    }
    geo.computeVertexNormals();
    return geo;
  }

  function makeCanopyTexture(rng) {
    var S = 512;
    var cv = document.createElement('canvas'); cv.width = S; cv.height = S;
    var ctx = cv.getContext('2d');
    ctx.fillStyle = '#7a7a7a'; ctx.fillRect(0, 0, S, S);
    // Hundreds of tiny overlapping leaf ellipses: grayscale mottling only.
    for (var i = 0; i < 2600; i++) {
      var x = rng() * S, y = rng() * S;
      var rx = 3 + rng() * 9, ry = 2 + rng() * 5;
      var g = 55 + ((rng() * 150) | 0);
      ctx.fillStyle = 'rgb(' + g + ',' + g + ',' + g + ')';
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, rng() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    // Fine highlights / shadow speckles.
    for (var j = 0; j < 2200; j++) {
      var hx = rng() * S, hy = rng() * S;
      var hv = rng() < 0.5 ? 190 + ((rng() * 60) | 0) : 25 + ((rng() * 45) | 0);
      ctx.fillStyle = 'rgba(' + hv + ',' + hv + ',' + hv + ',0.55)';
      ctx.fillRect(hx, hy, 1 + rng() * 2.5, 1 + rng() * 2.5);
    }
    var tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 3);
    if (tex.encoding !== undefined && THREE.sRGBEncoding !== undefined) tex.encoding = THREE.LinearEncoding;
    tex.anisotropy = 4;
    return tex;
  }

  function deformIcosahedron(rng) {
    // Deterministic angular noise from normalized direction only: shared
    // positions (same direction) deform identically, so no cracks/splits.
    var geo = new THREE.IcosahedronGeometry(1, 3);
    var pos = geo.attributes.position;
    var v = new THREE.Vector3();
    var nrm = new THREE.Vector3();
    for (var i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      nrm.copy(v).normalize();
      var a = Math.atan2(nrm.z, nrm.x);
      var lobe = 1
        + 0.13 * Math.sin(a * 3 + nrm.y * 2.1)
        + 0.09 * Math.sin(a * 5 - nrm.y * 3.7 + 1.3)
        + 0.07 * Math.sin(nrm.x * 4.3 + nrm.z * 3.1)
        + 0.05 * Math.sin(nrm.y * 6.2 + a * 2.0)
        + 0.04 * Math.sin((nrm.x + nrm.z) * 7.5 - nrm.y * 2.4);
      v.multiplyScalar(lobe);
      if (v.y < -0.55) v.y = -0.55 - ( -0.55 - v.y ) * 0.35; // flatten bottom smoothly
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    // Smooth radial normals: normalize deformed position (shape-adjusted).
    var normals = geo.attributes.normal;
    for (var k = 0; k < pos.count; k++) {
      v.fromBufferAttribute(pos, k);
      v.normalize();
      normals.setXYZ(k, v.x, v.y, v.z);
    }
    normals.needsUpdate = true;
    return geo;
  }

  // Instance a loaded GLTF: one InstancedMesh per source mesh.
  // matrix = placement * normalize * sourceMesh.matrixWorld
  function instanceGltf(root, placements, rng) {
    if (!root || !placements || !placements.length) return 0;
    try { root.updateMatrixWorld(true); } catch (e) {}
    var box = new THREE.Box3().setFromObject(root);
    if (!isFinite(box.min.x) || box.isEmpty()) return 0;
    var size = new THREE.Vector3(); box.getSize(size);
    var center = new THREE.Vector3(); box.getCenter(center);
    var groundY = box.min.y;
    var baseScale = Math.max(size.y, 0.001);

    var meshes = [];
    root.traverse(function (o) { if (o && o.isMesh && o.geometry) meshes.push(o); });
    if (!meshes.length) return 0;

    var dummy = new THREE.Object3D();
    var normalize = new THREE.Matrix4();
    var placement = new THREE.Matrix4();
    var tmp = new THREE.Matrix4();
    var total = 0;

    meshes.forEach(function (src) {
      var mat = src.material;
      if (Array.isArray(mat)) mat = mat[0];
      if (!mat) return;
      var m = mat.clone ? mat.clone() : mat;
      try {
        m.envMapIntensity = 0.4; if (m.color) m.color.multiplyScalar(0.68);
        m.needsUpdate = true;
      } catch (e) {}
      var inst = new THREE.InstancedMesh(src.geometry, m, placements.length);
      inst.castShadow = true; inst.receiveShadow = true;
      inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      placements.forEach(function (p, idx) {
        // normalize: move ground-center to origin, scale to unit height
        normalize.compose(
          new THREE.Vector3(-center.x/baseScale, -groundY/baseScale, -center.z/baseScale),
          new THREE.Quaternion(),
          new THREE.Vector3(1 / baseScale, 1 / baseScale, 1 / baseScale)
        );
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(p.pitch || 0, p.yaw || 0, p.roll || 0);
        dummy.scale.setScalar(p.scale || 1);
        dummy.updateMatrix();
        placement.copy(dummy.matrix);
        tmp.multiplyMatrices(placement, normalize);
        tmp.multiply(src.matrixWorld);
        inst.setMatrixAt(idx, tmp);
      });
      inst.instanceMatrix.needsUpdate = true;
      inst.frustumCulled = false;
      // Add to scene via parent of root's parent chain handled by caller: attach to scene root group
      inst.userData.isVegetationInstance = true;
      root.parent ? root.parent.add(inst) : null;
      // Caller re-parents: store on inst for collection
      inst.userData._srcMesh = src;
      total += placements.length;
      // Keep reference list on root for caller to move into scene
      (root.userData._instancedMeshes = root.userData._instancedMeshes || []).push(inst);
    });
    return total;
  }

  function loadGltf(url) {
    return new Promise(function (resolve) {
      var Loader = THREE && (THREE.GLTFLoader || (window.GLTFLoader));
      if (!Loader) { resolve(null); return; }
      try {
        var loader = new Loader();
        loader.load(url, function (g) { resolve(g && g.scene ? g.scene : (g || null)); },
          undefined, function () { resolve(null); });
      } catch (e) { resolve(null); }
    });
  }

  NS.foliage = {
    populate: async function (scene, terrain) {
      if (!scene || !THREE) return { count: 0, palms: 0, hero: 0, instances: 0 };
      var rng = mulberry32(1337);
      var group = new THREE.Group();
      group.name = 'LFCoastFoliage';
      scene.add(group);

      var instances = 0, palms = 0, hero = 0;

      // ---------- Procedural forest: clustered jittered grid ----------
      // Cluster centres bias density (not uniform rows)
      var clusters = [];
      for (var c = 0; c < 26; c++) {
        clusters.push({ x: -105 + rng() * 85, z: -120 + rng() * 240, r: 12 + rng() * 22, w: 0.6 + rng() * 0.9 });
      }
      function clusterDensity(x, z) {
        var d = 0.35;
        for (var i = 0; i < clusters.length; i++) {
          var dx = x - clusters[i].x, dz = z - clusters[i].z;
          var dist = Math.sqrt(dx * dx + dz * dz);
          if (dist < clusters[i].r) d += clusters[i].w * (1 - dist / clusters[i].r);
        }
        return d;
      }

      var useLOD = !!(NS.forestLOD && !new URLSearchParams(location.search).has("proceduralForest"));
      var trees = [];
      var maxTrees = useLOD ? 800 : 400;
      var spacingBase = useLOD ? 2.9 : 4.1; // 2.75-3m effective in LOD mode
      var rowIndex = 0;
      for (var gx = -20; gx >= -105; gx -= spacingBase, rowIndex++) {
        // Alternate row offset breaks straight grid lines; deterministic via rowIndex.
        var rowOffset = (rowIndex % 2) * spacingBase * 0.5;
        for (var gz = -120 + rowOffset; gz <= 120; gz += spacingBase) {
          var jitter = useLOD ? 1.35 + rng() * 1.1 : 1.6 + rng() * 1.2;
          var x = gx + (rng() - 0.5) * jitter * 2;
          var z = gz + (rng() - 0.5) * jitter * 2;
          if (x < -106 || x > -19 || z < -121 || z > 121) continue;
          var d = shoreDist(terrain, x, z);
          if (d >= -10.5) continue; // no beach / shoreline trees; jagged edge from jitter + density falloff
          var accept;
          if (useLOD) {
            // Dense 15-30m belt behind shoreline (d -15..-30), still dense to -40,
            // thinning far inland so canopy stays coastal and irregular.
            var inland = -d;
            var belt = inland <= 40 ? 1.0 : inland <= 70 ? 0.72 : 0.5;
            accept = clamp(clusterDensity(x, z) * 0.35 + belt * 0.65, 0.45, 1);
            if (rng() > accept) continue;
          } else {
            if (rng() > clamp(clusterDensity(x, z), 0.25, 1)) continue; // gaps / clustering
          }
          if (trees.length >= maxTrees) break;
          var h, w;
          if (useLOD && rng() < 0.16) {
            h = 2.3 + rng() * 0.9;       // understory 2.3-3.2m fills gaps
            w = 2.5 + rng() * 1.2;
          } else if (useLOD) {
            h = 4 + rng() * 5;           // canopy 4-9m
            w = 4.0 + rng() * 2.5;
          } else {
            h = 3 + rng() * 4;           // 3-7m (original fallback)
            w = 4.0 + rng() * 2.5;       // 4.0-6.5m
          }
          trees.push({ x: x, z: z, y: terrainHeight(terrain, x, z), h: h, w: w, yaw: rng() * Math.PI * 2, lean: (rng() - 0.5) * 0.12 });
        }
        if (trees.length >= maxTrees) break;
      }

      var lod = NS.forestLOD && !new URLSearchParams(location.search).has("proceduralForest") ? await NS.forestLOD.populate(group,trees,terrain) : null;
      var dummy = new THREE.Object3D();
      if(lod) instances += lod.instances;
      if(!lod){
      // Trunks: shared InstancedMesh
      if (trees.length) {
        var trunkGeo = new THREE.CylinderGeometry(0.09, 0.16, 1, 6, 1);
        trunkGeo.translate(0, 0.5, 0);
        var trunkMat = new THREE.MeshStandardMaterial({ color: 0x5a4632, roughness: 0.95, metalness: 0, envMapIntensity: 0.15 });
        var trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length);
        var dummy = new THREE.Object3D();
        trees.forEach(function (t, i) {
          dummy.position.set(t.x, t.y - 0.1, t.z);
          dummy.rotation.set(t.lean, t.yaw, t.lean * 0.6);
          dummy.scale.set(1, t.h * 0.62, 1);
          dummy.updateMatrix();
          trunks.setMatrixAt(i, dummy.matrix);
        });
        trunks.castShadow = true; trunks.receiveShadow = true;
        trunks.frustumCulled = false;
        trunks.instanceMatrix.needsUpdate = true;
        group.add(trunks); instances += trees.length;
      }

      // Canopy clumps: several deformed icosahedra per tree, 3 batches by shade
      var canopyTexture = makeCanopyTexture(mulberry32(2341));
      var CLUMPS_PER_TREE = 4;
      var clumpCount = trees.length * CLUMPS_PER_TREE;
      if (clumpCount) {
        var batches = [
          { color: new THREE.Color(0x3a5c22), count: 0 }, // shaded interior: olive, not black
          { color: new THREE.Color(0x5d7f2e), count: 0 },
          { color: new THREE.Color(0x8aa843), count: 0 }  // sunlit yellow-green top
        ];
        // 12-16 small subcrowns per tree, layered over crown ellipsoid from trunk up.
        var clumpData = [];
        trees.forEach(function (t) {
          var nClumps = 12 + ((rng() * 5) | 0);
          for (var k = 0; k < nClumps; k++) {
            var layer = k / Math.max(1, nClumps - 1); // 0=low, 1=top
            var ang = rng() * Math.PI * 2;
            var radFrac = Math.sqrt(rng()) * (1 - layer * 0.45); // wider at base, narrower at top
            var isTop = layer > 0.75;
            var batchIdx = isTop ? (rng() < 0.65 ? 2 : 1) : (rng() < 0.45 ? 0 : 1);
            batches[batchIdx].count++;
            clumpData.push({
              x: t.x + Math.cos(ang) * radFrac * t.w * 0.5,
              y: t.y + t.h * (0.55 + layer * 0.42) + (rng() - 0.5) * 0.35,
              z: t.z + Math.sin(ang) * radFrac * t.w * 0.5,
              s: t.w * (0.20 + rng() * 0.14) * (1 - layer * 0.15), // ~0.8-1.4m subcrowns
              yaw: rng() * Math.PI * 2, batch: batchIdx, top: isTop
            });
          }
        });
        batches.forEach(function (b, bi) {
          if (!b.count) return;
          var geo = deformIcosahedron(rng);
          var mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0, map: canopyTexture, bumpMap: canopyTexture, bumpScale: 0.15, envMapIntensity: 0.45 });
          var mesh = new THREE.InstancedMesh(geo, mat, b.count);
          var idx = 0, col = new THREE.Color();
          clumpData.forEach(function (cd) {
            if (cd.batch !== bi) return;
            dummy.position.set(cd.x, cd.y, cd.z);
            dummy.rotation.set(0, cd.yaw, 0);
            dummy.scale.set(cd.s, cd.s * (0.72 + rng() * 0.2), cd.s);
            dummy.updateMatrix();
            mesh.setMatrixAt(idx, dummy.matrix);
            col.copy(b.color).offsetHSL((rng() - 0.5) * 0.03, (rng() - 0.5) * 0.08, (rng() - 0.5) * 0.07);
            mesh.setColorAt(idx, col.convertSRGBToLinear());
            idx++;
          });
          mesh.castShadow = true; mesh.receiveShadow = true;
          mesh.frustumCulled = false;
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
          group.add(mesh); instances += b.count;
        });
      }

      // Leaf cards: dense small broadleaf cards on the outer surface of every
      // canopy subcrown (clumpData). Replaces giant spiky leaves / smooth
      // topiary silhouette with a frayed, layered leaf shell.
      if (typeof clumpData !== 'undefined' && clumpData.length) {
        // One small curved oval leaf: 2x2 PlaneGeometry = 8 triangles.
        // Length along +Y (unit), width along X, slight V-fold + lengthwise curl.
        var leafGeo = new THREE.PlaneGeometry(0.62, 1.0, 2, 2);
        leafGeo.translate(0, 0.5, 0);
        var lp = leafGeo.attributes.position;
        for (var li = 0; li < lp.count; li++) {
          var lx0 = lp.getX(li), ly0 = lp.getY(li);
          var lt = clamp(ly0, 0, 1);
          // Oval/broadleaf taper: widest ~35% up, pointed tip, narrow base.
          var taper = Math.sin(Math.PI * clamp(0.12 + lt * 0.88, 0, 1));
          lp.setX(li, lx0 * (0.25 + 0.75 * taper));
          lp.setZ(li, Math.sin(lt * 2.4) * 0.07 + lx0 * lx0 * 0.22);
        }
        leafGeo.computeVertexNormals();
        // Procedural grayscale leaf-vein texture (no external asset needed).
        var lc = document.createElement('canvas'); lc.width = 128; lc.height = 128;
        var lctx = lc.getContext('2d');
        lctx.fillStyle = '#8a8a8a'; lctx.fillRect(0, 0, 128, 128);
        for (var lv = 0; lv < 900; lv++) {
          var gv = 90 + ((rng() * 110) | 0);
          lctx.fillStyle = 'rgb(' + gv + ',' + gv + ',' + gv + ')';
          lctx.fillRect(rng() * 128, rng() * 128, 1 + rng() * 3, 1 + rng() * 3);
        }
        lctx.strokeStyle = 'rgba(40,40,40,0.85)'; lctx.lineWidth = 2;
        lctx.beginPath(); lctx.moveTo(64, 128); lctx.lineTo(64, 0); lctx.stroke();
        lctx.lineWidth = 1; lctx.strokeStyle = 'rgba(50,50,50,0.6)';
        for (var vein = 1; vein <= 6; vein++) {
          var vy = 128 - vein * 19;
          lctx.beginPath(); lctx.moveTo(64, vy); lctx.lineTo(8, vy - 12); lctx.stroke();
          lctx.beginPath(); lctx.moveTo(64, vy); lctx.lineTo(120, vy - 12); lctx.stroke();
        }
        var leafTex = new THREE.CanvasTexture(lc);
        leafTex.wrapS = leafTex.wrapT = THREE.RepeatWrapping;
        if (leafTex.encoding !== undefined && THREE.sRGBEncoding !== undefined) leafTex.encoding = THREE.LinearEncoding;
        leafTex.anisotropy = 4;
        var leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0, map: leafTex, side: THREE.DoubleSide, envMapIntensity: 0.2 });
        // Deterministic 30 leaves per subcrown, hard-clamped.
        var LEAVES_PER_CLUMP = 30;
        var leafCount = Math.min(180000, clumpData.length * LEAVES_PER_CLUMP);
        var leaves = new THREE.InstancedMesh(leafGeo, leafMat, leafCount);
        var lcol = new THREE.Color();
        var placed = 0;
        for (var ci = 0; ci < clumpData.length && placed < leafCount; ci++) {
          var cd = clumpData[ci];
          var yScale = 0.72 + rng() * 0.2; // matches canopy clump squash
          for (var k = 0; k < LEAVES_PER_CLUMP && placed < leafCount; k++) {
            // Direction on ellipsoid: cover top and sides, sparse underside.
            var theta = rng() * Math.PI * 2;
            var cosPhi = -0.35 + rng() * 1.35; // -0.35 (low side) .. 1.0 (top)
            cosPhi = clamp(cosPhi, -0.35, 1);
            var sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
            var dx = Math.cos(theta) * sinPhi, dy = cosPhi, dz = Math.sin(theta) * sinPhi;
            var shell = 0.90 + rng() * 0.14; // 0.90-1.04 of clump radius
            dummy.position.set(
              cd.x + dx * cd.s * shell,
              cd.y + dy * cd.s * yScale * shell,
              cd.z + dz * cd.s * shell
            );
            // Tangential: leaf length roughly follows surface, yaw from azimuth,
            // pitch lifts top leaves up / side leaves outward, plus jitter.
            var yaw = Math.atan2(dz, dx) + Math.PI / 2 + (rng() - 0.5) * 0.9;
            dummy.rotation.set(
              -dy * 0.9 + (rng() - 0.5) * 0.7,
              yaw,
              (rng() - 0.5) * 0.9
            );
            var len = 0.15 + rng() * 0.12; // 0.15-0.27 m, never giant
            dummy.scale.set(len * (0.55 + rng() * 0.15), len, 1);
            dummy.updateMatrix();
            leaves.setMatrixAt(placed, dummy.matrix);
            // Olive greens, darker low / shaded, lighter on top; no neon.
            var topness = clamp((dy + 0.35) / 1.35, 0, 1);
            lcol.setHSL(
              0.22 + rng() * 0.06,
              0.34 + rng() * 0.16,
              lerp(0.11, 0.26, topness) + (rng() - 0.5) * 0.04
            );
            leaves.setColorAt(placed, lcol.convertSRGBToLinear());
            placed++;
          }
        }
        leaves.count = placed;
        leaves.castShadow = false; leaves.receiveShadow = true;
        leaves.frustumCulled = false;
        leaves.instanceMatrix.needsUpdate = true;
        if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
        group.add(leaves); instances += placed;
      }

      }
      // ---------- Palms along forest edge (instanced GLTF) ----------
      var palmPlacements = [];
      // 50-60 palms in 10 deterministic clusters with natural gaps between
      // clusters, rather than identical spacing along the shore.
      var palmClusterCenters = [];
      for (var pci = 0; pci < 10; pci++) {
        palmClusterCenters.push(-108 + pci * 24 + (rng() - 0.5) * 9);
      }
      palmClusterCenters.forEach(function (centerZ) {
        var clusterCount = 5 + (rng() < 0.5 ? 1 : 0); // 5-6 per cluster: 50-60 total
        for (var pi = 0; pi < clusterCount; pi++) {
          var pz = clamp(centerZ + (rng() - 0.5) * 14, -115, 115);
          // ~45% near the forest edge (shoreDist -8..-13), rest inland (-15..-22).
          var nearEdge = rng() < 0.45;
          var inset = nearEdge ? 8 + rng() * 5 : 15 + rng() * 7;
          var px = shoreXFor(terrain, pz) - inset;
          // Safety: never in water / on the beach; keep at least 6m inset.
          var pd = shoreDist(terrain, px, pz);
          if (pd > -6) px -= (pd + 7);
          palmPlacements.push({
            x: px, y: terrainHeight(terrain, px, pz), z: pz,
            yaw: rng() * Math.PI * 2, pitch: (rng() - 0.5) * 0.16, roll: (rng() - 0.5) * 0.22,
            scale: 9 + rng() * 7 // 9-16m, taller than common canopy
          });
        }
      });
      if (NS.palms && !new URLSearchParams(location.search).has('legacyPalms')) {
        palms = NS.palms.populate(group, palmPlacements);
        instances += palms * 3;
      }
      var palmRoot = palms ? null : await loadGltf('assets/photoreal/coconut-palm.glb');
      if (palmRoot) {
        var holder = new THREE.Group(); holder.name = 'palmSource'; group.add(holder);
        holder.add(palmRoot);
        var n = instanceGltf(palmRoot, palmPlacements, rng);
        // Move generated InstancedMeshes into group (they were added to holder)
        (palmRoot.userData._instancedMeshes || []).forEach(function (m) { group.add(m); });
        holder.remove(palmRoot);
        if (n > 0) { palms = palmPlacements.length; instances += n; }
      }
      if (!palms) {
        // Procedural fallback palms: instanced trunk + frond clumps (still counted)
        var pTrunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.2, 1, 7, 4), new THREE.MeshStandardMaterial({ color: 0x6b5138, roughness: 0.95, envMapIntensity: 0.15 }), palmPlacements.length);
        var pGeo = deformIcosahedron(rng); pGeo.scale(1, 0.35, 1);
        var pCan = new THREE.InstancedMesh(pGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, envMapIntensity: 0.15 }), palmPlacements.length);
        palmPlacements.forEach(function (p, i) {
          dummy.position.set(p.x, p.y, p.z); dummy.rotation.set(p.pitch, p.yaw, p.roll);
          dummy.scale.set(1, p.scale, 1); dummy.updateMatrix(); pTrunk.setMatrixAt(i, dummy.matrix);
          dummy.position.set(p.x, p.y + p.scale, p.z); dummy.scale.setScalar(1.6 + rng() * 0.6);
          dummy.updateMatrix(); pCan.setMatrixAt(i, dummy.matrix);
          pCan.setColorAt(i, new THREE.Color().setHSL(0.27, 0.5, 0.18 + rng() * 0.08));
        });
        pTrunk.castShadow = pTrunk.receiveShadow = true;
        pCan.castShadow = pCan.receiveShadow = true;
        pTrunk.frustumCulled = false;
        pCan.frustumCulled = false;
        group.add(pTrunk, pCan); palms = palmPlacements.length; instances += palmPlacements.length * 2;
      }

      // ---------- Hero plants (4-6, instanced per source mesh) ----------
      var heroDefs = [
        { url: 'assets/photoreal/pachira_aquatica_01/pachira_aquatica_01_1k.gltf', scale: 2.2 },
        { url: 'assets/photoreal/anthurium_botany_01/anthurium_botany_01_1k.gltf', scale: 1.1 },
        { url: 'assets/photoreal/pachira_aquatica_01/pachira_aquatica_01_1k.gltf', scale: 1.8 },
        { url: 'assets/photoreal/anthurium_botany_01/anthurium_botany_01_1k.gltf', scale: 0.9 },
        { url: 'assets/photoreal/pachira_aquatica_01/pachira_aquatica_01_1k.gltf', scale: 2.6 }
      ];
      var heroSpots = [];
      for (var hi = 0; hi < heroDefs.length; hi++) {
        var hz = 10 + rng() * 30; // z 10..40 near view
        var hx = shoreXFor(terrain, hz) - (8 + rng() * 10);
        heroSpots.push({ x: hx, y: terrainHeight(terrain, hx, hz), z: hz, yaw: rng() * Math.PI * 2, scale: heroDefs[hi].scale });
      }
      // Group heroes by URL so each source is instanced once
      var byUrl = {};
      heroDefs.forEach(function (d, i) { (byUrl[d.url] = byUrl[d.url] || []).push(heroSpots[i]); });
      await Promise.all(Object.keys(byUrl).map(async function (url) {
        var root = await loadGltf(url);
        if (!root) return;
        var holder = new THREE.Group(); group.add(holder); holder.add(root);
        var n = instanceGltf(root, byUrl[url], rng);
        (root.userData._instancedMeshes || []).forEach(function (m) { group.add(m); });
        holder.remove(root);
        if (n > 0) { hero += byUrl[url].length; instances += n; }
      }));
      // Hero count is deterministic intent; if loads fail, hero stays 0 but forest remains.
      // Wait briefly for async hero loads to settle counts before returning if possible.
      await new Promise(function (r) { setTimeout(r, 50); });

      return { count: trees.length, palms: palms, hero: hero, instances: instances, lod: lod ? {atlasBatches:lod.atlasBatches,nearCount:lod.nearCount} : null, update: lod ? lod.update : null };
    }
  };
})();
