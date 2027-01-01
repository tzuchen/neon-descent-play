(function () {
  'use strict';

  function create(scene) {
    var THREE = window.THREE;
    if (!THREE) throw new Error('LFCoast.terrain: THREE is required');

    var SIZE = 340;
    var CENTER_X = 20;
    var SEG = 240;
    var MIN_X = -150, MAX_X = 190;
    var MIN_Z = -170, MAX_Z = 170;

    // ---------- Deterministic hash / value noise ----------
    function hash2(ix, iz, seed) {
      var h = (ix * 374761393 + iz * 668265263 + (seed || 0) * 974634211) | 0;
      h = (h ^ (h >> 13)) | 0;
      h = Math.imul(h, 1274126177);
      h = (h ^ (h >>> 16)) >>> 0;
      return h / 4294967295;
    }
    function fade(t) { return t * t * (3 - 2 * t); }
    function lerp(a, b, t) { return a + (b - a) * t; }
    function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
    function smoothstep(a, b, v) {
      var t = clamp((v - a) / (b - a), 0, 1);
      return t * t * (3 - 2 * t);
    }
    function valueNoise(x, z, seed) {
      var ix = Math.floor(x), iz = Math.floor(z);
      var fx = x - ix, fz = z - iz;
      var u = fade(fx), v = fade(fz);
      var a = hash2(ix, iz, seed);
      var b = hash2(ix + 1, iz, seed);
      var c = hash2(ix, iz + 1, seed);
      var d = hash2(ix + 1, iz + 1, seed);
      return lerp(lerp(a, b, u), lerp(c, d, u), v);
    }
    function fbm(x, z, octaves, seed) {
      var sum = 0, amp = 0.5, freq = 1, norm = 0;
      for (var i = 0; i < octaves; i++) {
        sum += amp * valueNoise(x * freq, z * freq, (seed || 0) + i * 101);
        norm += amp;
        amp *= 0.5;
        freq *= 2.03;
      }
      return sum / norm; // 0..1
    }
    function fbmCentered(x, z, octaves, seed) {
      return fbm(x, z, octaves, seed) * 2 - 1; // -1..1
    }

    // ---------- Shared bathymetry ----------
    function shoreX(z) {
      return -14 + 4 * Math.sin(z * 0.035) + 1.8 * Math.sin(z * 0.067 + 1);
    }
    function shoreDist(x, z) {
      return x - shoreX(z);
    }

    function reefAt(x, z) {
      var d = shoreDist(x, z);
      if (d < 4 || d > 68) return 0;
      // Cluster envelope: rises 8..18, falls 52..66
      var env = smoothstep(6, 18, d) * (1 - smoothstep(52, 66, d));
      if (env <= 0) return 0;

      // Large patch mask (fractal) - creates irregular reef fields, not scatter
      var patch = fbm(x * 0.046 + 13.7, z * 0.046 - 4.2, 4, 771);
      var patchMask = smoothstep(0.40, 0.58, patch);

      // Medium detail breaks patches into lobes
      var detail = fbm(x * 0.12 - 7.3, z * 0.12 + 2.9, 4, 913);
      var lobe = smoothstep(0.38, 0.56, detail);

      // Sand channels: carve winding channels through reef fields
      var channelNoise = fbmCentered(x * 0.022 + 31.0, z * 0.022 + 11.0, 3, 555);
      var channel = 0.25 + 0.75 * smoothstep(0.04, 0.24, Math.abs(channelNoise)); // 0.25 in channel centre
      // Halo: slightly softer edge around cores
      var halo = smoothstep(0.44, 0.56, patch) * (1 - patchMask);

      var base = patchMask * (0.45 + 0.55*lobe) * channel;
      var core = smoothstep(0.55, 0.72, fbm(x * 0.09 + 5.1, z * 0.09 - 9.4, 3, 331)) * base;
      var r = base * 0.75 + core * 0.45 + halo * 0.18;
      // Depth attenuation: reefs fade in very shallow surf and in deep drop-off
      r *= smoothstep(4, 10, d) * (1 - smoothstep(58, 68, d));
      return clamp(r * env, 0, 1);
    }

    function heightAt(x, z) {
      var d = shoreDist(x, z);
      var y;
      if (d < 0) {
        var inland = -d;
        if (inland <= 10) {
          // Beach: 0 at waterline -> ~1.4m at 10m inland, gentle irregularity
          var t = inland / 10;
          var s = t * t * (3 - 2 * t);
          y = 1.4 * s;
          y += 0.12 * fbmCentered(x * 0.18, z * 0.18, 3, 201) * t;
          y += 0.06 * fbmCentered(x * 0.55, z * 0.55, 2, 202) * t;
        } else {
          // Inland slope irregular up to 7m, saturating
          var u = inland - 10;
          var base = 1.4 + 5.6 * (1 - Math.exp(-u / 28));
          var irr = 0.55 * fbmCentered(x * 0.045 + 3.0, z * 0.045 - 2.0, 4, 301);
          var irr2 = 0.22 * fbmCentered(x * 0.16, z * 0.16, 3, 302);
          y = base + irr + irr2;
          // Keep beach junction continuous
          y = Math.max(y, 1.4);
        }
      } else {
        // Sea shelf: 0.05 at coast -> -1.3 at 20 -> -3 at 50
        if (d <= 20) {
          var t2 = d / 20;
          y = 0.05 + (-1.3 - 0.05) * (t2 * t2 * (3 - 2 * t2));
        } else if (d <= 50) {
          var t3 = (d - 20) / 30;
          y = -1.3 + (-3.0 + 1.3) * (t3 * t3 * (3 - 2 * t3));
        } else if (d <= 85) {
          var t4 = (d - 50) / 35;
          // Steep drop-off, eased at top, steeper mid
          var e = t4 * t4 * (3 - 2 * t4);
          y = -3.0 + (-18.0 + 3.0) * e;
        } else {
          y = -18.0 + 0.4 * fbmCentered(x * 0.03, z * 0.03, 2, 401);
        }
        // Channel variation .3-.6m, smooth, stronger on shelf
        var shelfFactor = 1 - smoothstep(50, 85, d);
        var chan = 0.45 * fbmCentered(x * 0.035 + 8.0, z * 0.035 - 6.0, 4, 501);
        var chan2 = 0.15 * fbmCentered(x * 0.12, z * 0.12, 3, 502);
        y += (chan + chan2) * shelfFactor;
        // Fine ripple near shore
        y += 0.05 * fbmCentered(x * 0.35, z * 0.35, 2, 503) * (1 - smoothstep(0, 12, d));

        // Reefs: rise below water, never above -0.07
        var r = reefAt(x, z);
        if (r > 0) {
          var reefRise = r * 1.6;
          y += reefRise;
          if (y > -0.07) y = -0.07;
        }
        // Absolute safety for shallow reef / shelf
        if (d < 6 && y > 0.05) y = 0.05;
      }
      if (!isFinite(y)) y = 0;
      return y;
    }

    // ---------- Geometry ----------
    var geometry = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(CENTER_X, 0, 0);

    var pos = geometry.attributes.position;
    var uv = geometry.attributes.uv;
    var colors = new Float32Array(pos.count * 3);

    var repeat = SIZE / 15; // ~22.666
    for (var i = 0; i < pos.count; i++) {
      var vx = pos.getX(i);
      var vz = pos.getZ(i);
      var vy = heightAt(vx, vz);
      pos.setY(i, vy);
      // UV repeat is configured on textures only.
    }

    // Vertex colours
    var cBeach = new THREE.Color(0xf4ead0);   // pale ivory dry sand
    var cSandWet = new THREE.Color(0xd6c69c);
    var cSeabed = new THREE.Color(0xd9c69e);   // brighter golden seabed sand
    var cSeabedDeep = new THREE.Color(0x9a8a68);
    var cLandLow = new THREE.Color(0x7a7d52);  // subdued green/ochre
    var cLandHigh = new THREE.Color(0x6b6f4a);
    var cLandDry = new THREE.Color(0x9a8f62);
    var cReefDark = new THREE.Color(0x2e3a33); // dark algae/rock
    var cReefMid = new THREE.Color(0x4a5a44);
    var tmp = new THREE.Color();

    for (var j = 0; j < pos.count; j++) {
      var px = pos.getX(j), pz = pos.getZ(j), py = pos.getY(j);
      var pd = shoreDist(px, pz);
      var reef = reefAt(px, pz);
      var n1 = fbm(px * 0.08, pz * 0.08, 3, 601);
      var n2 = fbm(px * 0.25 + 9.0, pz * 0.25 - 3.0, 2, 602);

      if (pd < 0) {
        if (pd > -10) {
          tmp.copy(cSandWet).lerp(cBeach, clamp(-pd / 10, 0, 1));
          // wet band near waterline
          tmp.lerp(cSandWet, smoothstep(-2.5, 0, pd) * 0.6);
        } else {
          var hT = clamp((py - 1.4) / 5.6, 0, 1);
          tmp.copy(cLandLow).lerp(cLandHigh, hT);
          tmp.lerp(cLandDry, clamp((n1 - 0.5) * 1.4, -0.2, 0.35));
          tmp.lerp(cBeach, smoothstep(-14, -10, pd) * 0.35); // transition
        }
      } else {
        // Seabed: golden sand, darker with depth
        var depthT = clamp(-py / 18, 0, 1);
        tmp.copy(cSeabed).lerp(cSeabedDeep, depthT * 0.85);
        tmp.offsetHSL(0, 0, (n1 - 0.5) * 0.06 + (n2 - 0.5) * 0.04);
        // Reef mask: dark algae/rock cores, mid halo
        if (reef > 0.01) {
          var reefCol = tmp.clone().lerp(cReefMid, clamp(reef * 1.2, 0, 1));
          reefCol.lerp(cReefDark, smoothstep(0.45, 0.85, reef) * 0.9);
          tmp.copy(reefCol);
        }
        // Shallow surf tint slightly lighter
        tmp.lerp(cSandWet, smoothstep(3, 0, pd) * 0.4);
      }
      colors[j * 3] = tmp.r;
      colors[j * 3 + 1] = tmp.g;
      colors[j * 3 + 2] = tmp.b;
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.computeVertexNormals();

    // ---------- Textures (local only) ----------
    var loader = new THREE.TextureLoader();
    function loadTex(path, srgb) {
      var tex = loader.load(path);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeat, repeat);
      tex.anisotropy = 8;
      if (srgb && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
      else if (srgb) tex.encoding = THREE.sRGBEncoding;
      return tex;
    }
    var diffTex = loadTex('assets/photoreal/coast_sand_01/diff.jpg', true);
    var normalTex = loadTex('assets/photoreal/coast_sand_01/normal.jpg', false);
    var roughTex = loadTex('assets/photoreal/coast_sand_01/rough.jpg', false);
    // Forest floor: local CC0 only, independent world-space sampling (UV repeat unused).
    var forestDiffTex = loadTex('assets/photoreal/forest_leaves_02/diff.jpg', true);
    var forestNormalTex = loadTex('assets/photoreal/forest_leaves_02/normal.jpg', false);
    var forestRoughTex = loadTex('assets/photoreal/forest_leaves_02/rough.jpg', false);

    var material = new THREE.MeshStandardMaterial({
      map: diffTex,
      normalMap: normalTex,
      roughnessMap: roughTex,
      roughness: 1.0,
      metalness: 0.0,
      vertexColors: true,
      normalScale: new THREE.Vector2(0.55, 0.55)
    });

    var wetSand = window.LFCoast.wetSand.create();
    var shaderRef = { value: null };
    material.onBeforeCompile = function (shader) {
      shader.uniforms.uTime = { value: 0 };
      shader.uniforms.uForestDiff = { value: forestDiffTex };
      shaderRef.value = shader;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPos;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPos;\nuniform float uTime;\nuniform sampler2D uForestDiff;')
        .replace('#include <color_fragment>', [
          '#include <color_fragment>',
          '{',
          '  float depth = max(0.0, -vWorldPos.y); diffuseColor.rgb *= mix(1.30,1.65,1.0-smoothstep(0.0,3.0,vWorldPos.y));',
          '  float shoreX = -14.0 + 4.0 * sin(vWorldPos.z * 0.035) + 1.8 * sin(vWorldPos.z * 0.067 + 1.0);',
          '  float d = vWorldPos.x - shoreX;',
          '  {',
          '    float rippleLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));',
          '    float rippleReefFade = smoothstep(0.10, 0.24, rippleLum);',
          '    float rippleDepthFade = smoothstep(0.2, 0.8, depth) * (1.0 - smoothstep(3.5, 5.0, depth));',
          '    float rippleShoreFade = smoothstep(0.0, 2.0, d) * (1.0 - smoothstep(60.0, 65.0, d));',
          '    float rippleFade = rippleDepthFade * rippleShoreFade * rippleReefFade;',
          '    if (rippleFade > 0.001) {',
          '      float rippleAngle = 0.38 * sin(vWorldPos.z * 0.075 + 1.7) + 0.22 * sin(vWorldPos.z * 0.021 - 0.6) + 0.12 * sin(vWorldPos.x * 0.045 + vWorldPos.z * 0.03);',
          '      vec2 rippleDir = vec2(cos(rippleAngle), sin(rippleAngle));',
          '      float rippleWarp = 1.15 * sin(vWorldPos.z * 0.16 + vWorldPos.x * 0.05) + 0.75 * sin(vWorldPos.x * 0.07 - vWorldPos.z * 0.11) + 0.45 * sin(vWorldPos.z * 0.31 - vWorldPos.x * 0.09);',
          '      float ripplePhase1 = dot(rippleDir, vWorldPos.xz) * 7.4 + rippleWarp * 1.3 + 0.35 * sin(vWorldPos.z * 0.09);',
          '      float ripplePhase2 = dot(rippleDir, vWorldPos.xz) * 9.9 - rippleWarp * 0.9 + 0.5 * sin(vWorldPos.z * 0.13 + 2.0);',
          '      float rippleS1 = sin(ripplePhase1);',
          '      float rippleS2 = sin(ripplePhase2);',
          '      float rippleRidge1 = rippleS1 + 0.38 * rippleS1 * rippleS1 - 0.19;',
          '      float rippleRidge2 = rippleS2 + 0.38 * rippleS2 * rippleS2 - 0.19;',
          '      float rippleValue = 0.85 * rippleRidge1 + 0.15 * rippleRidge2;',
          '      diffuseColor.rgb *= 1.0 + rippleValue * 0.32 * rippleFade;',
          '    }',
          '  }',
          '  float forestBlend = smoothstep(9.0, 16.0, -d) * smoothstep(0.1, 1.2, vWorldPos.y);',
          '  if (forestBlend > 0.0) {',
          '    vec3 forestTexel = texture2D(uForestDiff, vWorldPos.xz * 0.48).rgb;',
          '    vec3 forestLinear = pow(max(forestTexel, vec3(0.0)), vec3(2.2));',
          '    diffuseColor.rgb = mix(diffuseColor.rgb, forestLinear * 0.65, forestBlend);',
          '  }',
          '  float shoreNoise = 0.65 + 0.35 * sin(vWorldPos.x * 0.31 + vWorldPos.z * 0.23) * sin(vWorldPos.z * 0.19 - vWorldPos.x * 0.11);',
          '  if (vWorldPos.y < 0.15 && depth < 6.0) {',
          '    float t = uTime * 0.55;',
          '    vec2 p = vWorldPos.xz * 0.85;',
          '    float c1 = sin(p.x * 1.7 + t + sin(p.y * 1.3 - t * 0.8) * 1.2);',
          '    float c2 = sin(p.y * 1.9 - t * 0.7 + sin(p.x * 1.1 + t) * 1.1);',
          '    float caustic = pow(max(0.0, c1 * c2), 3.0);',
          '    float atten = exp(-depth * 0.55) * shoreNoise;',
          '    diffuseColor.rgb += vec3(0.55, 0.75, 0.75) * caustic * atten * 0.14;',
          '  }',
          '}'
        ].join('\n'));
      // Rubble seabed: local textures only, world-space, submerged shallow shelf.
      var rubbleDiffTex = loadTex('assets/photoreal/coast_sand_03/diff.jpg', true);
      var rubbleAoTex = loadTex('assets/photoreal/coast_sand_03/ao.jpg', false);
      var rockDiffTex = loadTex('assets/photoreal/rock_ground_02/diff.jpg', true);
      var rockAoTex = loadTex('assets/photoreal/rock_ground_02/ao.jpg', false);
      shader.uniforms.uRubbleDiff = { value: rubbleDiffTex };
      shader.uniforms.uRubbleAo = { value: rubbleAoTex };
      shader.uniforms.uRockDiff = { value: rockDiffTex };
      shader.uniforms.uRockAo = { value: rockAoTex };
      shader.fragmentShader = shader.fragmentShader.replace(
        'uniform sampler2D uForestDiff;',
        'uniform sampler2D uForestDiff;\nuniform sampler2D uRubbleDiff;\nuniform sampler2D uRubbleAo;\nuniform sampler2D uRockDiff;\nuniform sampler2D uRockAo;'
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        'float rippleLum =',
        [
          '{',
          '  float rubbleLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));',
          '  float rubbleMask = smoothstep(1.5, 3.5, d) * (1.0 - smoothstep(4.0, 5.5, depth)) * smoothstep(0.08, 0.20, rubbleLum) * smoothstep(0.20, 0.75, 0.5 + 0.5 * sin(vWorldPos.x * 0.11 + vWorldPos.z * 0.07) * cos(vWorldPos.z * 0.09 - vWorldPos.x * 0.05));',
          '  if (rubbleMask > 0.001) {',
          '    vec2 rubbleUv1 = vWorldPos.xz * 0.65;',
          '    vec2 rubbleUv2 = mat2(0.8, -0.6, 0.6, 0.8) * (vWorldPos.xz * 1.7);',
          '    vec3 rubbleTexel = texture2D(uRubbleDiff, rubbleUv1).rgb;',
          '    vec3 rockTexel = texture2D(uRockDiff, rubbleUv2).rgb;',
          '    vec3 rubbleLinear = pow(max(rubbleTexel, vec3(0.0)), vec3(2.2));',
          '    vec3 rockLinear = pow(max(rockTexel, vec3(0.0)), vec3(2.2));',
          '    float rubbleAo = texture2D(uRubbleAo, rubbleUv1).r;',
          '    float rockAo = texture2D(uRockAo, rubbleUv2).r;',
          '    float rockMix = clamp(0.30 + 0.35 * smoothstep(1.0, 4.5, depth) + 0.25 * (1.0 - smoothstep(0.15, 0.35, rubbleLum)), 0.2, 0.8);',
          '    vec3 rubbleMix = mix(rubbleLinear, rockLinear, rockMix);',
          '    float rubbleAoMix = mix(rubbleAo, rockAo, rockMix);',
          '    float rubbleLumMix = dot(rubbleMix, vec3(0.299, 0.587, 0.114));',
          '    rubbleMix *= 1.15 * clamp(0.85 + 0.45 * (rubbleLumMix - 0.45), 0.75, 1.35);',
          '    rubbleMix *= clamp(0.55 + 0.65 * rubbleAoMix, 0.55, 1.2);',
          '    diffuseColor.rgb = mix(diffuseColor.rgb, rubbleMix, rubbleMask * 0.45);',
          '  }',
          '}',
          'float rippleLum ='
        ].join('\n')
      );
      wetSand.apply(shader);
    };

    var mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    if (scene) scene.add(mesh);

    function update(t) {
      if (shaderRef.value && shaderRef.value.uniforms.uTime) {
        shaderRef.value.uniforms.uTime.value = (typeof t === 'number' && isFinite(t)) ? t : 0;
      }
    }

    return {
      mesh: mesh,
      heightAt: heightAt,
      shoreX: shoreX,
      shoreDist: shoreDist,
      reefAt: reefAt,
      update: update,
      setWetSandEnabled: wetSand.setEnabled,
      setWetSandDry: wetSand.setDry,
      setWetSandDebug: wetSand.setDebug
    };
  }

  window.LFCoast = window.LFCoast || {};
  window.LFCoast.terrain = { create: create };
})();
