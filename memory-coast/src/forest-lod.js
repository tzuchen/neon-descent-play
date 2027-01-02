(function () {
  'use strict';

  var ATLAS_COLUMNS = 8;
  var ATLAS_ROWS = 3;
  var TILE_SIZE = 512;
  var TILE_INSET_PX = 2;
  var ELEVATIONS = [8, 40, 78];
  var NEAR_DISTANCE = 46;
  var MAX_NEAR_PER_VARIANT = 1;
  var HEIGHT_SCALE = 1.25;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  function deterministicHash(x, z, index) {
    var h = (index + 1) * 374761393 + Math.floor(x * 1000) * 668265263 + Math.floor(z * 1000) * 2246822519;
    h = (h ^ (h >> 13)) | 0;
    h = Math.imul(h, 1274126177);
    h = (h ^ (h >> 16)) >>> 0;
    return h;
  }

  function loadJSON(url) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      xhr.open('GET', url, true);
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4) return;
        if (xhr.status >= 200 && xhr.status < 300) {
          try { resolve(JSON.parse(xhr.responseText)); }
          catch (e) { reject(e); }
        } else { reject(new Error('HTTP ' + xhr.status + ' ' + url)); }
      };
      xhr.onerror = function () { reject(new Error('XHR error ' + url)); };
      xhr.send(null);
    });
  }

  function loadTexture(url) {
    return new Promise(function (resolve, reject) {
      var tex = new THREE.TextureLoader().load(url, function (t) { resolve(t); }, undefined, function (e) { reject(e); });
    });
  }

  function loadGLTF(url) {
    return new Promise(function (resolve, reject) {
      if (!THREE.GLTFLoader) { reject(new Error('THREE.GLTFLoader unavailable')); return; }
      new THREE.GLTFLoader().load(url, function (g) { resolve(g); }, undefined, function (e) { reject(e); });
    });
  }

  function findSourceMesh(root) {
    var found = null;
    root.traverse(function (o) { if (!found && o.isMesh) found = o; });
    return found;
  }

  function densifyLeaves(src){
 // Densify EXISTING leaf geometry only: clone leaf meshes (material name /leaves/i)
 // in-place, preserving parent/transform, rotating around local vertical.
 var leafMeshes=[];
 src.traverse(function(o){
   if(o.isMesh){
     var mats=Array.isArray(o.material)?o.material:[o.material];
     if(mats.some(function(m){return m&&/leaves/i.test(m.name||"");})) leafMeshes.push(o);
   }
 });
 leafMeshes.forEach(function(mesh,idx){
   var parent=mesh.parent; if(!parent) return;
   var variants=[
     {rot:20, tx:0.06, tz:-0.04, s:0.94},
     {rot:-30, tx:-0.05, tz:0.05, s:1.03}
   ];
   variants.forEach(function(v,vi){
     var clone=mesh.clone(); // shares geometry & material
     clone.castShadow=true; clone.receiveShadow=true;
     // Deterministic small jitter per source mesh, no randomness
     var jitter=((idx*7+vi*13)%5-2)*0.01;
     clone.rotation.y=mesh.rotation.y+v.rot*Math.PI/180+jitter;
     clone.position.set(mesh.position.x+v.tx, mesh.position.y, mesh.position.z+v.tz);
     clone.scale.setScalar((mesh.scale.x||1)*v.s);
     parent.add(clone);
   });
 });
 return leafMeshes.length;
}

  function prepareNearMaterials(root) {
    root.traverse(function (o) {
      if (!o.isMesh) return;
      o.castShadow = false;
      o.receiveShadow = true;
      var mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
      for (var i = 0; i < mats.length; i++) {
        var m = mats[i];
        if (!m) continue;
        // Foliage JPG / BLEND textures: make opaque cutout, keep original colours.
        if (m.map) {
          m.transparent = false;
          m.alphaTest = 0.4;
          m.side = THREE.DoubleSide;
          m.depthWrite = true;
          if (m.map.encoding !== undefined) m.map.encoding = THREE.sRGBEncoding;
        }
        m.needsUpdate = true;
      }
    });
  }

  function makeAtlasMaterial(texture, meta) {
    var columns = (meta && meta.columns) || ATLAS_COLUMNS;
    var rows = (meta && meta.rows) || ATLAS_ROWS;
    var mat = new THREE.MeshBasicMaterial({
      map: texture,
      alphaTest: 0.32,
      transparent: false,
      side: THREE.DoubleSide,
      depthWrite: true,
      toneMapped: false
    });
    mat.onBeforeCompile = function (shader) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 tileOffset;\nvarying vec2 vTileOffset;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvTileOffset = tileOffset;');
      // Atlas is stored top-down (row 0 at top of PNG). vUv is bottom-up in
      // Three.js, so the row offset is computed bottom-up in JS:
      //   rowFromBottom = (rows - 1 - elevationIndex)
      // and injected via tileOffset.y. The shader only scales + offsets.
      shader.vertexShader = shader.vertexShader.replace(
        '#include <uv_vertex>',
        '#include <uv_vertex>\nvUv = vUv * vec2(1.0 / ' + columns + '.0, 1.0 / ' + rows + '.0) + tileOffset;'
      );
      // The replacement above already ran once; guard against double-apply
      // by ensuring the assignment appears exactly once.
      var first = shader.vertexShader.indexOf('vUv = vUv * vec2');
      if (first !== -1) {
        var second = shader.vertexShader.indexOf('vUv = vUv * vec2', first + 1);
        if (second !== -1) {
          shader.vertexShader = shader.vertexShader.slice(0, second) +
            shader.vertexShader.slice(shader.vertexShader.indexOf('\n', second) + 1);
        }
      }
    };
    return mat;
  }

  function tileOffsetFor(col, elevIndex, columns, rows, tilePx) {
    // Inset ~2px per tile in atlas pixels. Atlas pixel size:
    var atlasW = columns * tilePx;
    var atlasH = rows * tilePx;
    var insetU = TILE_INSET_PX / atlasW;
    var insetV = TILE_INSET_PX / atlasH;
    var rowFromBottom = (rows - 1) - elevIndex; // bottom-up
    return [col / columns + insetU, rowFromBottom / rows + insetV];
  }

  function nearestElevationIndex(elevDeg) {
    var best = 0, bestD = Infinity;
    for (var i = 0; i < ELEVATIONS.length; i++) {
      var d = Math.abs(ELEVATIONS[i] - elevDeg);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  function populate(group, trees, terrain) {
    return (async function () {
      if (!group || !Array.isArray(trees) || trees.length === 0) return null;
      if (typeof THREE === 'undefined' || !THREE.InstancedMesh) return null;

      var metaList;
      try {
        metaList = await loadJSON('assets/photoreal/tree-atlas-meta.json');
      } catch (e) {
        console.warn('[forestLOD] atlas meta load failed, using fallback forest:', e);
        return null;
      }
      if (!Array.isArray(metaList) || metaList.length < 2) {
        console.warn('[forestLOD] atlas meta must contain at least 2 variants');
        return null;
      }
      // Deterministic variant order: sort by name.
      metaList = metaList.slice().sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
      var variants = metaList.slice(0, 2);

      var textures = [];
      try {
        for (var vi = 0; vi < variants.length; vi++) {
          textures.push(await loadTexture('assets/photoreal/' + variants[vi].name + '-atlas.png'));
        }
      } catch (e) {
        console.warn('[forestLOD] atlas texture load failed, using fallback forest:', e);
        return null;
      }
      for (var ti = 0; ti < textures.length; ti++) {
        textures[ti].encoding = THREE.sRGBEncoding;
        textures[ti].anisotropy = 4;
        textures[ti].generateMipmaps = true;
        textures[ti].minFilter = THREE.LinearMipmapLinearFilter;
        textures[ti].magFilter = THREE.LinearFilter;
      }

      // Deterministic assignment: hash of position + index, stable across calls.
      var perVariant = [[], []];
      for (var i = 0; i < trees.length; i++) {
        var t = trees[i];
        if (!t || !isFinite(t.x) || !isFinite(t.z)) continue;
        var v = deterministicHash(t.x, t.z, i) % 2;
        perVariant[v].push({ tree: t, index: i, variant: v });
      }

      var dummy = new THREE.Object3D();
      var tmpVec = new THREE.Vector3();
      var tmpVec2 = new THREE.Vector3();
      var batches = []; // {mesh, tileAttr, entries, meta, variant}

      for (var vIdx = 0; vIdx < 2; vIdx++) {
        var entries = perVariant[vIdx];
        if (entries.length === 0) continue;
        var meta = variants[vIdx].meta || {};
        var columns = meta.columns || ATLAS_COLUMNS;
        var rows = meta.rows || ATLAS_ROWS;
        var tilePx = meta.tile || TILE_SIZE;
        var spanOverHeight = (typeof meta.spanOverHeight === 'number' && meta.spanOverHeight > 0) ? meta.spanOverHeight : 1.6;

        var geo = new THREE.PlaneGeometry(1, 1);
        var mat = makeAtlasMaterial(textures[vIdx], meta);
        var mesh = new THREE.InstancedMesh(geo, mat, entries.length);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.frustumCulled = false;
        mesh.castShadow = false;
        mesh.receiveShadow = false;

        var tileAttr = new THREE.InstancedBufferAttribute(new Float32Array(entries.length * 2), 2);
        tileAttr.setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute('tileOffset', tileAttr);

        for (var e = 0; e < entries.length; e++) {
          var en = entries[e];
          var h = clamp(en.tree.h || 5, 2.3, 9);
          en.actualHeight = h * HEIGHT_SCALE; // 4-9 m approx
          en.centerY = en.tree.y + en.actualHeight / 2;
          en.span = spanOverHeight * en.actualHeight;
          en.yaw = en.tree.yaw || 0;
          en.lean = en.tree.lean || 0;
        }
        group.add(mesh);
        batches.push({ mesh: mesh, tileAttr: tileAttr, entries: entries, meta: meta, variant: vIdx, columns: columns, rows: rows, tilePx: tilePx });
      }
      if (batches.length === 0) return null;

      // ---- Shadow-only atlas proxies (alpha-tested, static) ----
      // Sun direction matching src/environment.js: elevation 62, azimuth 18.
      var _sunEl = 62 * Math.PI / 180, _sunAz = 18 * Math.PI / 180;
      var _sunDir = new THREE.Vector3(Math.cos(_sunEl) * Math.sin(_sunAz), Math.sin(_sunEl), Math.cos(_sunEl) * Math.cos(_sunAz));
      var _sunElevIdx = nearestElevationIndex(62);
      var _supportsCustomDepth = (typeof THREE.MeshDepthMaterial === 'function' && typeof THREE.RGBADepthPacking === 'number');
      if (_supportsCustomDepth) {
        for (var _sb = 0; _sb < batches.length; _sb++) {
          var _batch = batches[_sb];
          if (!_batch.entries.length) continue;
          var _tex = textures[_batch.variant];
          var _meta = _batch.meta || {};
          var _shadowGeo = new THREE.PlaneGeometry(1, 1);
          var _shadowMat = makeAtlasMaterial(_tex, _meta);
          _shadowMat.colorWrite = false;
          _shadowMat.depthWrite = false;
          var _shadowMesh = new THREE.InstancedMesh(_shadowGeo, _shadowMat, _batch.entries.length);
          _shadowMesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
          _shadowMesh.frustumCulled = false;
          _shadowMesh.visible = true;
          _shadowMesh.castShadow = true;
          _shadowMesh.receiveShadow = false;
          var _shadowTileAttr = new THREE.InstancedBufferAttribute(new Float32Array(_batch.entries.length * 2), 2);
          _shadowTileAttr.setUsage(THREE.StaticDrawUsage);
          _shadowGeo.setAttribute('tileOffset', _shadowTileAttr);
          var _depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: _tex, alphaTest: 0.30, side: THREE.DoubleSide });
          // Reuse atlas UV remapping so depth pass samples the same per-instance tile.
          if (_shadowMat.onBeforeCompile) _depthMat.onBeforeCompile = _shadowMat.onBeforeCompile;
          _shadowMesh.customDepthMaterial = _depthMat;
          for (var _se = 0; _se < _batch.entries.length; _se++) {
            var _en = _batch.entries[_se];
            var _az = Math.atan2(_sunDir.x, _sunDir.z) - (_en.yaw || 0);
            var _tileAz = Math.round(_az / (Math.PI * 2) * _batch.columns) % _batch.columns;
            if (_tileAz < 0) _tileAz += _batch.columns;
            var _off = tileOffsetFor(_tileAz, _sunElevIdx, _batch.columns, _batch.rows, _batch.tilePx);
            _shadowTileAttr.setXY(_se, _off[0], _off[1]);
            dummy.position.set(_en.tree.x, _en.centerY, _en.tree.z);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.set(_en.span, _en.span, 1);
            dummy.lookAt(_en.tree.x + _sunDir.x, _en.centerY + _sunDir.y, _en.tree.z + _sunDir.z);
            dummy.updateMatrix();
            _shadowMesh.setMatrixAt(_se, dummy.matrix);
          }
          _shadowMesh.instanceMatrix.needsUpdate = true;
          _shadowTileAttr.needsUpdate = true;
          group.add(_shadowMesh);
        }
      } else {
        // Fallback (r128 without customDepthMaterial): prior ellipsoid proxies.
        var proxyGeo = new THREE.SphereGeometry(1, 10, 8);
        var proxyMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
        var proxy = new THREE.InstancedMesh(proxyGeo, proxyMat, trees.length);
        proxy.instanceMatrix.setUsage(THREE.StaticDrawUsage);
        proxy.frustumCulled = false;
        proxy.castShadow = true;
        proxy.receiveShadow = false;
        proxy.renderOrder = -1;
        var pi = 0;
        for (var p = 0; p < trees.length; p++) {
          var pt = trees[p];
          if (!pt || !isFinite(pt.x) || !isFinite(pt.z)) continue;
          var ph = clamp(pt.h || 5, 2.3, 9);
          var canopyR = Math.max(0.8, ph * 0.32);
          var canopyH = Math.max(1.0, ph * 0.45);
          dummy.position.set(pt.x, pt.y + ph * 0.72, pt.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(canopyR, canopyH, canopyR);
          dummy.updateMatrix();
          proxy.setMatrixAt(pi++, dummy.matrix);
        }
        proxy.count = pi;
        proxy.instanceMatrix.needsUpdate = true;
        group.add(proxy);
      }

      // ---- Near real 3D trees (loaded once, no camera-dependent network) ----
      var nearTemplates = []; // per variant: {root, originalHeight, box}
      var _params = (typeof URLSearchParams !== 'undefined' && typeof window !== 'undefined' && window.location && window.location.search) ? new URLSearchParams(window.location.search) : null;
      var _treeDetail = _params ? _params.get('treeDetail') : null;
      var _walkQuality = _params ? _params.get('walkQuality') : null;
      var _coarse = (typeof window !== 'undefined' && typeof window.matchMedia === 'function') ? window.matchMedia('(pointer: coarse)').matches : false;
      var atlasOnly = _treeDetail === 'atlas' || (_treeDetail !== 'full' && (_walkQuality === 'fast' || (_walkQuality !== 'full' && _coarse)));
      for (var nv = 0; nv < variants.length && !atlasOnly; nv++) {
        var name = variants[nv].name;
        var loaded = null;
        var candidates = ['assets/photoreal/'+name+'/'+name+'_1k.gltf'];
        for (var c = 0; c < candidates.length && !loaded; c++) {
          try { loaded = await loadGLTF(candidates[c]); } catch (e) { /* try next */ }
        }
        if (!loaded || !loaded.scene) {
          console.warn('[forestLOD] near source not found for ' + name + ' (billboards only)');
          nearTemplates.push(null);
          continue;
        }
        var srcRoot = loaded.scene; densifyLeaves(srcRoot);
        var box = new THREE.Box3().setFromObject(srcRoot);
        var size = new THREE.Vector3();
        box.getSize(size);
        var originalHeight = size.y > 0 ? size.y : 1;
        var center = new THREE.Vector3();
        box.getCenter(center);
        prepareNearMaterials(srcRoot);
        var alpha=await loadTexture("assets/photoreal/"+name+"/textures/"+name+"_leaves_alpha_1k.png"); alpha.flipY=false; alpha.encoding=THREE.LinearEncoding;
        srcRoot.traverse(o=>{if(o.isMesh){(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>{if(/leaves/i.test(m.name)){m.alphaMap=alpha;m.alphaTest=0.22;m.transparent=false;m.color.setRGB(0.74,1.09,0.60);m.emissive.setRGB(0.003,0.009,0.0015);m.emissiveIntensity=0.6;m.normalScale.set(0.45,0.45);m.needsUpdate=true;}else{m.color.multiplyScalar(0.52);m.needsUpdate=true;}});}});
        nearTemplates.push({ root: srcRoot, originalHeight: originalHeight, box: box, center: center, size: size });
      }

      // Near instances: max 2 per variant, created lazily from templates.
      var nearMeshes = []; // {object, variant, entry, batchIndex}
      var nearPool = [[], []];
      for (var np = 0; np < 2; np++) {
        var tmpl = nearTemplates[np];
        if (!tmpl) continue;
        for (var k = 0; k < MAX_NEAR_PER_VARIANT; k++) {
          var cloneRoot = tmpl.root.clone(true);
          // Clone shares already prepared geometry/material.
          // Normalise: parent Group scaled to actualHeight/originalHeight,
          // local offset cancels original box xz centre and min.y.
          var holder = new THREE.Group();
          var inner = new THREE.Group();
          inner.position.set(-tmpl.center.x, -tmpl.box.min.y, -tmpl.center.z);
          inner.add(cloneRoot);
          holder.add(inner);
          holder.visible = false;
          group.add(holder);
          var rec = { object: holder, inner: inner, variant: np, entry: null, batchIndex: -1, scale: 1 };
          nearPool[np].push(rec);
          nearMeshes.push(rec);
        }
      }

      var lastCamPos = null;
      var lastCamQuat = null;
      var lastLimitPerVariant = -1;
      var visibleNearCount = 0;

      function update(camera, nearBudget) {
        if (!camera || !camera.position) return;
        var limitPerVariant = nearBudget === 0 ? 0 : MAX_NEAR_PER_VARIANT;
        if (lastCamPos && lastCamPos.equals(camera.position) &&
            (!camera.quaternion || (lastCamQuat && lastCamQuat.equals(camera.quaternion))) && lastLimitPerVariant === limitPerVariant) {
          return; // avoid full redraw if camera unchanged
        }
        lastLimitPerVariant = limitPerVariant;
        if (!lastCamPos) lastCamPos = new THREE.Vector3();
        if (!lastCamQuat) lastCamQuat = new THREE.Quaternion();
        lastCamPos.copy(camera.position);
        if (camera.quaternion) lastCamQuat.copy(camera.quaternion);

        // Decide near trees: nearest 2 per variant within NEAR_DISTANCE.
        var nearChosen = [[], []];
        for (var b = 0; b < batches.length; b++) {
          var batch = batches[b];
          var scored = [];
          for (var e = 0; e < batch.entries.length; e++) {
            var en = batch.entries[e];
            var dx = camera.position.x - en.tree.x;
            var dz = camera.position.z - en.tree.z;
            var dy=camera.position.y-en.centerY; var d2 = dx * dx + dy*dy + dz * dz;
            if (d2 < NEAR_DISTANCE * NEAR_DISTANCE) scored.push({ en: en, d2: d2, batchIndex: e });
          }
          scored.sort(function (a, b2) { return a.d2 - b2.d2; });
          var limit = Math.min(limitPerVariant, nearPool[batch.variant].length);
          for (var s = 0; s < limit && s < scored.length; s++) nearChosen[batch.variant].push(scored[s]);
        }
        // Mark chosen entries so their billboard instance is zeroed.
        for (var cv = 0; cv < 2; cv++) {
          for (var ci = 0; ci < nearChosen[cv].length; ci++) nearChosen[cv][ci].en._near = true;
        }

        // Billboard pass.
        for (var bb = 0; bb < batches.length; bb++) {
          var bt = batches[bb];
          for (var be = 0; be < bt.entries.length; be++) {
            var entry = bt.entries[be];
            if (entry._near) {
              dummy.position.set(entry.tree.x, entry.centerY, entry.tree.z);
              dummy.rotation.set(0, 0, 0);
              dummy.scale.set(0, 0, 0);
              dummy.updateMatrix();
              bt.mesh.setMatrixAt(be, dummy.matrix);
              entry._near = false;
              continue;
            }
            tmpVec.set(camera.position.x - entry.tree.x, camera.position.y - entry.centerY, camera.position.z - entry.tree.z);
            var len = tmpVec.length() || 1;
            var az = Math.atan2(tmpVec.x, tmpVec.z) - entry.yaw;
            // Nearest of 8 azimuth tiles (wrap).
            var tileAz = Math.round(az / (Math.PI * 2) * ATLAS_COLUMNS) % ATLAS_COLUMNS;
            if (tileAz < 0) tileAz += ATLAS_COLUMNS;
            var elevDeg = Math.asin(clamp(tmpVec.y / len, -1, 1)) * 180 / Math.PI;
            var elevIdx = nearestElevationIndex(elevDeg);
            var off = tileOffsetFor(tileAz, elevIdx, bt.columns, bt.rows, bt.tilePx);
            bt.tileAttr.setXY(be, off[0], off[1]);
            dummy.position.set(entry.tree.x, entry.centerY, entry.tree.z);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.set(entry.span, entry.span, 1);
            dummy.lookAt(camera.position);
            dummy.updateMatrix();
            bt.mesh.setMatrixAt(be, dummy.matrix);
          }
          bt.mesh.instanceMatrix.needsUpdate = true;
          bt.tileAttr.needsUpdate = true;
        }

        // Near pass: place up to 2 per variant, hide the rest.
        visibleNearCount = 0;
        for (var pv = 0; pv < 2; pv++) {
          for (var pi2 = 0; pi2 < nearPool[pv].length; pi2++) {
            var rec = nearPool[pv][pi2];
            if (pi2 < nearChosen[pv].length) {
              var chosen = nearChosen[pv][pi2];
              var cen = chosen.en;
              rec.object.visible = true;
              rec.object.position.set(cen.tree.x, cen.tree.y, cen.tree.z);
              rec.object.rotation.set(cen.lean || 0, cen.yaw || 0, 0);
              rec.object.scale.setScalar(cen.actualHeight / nearTemplates[pv].originalHeight);
              visibleNearCount++;
            } else {
              rec.object.visible = false;
            }
          }
        }
      }

      var totalInstances = 0;
      for (var tb = 0; tb < batches.length; tb++) totalInstances += batches[tb].entries.length;

      return {
        count: totalInstances,
        instances: totalInstances,
        atlasBatches: batches.length,
        nearMeshes: nearMeshes,
        nearCount: nearMeshes.length,
        get visibleNearCount() {return visibleNearCount;},
        update: update
      };
    })();
  }

  window.LFCoast = window.LFCoast || {};
  window.LFCoast.forestLOD = { populate: populate };
})();
