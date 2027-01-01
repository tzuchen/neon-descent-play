/**
 * LFCoast Wet Sand
 * ----------------
 * Standalone browser IIFE module. No external imports.
 *
 * Usage (from terrain MeshStandardMaterial.onBeforeCompile, at the end,
 * after the existing `vWorldPos` varying and `uTime` uniform have been
 * declared):
 *
 *   const wetSand = window.LFCoast.wetSand.create();
 *   material.onBeforeCompile = function (shader) {
 *     // ... existing terrain shader setup ...
 *     wetSand.apply(shader);
 *   };
 *
 * API:
 *   wetSand.apply(shader)
 *     Injects the wet-sand uniforms and GLSL into `shader`.
 *     Safe to call on every (re)compile: all uniform objects are
 *     persistent and shared, so runtime changes survive recompiles.
 *     Throws if a required shader anchor is missing or if the
 *     module has already been applied to this shader.
 *
 *   wetSand.setEnabled(bool)
 *     Master switch. Default: true.
 *     When disabled, the effective strength is 0 and the injected
 *     code leaves diffuseColor / roughnessFactor exactly unchanged.
 *
 *   wetSand.setDry(bool)
 *     Dry-sand override. Default: false.
 *     When true, the effective strength is 0 regardless of enabled.
 *
 *   wetSand.setDebug(bool)
 *     Debug visualisation. Default: false.
 *     When true (and the module is effectively enabled), the final
 *     fragment colour is replaced by the wet mask as grayscale.
 *
 * Notes:
 *   - This is a visual approximation only. It reuses the existing
 *     analytic water wave height function; it is not an actual
 *     simulated swash / water-body simulation.
 *   - No geometry or water changes are made.
 *   - Actual sand textures are preserved: the wet effect only
 *     darkens / smooths the already-textured diffuse colour.
 */
(function (global) {
  'use strict';

  var ANCHOR_COMMON = '#include <common>';
  var ANCHOR_ROUGHNESS = '#include <roughnessmap_fragment>';
  var ANCHOR_DITHERING = '#include <dithering_fragment>';
  var MARKER = 'lfWetWaveHeight';

  // GLSL helper. Takes only (xz, d, t) so it never refers to the
  // later-declared vWorldPos / uTime varyings/uniforms.
  // Wave height matches the existing water analytic wave exactly.
  var HELPER_GLSL = [
    'uniform float uLFWetStrength;',
    'uniform float uLFWetDebug;',
    'float lfWetWaveHeight(vec2 xz, float d, float t) {',
    '  float damp = smoothstep(-2.0, 28.0, d);',
    '  float damp2 = 0.25 + 0.75 * damp;',
    '  float sum =',
    '      0.11 * sin(dot(normalize(vec2(0.85, 0.30)), xz) * 6.28318530718 / 38.0 + t * 0.55)',
    '    + 0.065 * sin(dot(normalize(vec2(0.55, -0.83)), xz) * 6.28318530718 / 19.0 + t * 0.85)',
    '    + 0.035 * sin(dot(normalize(vec2(-0.92, 0.39)), xz) * 6.28318530718 / 8.5 + t * 1.35)',
    '    + 0.018 * sin(dot(normalize(vec2(0.30, 0.95)), xz) * 6.28318530718 / 4.2 + t * 1.9);',
    '  float h = sum * damp2;',
    '  return mix(clamp(h, -0.08, 0.08), h, damp);',
    '}'
  ].join('\n');

  // One weighted-max sample for a given lag (seconds).
  // Generated unrolled for lags 0, 0.5, 1.0, 1.5, 2.0, 2.5.
  function sampleGLSL(lag) {
    var tExpr = lag === 0 ? 'uTime' : ('(uTime - ' + lag.toFixed(1) + ')');
    var weight = 'exp(-' + lag.toFixed(1) + ' / 1.3)';
    return (
      '    lfWet = max(lfWet, ' + weight + ' * smoothstep(-0.025, 0.015, ' +
      'lfWetWaveHeight(lfXZ, lfD, ' + tExpr + ') - lfY));'
    );
  }

  var INJECTION_GLSL = [
    '  float lfWetMask = 0.0;',
    '  if (uLFWetStrength > 0.0) {',
    '    vec2 lfXZ = vWorldPos.xz;',
    '    float lfZ = lfXZ.y;',
    '    float lfShoreX = -14.0 + 4.0 * sin(lfZ * 0.035) + 1.8 * sin(lfZ * 0.067 + 1.0);',
    '    float lfD = lfXZ.x - lfShoreX;',
    '    float lfY = vWorldPos.y;',
    '    if (lfD < 0.0 && lfD > -4.5 && lfY >= 0.0 && lfY < 0.17) {',
    '      float lfGate = smoothstep(-4.5, -3.2, lfD)',
    '        * (1.0 - smoothstep(-0.15, 0.0, lfD))',
    '        * (1.0 - smoothstep(0.12, 0.17, lfY));',
    '      float lfWet = 0.0;',
    sampleGLSL(0.0),
    sampleGLSL(0.5),
    sampleGLSL(1.0),
    sampleGLSL(1.5),
    sampleGLSL(2.0),
    sampleGLSL(2.5),
    '      lfWetMask = clamp(lfGate * lfWet, 0.0, 1.0);',
    '    }',
    '  }',
    '  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.73, 0.68, 0.61), lfWetMask);',
    '  roughnessFactor = mix(roughnessFactor, max(0.25, roughnessFactor * 0.55), lfWetMask);'
  ].join('\n');

  var DEBUG_GLSL = [
    ANCHOR_DITHERING,
    '  if (uLFWetDebug > 0.5 && uLFWetStrength > 0.0) {',
    '    gl_FragColor = vec4(vec3(lfWetMask), 1.0);',
    '  }'
  ].join('\n');

  function create() {
    var enabled = true;
    var dry = false;
    var debug = false;

    // Persistent uniform objects, shared across compile/recompile.
    var uniforms = {
      uLFWetStrength: { value: 1.0 },
      uLFWetDebug: { value: 0.0 }
    };

    function syncUniforms() {
      uniforms.uLFWetStrength.value = (enabled && !dry) ? 1.0 : 0.0;
      uniforms.uLFWetDebug.value = debug ? 1.0 : 0.0;
    }
    syncUniforms();

    function apply(shader) {
      if (!shader || !shader.fragmentShader || typeof shader.fragmentShader !== 'string') {
        throw new Error('LFCoast.wetSand.apply: shader.fragmentShader is required.');
      }
      if (!shader.uniforms || typeof shader.uniforms !== 'object') {
        throw new Error('LFCoast.wetSand.apply: shader.uniforms is required.');
      }

      var src = shader.fragmentShader;

      if (src.indexOf(MARKER) !== -1) {
        throw new Error('LFCoast.wetSand.apply: already applied to this shader.');
      }
      if (src.indexOf(ANCHOR_COMMON) === -1) {
        throw new Error('LFCoast.wetSand.apply: missing anchor ' + ANCHOR_COMMON);
      }
      if (src.indexOf(ANCHOR_ROUGHNESS) === -1) {
        throw new Error('LFCoast.wetSand.apply: missing anchor ' + ANCHOR_ROUGHNESS);
      }
      if (src.indexOf(ANCHOR_DITHERING) === -1) {
        throw new Error('LFCoast.wetSand.apply: missing anchor ' + ANCHOR_DITHERING);
      }

      // Share the persistent uniform objects (do not replace them).
      shader.uniforms.uLFWetStrength = uniforms.uLFWetStrength;
      shader.uniforms.uLFWetDebug = uniforms.uLFWetDebug;

      // Insert helper declarations, retaining the include.
      src = src.replace(ANCHOR_COMMON, ANCHOR_COMMON + '\n' + HELPER_GLSL);

      // Wet mask computation, retaining the include.
      src = src.replace(ANCHOR_ROUGHNESS, ANCHOR_ROUGHNESS + '\n' + INJECTION_GLSL);

      // Debug output, retaining the include.
      src = src.replace(ANCHOR_DITHERING, DEBUG_GLSL);

      shader.fragmentShader = src;
    }

    return {
      apply: apply,
      setEnabled: function (value) {
        enabled = !!value;
        syncUniforms();
      },
      setDry: function (value) {
        dry = !!value;
        syncUniforms();
      },
      setDebug: function (value) {
        debug = !!value;
        syncUniforms();
      }
    };
  }

  global.LFCoast = global.LFCoast || {};
  global.LFCoast.wetSand = { create: create };
})(typeof window !== 'undefined' ? window : this);
