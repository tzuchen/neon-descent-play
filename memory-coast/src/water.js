(function () {
  'use strict';

  var LFCoast = window.LFCoast || (window.LFCoast = {});
  if (!LFCoast.water) LFCoast.water = {};

  LFCoast.water.create = function (scene, terrain, env, renderer) {
    env = env || {};
    renderer = renderer || (window.__renderer || null);

    var WATER_CENTER_X = 20;
    var WATER_SIZE = 1000;
    var SEGMENTS = 220;

    // ------------------------------------------------------------------
    // Render target: RGBA linear colour, no mipmaps, depth texture
    // ------------------------------------------------------------------
    var drawingBufferSize = new THREE.Vector2(1, 1);
    if (renderer) {
      renderer.getDrawingBufferSize(drawingBufferSize);
    } else if (window.innerWidth) {
      drawingBufferSize.set(window.innerWidth, window.innerHeight);
    }
    if (drawingBufferSize.x < 1) drawingBufferSize.x = 1;
    if (drawingBufferSize.y < 1) drawingBufferSize.y = 1;
    var fullWidth = drawingBufferSize.x;
    var fullHeight = drawingBufferSize.y;
    var prepassScale = 1;
    try {
      var prepassParam = new URLSearchParams(window.location.search).get('prepassScale');
      if (prepassParam === '1') prepassScale = 1;
      else if (prepassParam === '0.75') prepassScale = 0.75;
      else if (prepassParam === '0.5') prepassScale = 0.5;
    } catch (e) {
      prepassScale = 1;
    }
    function scaledSize(w, h) {
      return {
        x: Math.max(1, Math.floor(w * prepassScale)),
        y: Math.max(1, Math.floor(h * prepassScale))
      };
    }
    var prepassSize = scaledSize(fullWidth, fullHeight);
    var currentPrepassScale = prepassScale;
    var rememberedFullWidth = fullWidth;
    var rememberedFullHeight = fullHeight;

    var useHalfFloat = false;
    if (renderer) {
      try {
        var gl = renderer.getContext();
        if (gl && gl instanceof WebGL2RenderingContext) {
          useHalfFloat = !!gl.getExtension('EXT_color_buffer_float');
        }
      } catch (e) {
        useHalfFloat = false;
      }
    }

    var depthTexture = new THREE.DepthTexture(
      prepassSize.x,
      prepassSize.y,
      THREE.UnsignedIntType
    );
    depthTexture.minFilter = THREE.NearestFilter;
    depthTexture.magFilter = THREE.NearestFilter;
    depthTexture.generateMipmaps = false;

    var target = new THREE.WebGLRenderTarget(
      prepassSize.x,
      prepassSize.y,
      {
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
        generateMipmaps: false,
        depthBuffer: true,
        depthTexture: depthTexture,
        format: THREE.RGBAFormat,
        type: useHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
        encoding: THREE.LinearEncoding,
        samples: 0
      }
    );
    // r128: keep target explicitly linear / no mipmaps
    target.texture.minFilter = THREE.NearestFilter;
    target.texture.magFilter = THREE.NearestFilter;
    target.texture.generateMipmaps = false;
    target.texture.encoding = THREE.LinearEncoding;

    // ------------------------------------------------------------------
    // Textures
    // ------------------------------------------------------------------
    var normalTexture = null;
    try {
      var loader = new THREE.TextureLoader();
      normalTexture = loader.load('assets/waternormals.jpg');
      normalTexture.wrapS = THREE.RepeatWrapping;
      normalTexture.wrapT = THREE.RepeatWrapping;
      normalTexture.minFilter = THREE.LinearMipmapLinearFilter;
      normalTexture.magFilter = THREE.LinearFilter;
      normalTexture.generateMipmaps = true;
      normalTexture.encoding = THREE.LinearEncoding;
    } catch (e) {
      normalTexture = null;
    }

    var skyTexture = env.skyDisplay || env.sky || env.skyTexture || null;
    if (skyTexture) {
      try {
        skyTexture.wrapS = THREE.RepeatWrapping;
        skyTexture.wrapT = THREE.ClampToEdgeWrapping;
      } catch (e) {}
    }

    // Fallback 1x1 normal texture (neutral) if asset not yet loaded / missing.
    var fallbackNormal = new THREE.DataTexture(
      new Uint8Array([128, 128, 255, 255]), 1, 1, THREE.RGBAFormat
    );
    fallbackNormal.needsUpdate = true;
    if (!normalTexture) normalTexture = fallbackNormal;

    // ------------------------------------------------------------------
    // Geometry: plane rotated -PI/2, centred at world x=20,
    // nonlinear redistribution for near-shore resolution.
    // ------------------------------------------------------------------
    var geometry = new THREE.PlaneGeometry(WATER_SIZE, WATER_SIZE, SEGMENTS, SEGMENTS);
    geometry.rotateX(-Math.PI / 2);

    var pos = geometry.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var lx = pos.getX(i);
      var lz = pos.getZ(i);
      var nx = Math.sign(lx) * Math.pow(Math.abs(lx) / 500.0, 2.0) * 500.0;
      var nz = Math.sign(lz) * Math.pow(Math.abs(lz) / 500.0, 2.0) * 500.0;
      pos.setX(i, nx);
      pos.setZ(i, nz);
    }
    pos.needsUpdate = true;
    if (geometry.computeVertexNormals) geometry.computeVertexNormals();

    // ------------------------------------------------------------------
    // Shaders
    // ------------------------------------------------------------------
    var vertexShader = [
      'uniform float uTime;',
      'varying vec3 vWorldPos;',
      'varying vec3 vViewPos;',
      'varying vec3 vWaveNormal;',
      'varying float vShoreDist;',
      '',
      'float shoreXFor(float z) {',
      '  return -14.0 + 4.0 * sin(z * 0.035) + 1.8 * sin(z * 0.067 + 1.0);',
      '}',
      '',
      'void main() {',
      '  vec3 localPos = position;',
      '  vec4 worldBase = modelMatrix * vec4(localPos, 1.0);',
      '  float wx = worldBase.x;',
      '  float wz = worldBase.z;',
      '  float shoreX = shoreXFor(wz);',
      '  float shoreDist = wx - shoreX; // >0 water side',
      '',
      '  // Damp waves strongly near shore (low amplitude 3-4 directional waves).',
      '  float damp = smoothstep(-2.0, 28.0, shoreDist);',
      '  float damp2 = 0.25 + 0.75 * damp;',
      '',
      '  // Wave set: dir, wavelength, speed, amplitude (metres)',
      '  // 1: dominant swell',
      '  vec2 d1 = normalize(vec2(0.85, 0.30));',
      '  float k1 = 6.28318530718 / 38.0;',
      '  float h1 = 0.11 * damp2;',
      '  float p1 = dot(d1, vec2(wx, wz)) * k1 + uTime * 0.55;',
      '  // 2: secondary swell',
      '  vec2 d2 = normalize(vec2(0.55, -0.83));',
      '  float k2 = 6.28318530718 / 19.0;',
      '  float h2 = 0.065 * damp2;',
      '  float p2 = dot(d2, vec2(wx, wz)) * k2 + uTime * 0.85;',
      '  // 3: chop',
      '  vec2 d3 = normalize(vec2(-0.92, 0.39));',
      '  float k3 = 6.28318530718 / 8.5;',
      '  float h3 = 0.035 * damp2;',
      '  float p3 = dot(d3, vec2(wx, wz)) * k3 + uTime * 1.35;',
      '  // 4: fine chop',
      '  vec2 d4 = normalize(vec2(0.30, 0.95));',
      '  float k4 = 6.28318530718 / 4.2;',
      '  float h4 = 0.018 * damp2;',
      '  float p4 = dot(d4, vec2(wx, wz)) * k4 + uTime * 1.9;',
      '',
      '  float y = h1 * sin(p1) + h2 * sin(p2) + h3 * sin(p3) + h4 * sin(p4);',
      '  // Keep near-shore height in 0.02-0.1 m band, offshore up to ~0.23 m.',
      '  y = mix(clamp(y, -0.08, 0.08), y, damp);',
      '',
      '  // Analytic derivative normals.',
      '  float dx = h1 * k1 * d1.x * cos(p1) + h2 * k2 * d2.x * cos(p2) +',
      '             h3 * k3 * d3.x * cos(p3) + h4 * k4 * d4.x * cos(p4);',
      '  float dz = h1 * k1 * d1.y * cos(p1) + h2 * k2 * d2.y * cos(p2) +',
      '             h3 * k3 * d3.y * cos(p3) + h4 * k4 * d4.y * cos(p4);',
      '  dx = mix(dx * 0.35, dx, damp);',
      '  dz = mix(dz * 0.35, dz, damp);',
      '  vec3 n = normalize(vec3(-dx, 1.0, -dz));',
      '',
      '  vec4 worldPos = vec4(wx, y, wz, 1.0);',
      '  vec4 mvPosition = viewMatrix * worldPos;',
      '',
      '  vWorldPos = worldPos.xyz;',
      '  vViewPos = mvPosition.xyz;',
      '  vWaveNormal = n;',
      '  vShoreDist = shoreDist;',
      '  gl_Position = projectionMatrix * mvPosition;',
      '}'
    ].join('\n');

    var fragmentShader = [
      '#include <common>',
      '#include <packing>',
      '',
      'uniform sampler2D uSceneColor;',
      'uniform sampler2D uDepth;',
      'uniform sampler2D uSkyDisplay;',
      'uniform sampler2D uNormalMap;',
      'uniform vec2 uResolution;',
      'uniform float uNear;',
      'uniform float uFar;',
      'uniform float uTime;',
      'uniform vec3 uSunDir;',
      'uniform vec3 uSunColor;',
      'uniform int uDebug;',
      'uniform float uCausticStrength;',
      'uniform float uSurfStrength;',
      'uniform mat4 uInvProjection;',
      'uniform mat4 uCameraWorld;',
      '',
      'varying vec3 vWorldPos;',
      'varying vec3 vViewPos;',
      'varying vec3 vWaveNormal;',
      'varying float vShoreDist;',
      '',

      '',
      'vec3 decodeSRGB(vec3 c) {',
      '  return pow(clamp(c, 0.0, 1.0), vec3(2.2));',
      '}',
      '',
      'vec2 equirectUV(vec3 dir) {',
      '  float u = atan(dir.z, dir.x) / 6.28318530718 + 0.5;',
      '  float v = asin(clamp(dir.y, -1.0, 1.0)) / 3.14159265359 + 0.5;',
      '  return vec2(u, v);',
      '}',
      '',
      'float hash21(vec2 p) {',
      '  p = fract(p * vec2(234.34, 435.345));',
      '  p += dot(p, p + 34.23);',
      '  return fract(p.x * p.y);',
      '}',
      '',
      'float valueNoise(vec2 p) {',
      '  vec2 i = floor(p);',
      '  vec2 f = fract(p);',
      '  vec2 u = f * f * (3.0 - 2.0 * f);',
      '  float a = hash21(i);',
      '  float b = hash21(i + vec2(1.0, 0.0));',
      '  float c = hash21(i + vec2(0.0, 1.0));',
      '  float d = hash21(i + vec2(1.0, 1.0));',
      '  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);',
      '}',
      '',
      'float fbm(vec2 p) {',
      '  float v = 0.0;',
      '  float a = 0.5;',
      '  for (int i = 0; i < 4; i++) {',
      '    v += a * valueNoise(p);',
      '    p = p * 2.03 + vec2(17.3, 9.1);',
      '    a *= 0.5;',
      '  }',
      '  return v;',
      '}',
      '',
      '// Paraxial thin-lens approximation on depth-reconstructed opaque receivers, not full ray tracing.',
      'float receiverCaustic(vec2 refUV) {',
      '  float depthVal = texture2D(uDepth, refUV).x;',
      '  float valid = 1.0;',
      '  if (refUV.x < 0.0 || refUV.x > 1.0 || refUV.y < 0.0 || refUV.y > 1.0) valid = 0.0;',
      '  if (depthVal >= 0.99999 || depthVal <= 0.0) valid = 0.0;',
      '  vec2 ndc = refUV * 2.0 - 1.0;',
      '  vec4 clipPos = vec4(ndc, depthVal * 2.0 - 1.0, 1.0);',
      '  vec4 viewPos = uInvProjection * clipPos;',
      '  if (abs(viewPos.w) < 0.000001) valid = 0.0;',
      '  vec4 receiver = uCameraWorld * (viewPos / max(abs(viewPos.w), 0.000001) * sign(viewPos.w));',
      '  float depth = max(0.0, vWorldPos.y - receiver.y);',
      '  if (depth > 100.0) valid = 0.0;',
      '  vec3 sunRay = refract(-normalize(uSunDir), vec3(0.0, 1.0, 0.0), 1.0 / 1.333);',
      '  vec2 p = receiver.xz - depth * sunRay.xz / max(0.2, -sunRay.y);',
      '  vec2 dir1 = normalize(vec2(0.83, 0.55));',
      '  vec2 dir2 = normalize(vec2(-0.42, 0.91));',
      '  vec2 dir3 = normalize(vec2(0.95, -0.31));',
      '  float k1 = 6.28318530718 / 0.7;',
      '  float k2 = 6.28318530718 / 1.15;',
      '  float k3 = 6.28318530718 / 1.8;',
      '  float phase1 = dot(dir1, p) * k1 + uTime * 1.3;',
      '  float phase2 = dot(dir2, p) * k2 + uTime * 1.0;',
      '  float phase3 = dot(dir3, p) * k3 + uTime * 0.7;',
      '  float fade1 = 1.0 - smoothstep(1.0, 3.14159265359, fwidth(phase1));',
      '  float fade2 = 1.0 - smoothstep(1.0, 3.14159265359, fwidth(phase2));',
      '  float fade3 = 1.0 - smoothstep(1.0, 3.14159265359, fwidth(phase3));',
      '  float hxx = -0.012 * k1 * k1 * sin(phase1) * dir1.x * dir1.x * fade1',
      '            - 0.025 * k2 * k2 * sin(phase2) * dir2.x * dir2.x * fade2',
      '            - 0.04 * k3 * k3 * sin(phase3) * dir3.x * dir3.x * fade3;',
      '  float hyy = -0.012 * k1 * k1 * sin(phase1) * dir1.y * dir1.y * fade1',
      '            - 0.025 * k2 * k2 * sin(phase2) * dir2.y * dir2.y * fade2',
      '            - 0.04 * k3 * k3 * sin(phase3) * dir3.y * dir3.y * fade3;',
      '  float hxy = -0.012 * k1 * k1 * sin(phase1) * dir1.x * dir1.y * fade1',
      '            - 0.025 * k2 * k2 * sin(phase2) * dir2.x * dir2.y * fade2',
      '            - 0.04 * k3 * k3 * sin(phase3) * dir3.x * dir3.y * fade3;',
      '  float s = depth * 0.25;',
      '  float det = (1.0 + s * hxx) * (1.0 + s * hyy) - s * s * hxy * hxy;',
      '  float factor = clamp(max(0.0, 1.0 / (abs(det) + 0.22) - 1.0 / 1.22) * 0.20, 0.0, 0.35);',
      '  float sunGate = smoothstep(0.0, 0.08, uSunDir.y);',
      '  float gate = smoothstep(0.08, 0.3, depth) * (1.0 - smoothstep(3.5, 6.0, depth)) * exp(-0.35 * depth) * sunGate * valid;',
      '  return factor * gate;',
      '}',
      '',
      'void main() {',
      '  vec2 uv = gl_FragCoord.xy / uResolution; // NO Y flip',
      '',
      '  float depthVal = texture2D(uDepth, uv).x;',
      '  float sceneViewZ = perspectiveDepthToViewZ(depthVal, uNear, uFar);',
      '  float waterZ = vViewPos.z;',
      '',
      '  float path;',
      '  if (depthVal >= 0.99999) {',
      '    path = 50.0;',
      '  } else {',
      '    path = max(0.0, waterZ - sceneViewZ) / max(abs(normalize(vViewPos).z), 0.18);',
      '  }',
      '',
      '  // Fine rippling normal from 2 differently scaled moving texture samples.',
      '  vec2 flow1 = vWorldPos.xz * 0.055 + vec2(uTime * 0.045, uTime * 0.028);',
      '  vec2 flow2 = vWorldPos.xz * 0.16 - vec2(uTime * 0.075, uTime * 0.052);',
      '  vec3 n1 = texture2D(uNormalMap, flow1).xyz * 2.0 - 1.0;',
      '  vec3 n2 = texture2D(uNormalMap, flow2).xyz * 2.0 - 1.0;',
      '  vec3 ripple = normalize(vec3(n1.x * 0.12 + n2.x * 0.08, 1.0, n1.y * 0.12 + n2.y * 0.08));',
      '  vec3 normal = normalize(vWaveNormal + (ripple - vec3(0.0, 1.0, 0.0)) * 1.35);',
      '  normal = normalize(normal);',
      '',
      '  // Refraction perturbation, small signed xz * ~0.005-0.015 * clamp(path,0,2)',
      '  float perturbAmt = 0.010 * clamp(path, 0.0, 2.0);',
      '  vec2 offsetUV = uv + normal.xz * perturbAmt;',
      '  vec2 refractedUV = uv;',
      '  float offsetDepth = texture2D(uDepth, offsetUV).x;',
      '  if (offsetDepth < 0.99999) {',
      '    float offsetSceneZ = perspectiveDepthToViewZ(offsetDepth, uNear, uFar);',
      '    if (!(offsetSceneZ > waterZ - 0.02)) {',
      '      refractedUV = offsetUV;',
      '    }',
      '  } else {',
      '    refractedUV = offsetUV;',
      '  }',
      '',
      '  vec3 sceneColor = texture2D(uSceneColor, refractedUV).rgb;',
      '',
      '  // Beer-Lambert per-channel attenuation: red absorbed first.',
      '  vec3 attenuation = vec3(1.15, 0.12, 0.065);',
      '  vec3 T = exp(-attenuation * path);',
      '',
      '  // In-scatter: turquoise shallow, deep navy offshore.',
      '  vec3 shallowScatter = vec3(0.012, 0.27, 0.42);',
      '  vec3 deepScatter = vec3(0.005, 0.048, 0.14);',
      '  float deepMix = smoothstep(1.5, 18.0, path);',
      '  vec3 scatter = mix(shallowScatter, deepScatter, deepMix);',
      '',
      '  // Minimum depth where terrain is very shallow: keep lagoon clear.',
      '  float shallowBoost = (1.0-smoothstep(0.05,0.6,path));',
      '  vec3 transmitted = sceneColor * T + scatter * (1.0 - T);',
      '  transmitted = mix(transmitted, sceneColor * mix(vec3(0.88, 0.97, 1.0), T, 0.65) + shallowScatter * 0.12, shallowBoost * 0.5);',
      '  float causticFactor = receiverCaustic(refractedUV);',
      '  transmitted += sceneColor * T * uCausticStrength * causticFactor * vec3(1.0, 0.96, 0.88);',
      '',
      '  vec3 viewDir = normalize(cameraPosition - vWorldPos);',
      '  float F0 = 0.0204;',
      '  float fresnel = F0 + (1.0 - F0) * pow(1.0 - max(dot(viewDir, normal), 0.0), 5.0);',
      '',
      '  vec3 reflectDir = reflect(-viewDir, normal);',
      '  vec3 skyColor = decodeSRGB(texture2D(uSkyDisplay, equirectUV(reflectDir)).rgb);',
      '  skyColor = clamp(skyColor, 0.0, 1.0);',
      '',
      '  vec3 color = mix(transmitted, skyColor, clamp(fresnel, 0.0, 1.0));',
      '',
      '  // Sharp sun glints.',
      '  vec3 halfVec = normalize(viewDir + normalize(uSunDir));',
      '  float sunGate = smoothstep(0.0, 0.08, uSunDir.y);',
      '  vec2 glitterUV1 = vWorldPos.xz * 0.17 + vec2(uTime * 0.045, uTime * 0.028);',
      '  vec2 glitterUV2 = vWorldPos.xz * 0.33 - vec2(uTime * 0.075, uTime * 0.052);',
      '  vec3 glitterN1 = texture2D(uNormalMap, glitterUV1, 0.15).xyz * 2.0 - 1.0;',
      '  vec3 glitterN2 = texture2D(uNormalMap, glitterUV2, 0.15).xyz * 2.0 - 1.0;',
      '  vec2 capDir1 = normalize(vec2(0.83, 0.55));',
      '  vec2 capDir2 = normalize(vec2(-0.42, 0.91));',
      '  vec2 capDir3 = normalize(vec2(0.95, -0.31));',
      '  float capPhase1 = dot(capDir1, vWorldPos.xz) * (6.28318530718 / 0.45) + uTime * 2.1 + 0.35 * sin(dot(capDir2, vWorldPos.xz) * 0.37 + 1.7);',
      '  float capPhase2 = dot(capDir2, vWorldPos.xz) * (6.28318530718 / 0.76) + uTime * 1.6 + 0.35 * sin(dot(capDir3, vWorldPos.xz) * 0.29 + 4.1);',
      '  float capPhase3 = dot(capDir3, vWorldPos.xz) * (6.28318530718 / 1.27) + uTime * 1.15 + 0.35 * sin(dot(capDir1, vWorldPos.xz) * 0.23 + 2.3);',
      '  float capFade1 = 1.0 - smoothstep(1.0, 3.14159265359, fwidth(capPhase1));',
      '  float capFade2 = 1.0 - smoothstep(1.0, 3.14159265359, fwidth(capPhase2));',
      '  float capFade3 = 1.0 - smoothstep(1.0, 3.14159265359, fwidth(capPhase3));',
      '  vec2 capSlope = capDir1 * (0.035 * cos(capPhase1) * capFade1) + capDir2 * (0.030 * cos(capPhase2) * capFade2) + capDir3 * (0.042 * cos(capPhase3) * capFade3);',
      '  vec3 glitterNormal = normalize(normal + vec3(glitterN1.x * 0.05 + glitterN2.x * 0.05 + capSlope.x, 0.0, glitterN1.y * 0.05 + glitterN2.y * 0.05 + capSlope.y));',
      '  float narrowGlint = pow(max(dot(glitterNormal, halfVec), 0.0), 600.0) * 2.2;',
      '  float broadGlint = pow(max(dot(normal, halfVec), 0.0), 200.0) * 0.72;',
      '  float spec = (narrowGlint + broadGlint) * sunGate;',
      '  color += uSunColor * spec;',
      '',
      '  // Horizon blend toward sky horizon colour (not a hard edge).',
      '  float horizonFactor = (1.0-smoothstep(0.02,0.18,viewDir.y));',
      '  vec3 horizonColor = decodeSRGB(texture2D(uSkyDisplay, vec2(0.5, 0.5)).rgb);',

      '  color = mix(color, horizonColor, horizonFactor * 0.55);',
      '',
      '  // Shore foam: irregular narrow lace, d ~ 0.2-2 m.',
      '  float d = vShoreDist;',
      '  float breaking = 0.9 + 0.35 * sin(vWorldPos.z * 0.55 + uTime * 1.4)',
      '                 + 0.25 * sin(vWorldPos.z * 1.35 - uTime * 0.9 + 2.1)',
      '                 + 0.18 * sin(vWorldPos.z * 3.1 + uTime * 2.2);',
      '  float vf = path * max(viewDir.y, 0.12);',
      '  float shoreGate = (1.0 - smoothstep(8.0, 14.0, d)) * smoothstep(-1.5, 0.2, d);',
      '  float edgeNoise = fbm(vWorldPos.xz * vec2(0.9, 1.7) + vec2(uTime * 0.35, -uTime * 0.22));',
      '  float edge = 0.10 + 0.10 * breaking * 0.5 + 0.14 * edgeNoise;',
      '  float foamBand = (1.0 - smoothstep(edge, edge + 0.16, vf)) * smoothstep(0.005, 0.035, vf) * shoreGate;',
      '  float web1 = valueNoise(vWorldPos.xz * vec2(3.2, 5.5) + vec2(uTime * 0.55, -uTime * 0.38));',
      '  float web2 = valueNoise(vWorldPos.xz * vec2(9.0, 14.0) - vec2(uTime * 0.85, uTime * 0.6));',
      '  float web3 = fbm(vWorldPos.xz * vec2(5.0, 8.5) + vec2(-uTime * 0.45, uTime * 0.3));',
      '  float lace = smoothstep(0.52, 0.78, web1 * 0.55 + web3 * 0.45 + foamBand * 0.18);',
      '  float strands = smoothstep(0.62, 0.92, 1.0 - abs(2.0 * web2 - 1.0));',
      '  float bubbles = smoothstep(0.68, 0.95, valueNoise(vWorldPos.xz * 18.0 + uTime * 0.9));',
      '  float holes = smoothstep(0.35, 0.62, web1 * 0.6 + web2 * 0.4);',
      '  float foam = clamp(foamBand * (lace * 0.75 + strands * 0.45 + bubbles * 0.35) * (0.35 + 0.65 * holes), 0.0, 1.0);',
      '  foam *= 0.55 + 0.25 * smoothstep(0.0, 0.12, vf);',
      '  float legacyFoam = foam;',
      '  // Stage12 surf: 4.7 m crest train travelling toward land (d decreases with t).',
      '  // Noisy world-space edge displacement: small-scale + broad curvature, zero-mean',
      '  // in phase so mean translation stays 1.25 m/s at 4.7 m wavelength.',
      '  float surfEdgeNoise = valueNoise(vec2(vWorldPos.z * 1.65, d * 0.55 + uTime * 0.35)) - 0.5;',
      '  float broadCurve = valueNoise(vec2(vWorldPos.z * 0.11, d * 0.06 + uTime * 0.03)) - 0.5;',
      '  float edgeDisp = 0.20 * surfEdgeNoise + 0.55 * broadCurve;',
      '  float surfPhase = (d + edgeDisp + 1.25 * uTime + 0.32 * sin(vWorldPos.z * 0.21) + 0.14 * sin(vWorldPos.z * 0.63)) / 4.7;',
      '  float surfF = fract(surfPhase);',
      '  float crestDistM = min(surfF, 1.0 - surfF) * 4.7;',
      '  float alongshore = 0.5 + 0.5 * valueNoise(vec2(vWorldPos.z * 0.07, 1.7));',
      '  float alongshore2 = 0.5 + 0.5 * valueNoise(vec2(vWorldPos.z * 0.19 + 4.3, 0.6));',
      '  float alongshore3 = 0.5 + 0.5 * valueNoise(vec2(vWorldPos.z * 0.43 + 9.1, 2.9));',
      '  float surfAmp = clamp(0.55 + 0.45 * alongshore + 0.15 * (alongshore2 - 0.5), 0.45, 1.0);',
      '  float crestWidth = clamp(0.08 + 0.20 * alongshore + 0.14 * alongshore2 + 0.10 * (alongshore3 - 0.5), 0.08, 0.42);',
      '  float crestAA = max(fwidth(crestDistM), 0.02);',
      '  float crest = 1.0 - smoothstep(crestWidth * 0.5 - crestAA, crestWidth * 0.5 + crestAA, crestDistM);',
      '  float surfPatch = clamp(web1 * 0.45 + web3 * 0.35 + alongshore * 0.35 + alongshore3 * 0.25 - 0.35, 0.0, 1.0);',
      '  float gap = smoothstep(0.30, 0.62, surfPatch);',
      '  float wisp = smoothstep(0.55, 0.85, web2 * 0.6 + web1 * 0.4) * (1.0 - gap);',
      '  crest *= clamp(gap * 0.85 + wisp * 0.35 + bubbles * 0.15, 0.0, 1.0);',
      '  float crestCore = 1.0 - smoothstep(crestWidth * 0.22 - crestAA, crestWidth * 0.22 + crestAA, crestDistM);',
      '  crest = clamp(crest * 0.75 + crestCore * gap * 0.45, 0.0, 1.0);',
      '  float tailMask = smoothstep(0.025, 0.07, surfF) * (1.0 - smoothstep(0.22, 0.30, surfF));',
      '  float tailNoise = clamp(web1 * 0.40 + web3 * 0.30 + strands * 0.45 + bubbles * 0.35 + alongshore2 * 0.15, 0.0, 1.0);',
      '  float tailPattern = smoothstep(0.38, 0.72, tailNoise) * (0.15 + 0.85 * holes);',
      '  float tail = tailMask * tailPattern * 0.42 * surfAmp;',
      '  float swashGate = (1.0 - smoothstep(2.5, 4.5, d)) * smoothstep(0.005, 0.035, vf) * (1.0 - smoothstep(0.5, 1.0, vf));',
      '  float swash = legacyFoam * (0.4 + 0.4 * valueNoise(vec2(vWorldPos.z * 0.5, uTime * 0.4))) * swashGate;',
      '  float surfGate = smoothstep(0.3, 0.7, d) * (1.0 - smoothstep(8.0, 12.0, d)) * smoothstep(0.005, 0.04, vf) * (1.0 - smoothstep(0.5, 1.0, vf));',
      '  float newFoam = max(clamp(crest * 0.95 * surfAmp + tail, 0.0, 1.0) * surfGate, swash);',
      '  if (uSurfStrength > 0.0) foam = mix(legacyFoam, newFoam, clamp(uSurfStrength, 0.0, 1.0));',
      '  color = mix(color, vec3(0.88, 0.94, 0.97), foam * 0.62);',
      '',
      '  if (uDebug == 1) {',
      '    color = vec3(clamp(path / 10.0, 0.0, 1.0));',
      '  } else if (uDebug == 2) {',
      '    float rejected = (refractedUV == uv) ? 1.0 : 0.0;',
      '    color = vec3(rejected, legacyFoam, 0.0);',
      '  } else if (uDebug == 3) {',
      '    color = vec3(clamp(causticFactor / 0.35, 0.0, 1.0));',
      '  } else if (uDebug == 4) {',
      '    color = vec3((depthVal >= 0.99999) ? 0.0 : newFoam);',
      '  }',
      '',
      '  gl_FragColor = vec4(color, 1.0);',
      '  #include <tonemapping_fragment>',
      '  #include <encodings_fragment>',
      '}'
    ].join('\n');

    var sunDir = new THREE.Vector3(0.5, 0.65, 0.35).normalize();
    if (env && env.sunDir) sunDir.copy(env.sunDir).normalize();
    var sunColor = new THREE.Color(1.0, 0.95, 0.85);
    if (env && env.sunColor) sunColor.set(env.sunColor);

    var uniforms = {
      uSceneColor: { value: target.texture },
      uDepth: { value: depthTexture },
      uSkyDisplay: { value: skyTexture || fallbackNormal },
      uNormalMap: { value: normalTexture },
      uResolution: { value: new THREE.Vector2(drawingBufferSize.x, drawingBufferSize.y) },
      uNear: { value: 0.1 },
      uFar: { value: 2000 },
      uTime: { value: 0 },
      uSunDir: { value: sunDir },
      uSunColor: { value: sunColor },
      uDebug: { value: 0 },
      uInvProjection: { value: new THREE.Matrix4() },
      uCameraWorld: { value: new THREE.Matrix4() },
      uCausticStrength: { value: 1 },
      uSurfStrength: { value: 1 }
    };

    var material = new THREE.ShaderMaterial({
      uniforms: uniforms,
      vertexShader: vertexShader,
      fragmentShader: fragmentShader,
      extensions: { derivatives: true }, // WebGL1 fallback for capillary anti-aliasing
      transparent: false,
      depthTest: true,
      depthWrite: true,
      side: THREE.FrontSide,
      toneMapped: true
    });

    var mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(WATER_CENTER_X, 0, 0);
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;

    if (scene) scene.add(mesh);

    // ------------------------------------------------------------------
    // API
    // ------------------------------------------------------------------
    function resize(w, h) {
      // w,h are CSS dimensions; actual size is the drawing buffer.
      var size = new THREE.Vector2(1, 1);
      if (renderer) {
        renderer.getDrawingBufferSize(size);
      } else {
        size.set(Math.max(1, w || rememberedFullWidth || 1), Math.max(1, h || rememberedFullHeight || 1));
      }
      if (size.x < 1) size.x = 1;
      if (size.y < 1) size.y = 1;
      rememberedFullWidth = size.x;
      rememberedFullHeight = size.y;
      var scaled = scaledSize(size.x, size.y);
      // Avoid redundant reallocations when size is unchanged.
      if (target.width !== scaled.x || target.height !== scaled.y) {
        target.setSize(scaled.x, scaled.y);
        depthTexture.image.width = scaled.x;
        depthTexture.image.height = scaled.y;
      }
      uniforms.uResolution.value.set(size.x, size.y);
      return target;
    }

    function setPrepassScale(value) {
      if (value !== 1 && value !== 0.75 && value !== 0.5) return currentPrepassScale;
      if (value === currentPrepassScale) return currentPrepassScale;
      currentPrepassScale = value;
      prepassScale = value;
      resize(rememberedFullWidth, rememberedFullHeight);
      return currentPrepassScale;
    }

    function getPrepassScale() {
      return currentPrepassScale;
    }

    function renderPrePass(r, s, camera) {
      if (!r || !s || !camera) return;
      var prevTarget = r.getRenderTarget();
      var prevToneMapping = r.toneMapping;
      var prevOutputEncoding = r.outputEncoding;
      var prevVisible = mesh.visible;

      if (camera.near !== undefined) uniforms.uNear.value = camera.near;
      if (camera.far !== undefined) uniforms.uFar.value = camera.far;
      camera.updateMatrixWorld(true);
      uniforms.uInvProjection.value.copy(camera.projectionMatrixInverse);
      uniforms.uCameraWorld.value.copy(camera.matrixWorld);

      mesh.visible = false;
      try {
        r.toneMapping = THREE.NoToneMapping;
        r.outputEncoding = THREE.LinearEncoding;
        r.setRenderTarget(target);
        r.clear();
        r.render(s, camera);
      } finally {
        r.setRenderTarget(prevTarget);
        r.toneMapping = prevToneMapping;
        r.outputEncoding = prevOutputEncoding;
        mesh.visible = prevVisible;
      }
    }

    function update(t) {
      uniforms.uTime.value = (typeof t === 'number') ? t : 0;
      if (env && env.sunDir) uniforms.uSunDir.value.copy(env.sunDir).normalize();
      if (env && env.sunColor) uniforms.uSunColor.value.set(env.sunColor);
      if (env && env.skyDisplay) uniforms.uSkyDisplay.value = env.skyDisplay;
    }

    function setDebug(mode) {
      uniforms.uDebug.value = (mode === 1 || mode === 2 || mode === 3 || mode === 4) ? mode : 0;
    }

    function setSurfEnabled(enabled) {
      uniforms.uSurfStrength.value = enabled ? 1 : 0;
    }

    function setCausticsEnabled(enabled) {
      uniforms.uCausticStrength.value = enabled ? 1 : 0;
    }

    return {
      mesh: mesh,
      resize: resize,
      renderPrePass: renderPrePass,
      update: update,
      setDebug: setDebug,
      setSurfEnabled: setSurfEnabled,
      setCausticsEnabled: setCausticsEnabled,
      setPrepassScale: setPrepassScale,
      getPrepassScale: getPrepassScale,
      target: target
    };
  };
})();
