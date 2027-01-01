(function () {
  'use strict';

  var SKY_DISPLAY_URL = 'assets/photoreal/kloppenheim_05_puresky/sky-display.jpg';
  var SKY_HDR_URL = 'assets/photoreal/kloppenheim_05_puresky/sky.hdr';

  var FALLBACK_SKY_COLOR = 0x9ec8e8;
  var FALLBACK_GROUND_COLOR = 0x6b7a6a;
  var HAZE_COLOR = 0xcfe4f2;

  function loadTextureAsync(loader, url) {
    if (typeof loader.loadAsync === 'function') {
      return loader.loadAsync(url);
    }
    return new Promise(function (resolve, reject) {
      loader.load(
        url,
        function (texture) { resolve(texture); },
        undefined,
        function (err) { reject(err); }
      );
    });
  }

  function loadHDRAsync(url) {
    if (typeof THREE.RGBELoader !== 'function') {
      return Promise.reject(new Error('THREE.RGBELoader is not available'));
    }
    var loader = new THREE.RGBELoader().setDataType(THREE.HalfFloatType);
    if (typeof loader.loadAsync === 'function') {
      return loader.loadAsync(url);
    }
    return new Promise(function (resolve, reject) {
      loader.load(
        url,
        function (texture) { resolve(texture); },
        undefined,
        function (err) { reject(err); }
      );
    });
  }

  function init(renderer, scene) {
    if (!renderer || !scene) {
      return Promise.reject(new Error('env.init requires renderer and scene'));
    }
    if (typeof THREE === 'undefined') {
      return Promise.reject(new Error('THREE global is not available'));
    }

    // Renderer: fixed sunny daylight photo-target settings.
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.90;
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;

    // Subtle natural haze only (pure sky photo is not used as a flat scene).
    scene.fog = new THREE.FogExp2(HAZE_COLOR, 0.0008);

    // Fixed sun: elevation ~62 degrees, slight cross-shore azimuth.
    // Direction is defined in world space; +Z is shore-normal, +X is along shore.
    var elevationDeg = 62;
    var azimuthDeg = 18; // slight cross-shore offset from due south / +Z
    var elevation = THREE.MathUtils.degToRad(elevationDeg);
    var azimuth = THREE.MathUtils.degToRad(azimuthDeg);

    // Direction TO the sun (from origin / target).
    var sunDir = new THREE.Vector3(
      Math.cos(elevation) * Math.sin(azimuth),
      Math.sin(elevation),
      Math.cos(elevation) * Math.cos(azimuth)
    ).normalize();

    var sunColor = new THREE.Color(0xfff8ec);

    var targetPosition = new THREE.Vector3(-15, 0, 0);
    var sunDistance = 220;
    var sunPosition = targetPosition.clone().addScaledVector(sunDir, sunDistance);

    var sun = new THREE.DirectionalLight(sunColor, 1.85);
    sun.position.copy(sunPosition);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    sun.shadow.camera.left = -110;
    sun.shadow.camera.right = 110;
    sun.shadow.camera.top = 110;
    sun.shadow.camera.bottom = -110;
    sun.shadow.camera.near = 20;
    sun.shadow.camera.far = 420;
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.normalBias = 0.03;
    sun.shadow.bias = -0.0002;
    sun.target.position.copy(targetPosition);
    sun.target.updateMatrixWorld();
    scene.add(sun);
    scene.add(sun.target);

    // Modest fill only: HDR environment already provides ambient illumination.
    var hemisphere = new THREE.HemisphereLight(0xbdd9f2, FALLBACK_GROUND_COLOR, 0.30);
    scene.add(hemisphere);

    var ambient = new THREE.AmbientLight(0xffffff, 0.08);
    scene.add(ambient);

    var textureLoader = new THREE.TextureLoader();
    textureLoader.setCrossOrigin('anonymous');

    var pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();

    var skyDisplay = null;
    var envMap = null;
    var envRT = null;

    // Load display sky (JPEG) and HDR environment in parallel, non-fatally.
    var skyPromise = loadTextureAsync(textureLoader, SKY_DISPLAY_URL)
      .then(function (texture) {
        texture.encoding = THREE.sRGBEncoding;
        texture.mapping = THREE.EquirectangularReflectionMapping;
        texture.anisotropy = renderer.capabilities ? renderer.capabilities.getMaxAnisotropy() : 4;
        skyDisplay = texture;
        scene.background = texture;
        return texture;
      })
      .catch(function (err) {
        console.warn('[LFCoast.env] Sky display texture failed to load, using fallback color.', err && err.message ? err.message : err);
        if (!scene.background) {
          scene.background = new THREE.Color(FALLBACK_SKY_COLOR);
        }
        return null;
      });

    var hdrPromise = loadHDRAsync(SKY_HDR_URL)
      .then(function (hdrTexture) {
        hdrTexture.mapping = THREE.EquirectangularReflectionMapping;
        // RGBELoader already produces HalfFloatType data in r128; enforce intent.
        if (hdrTexture.type !== undefined) {
          hdrTexture.type = THREE.HalfFloatType;
        }
        hdrTexture.encoding = THREE.LinearEncoding;
        envRT = pmrem.fromEquirectangular(hdrTexture);
        envMap = envRT.texture;
        scene.environment = envMap;
        // Retain the render target so it is not garbage-collected.
        scene.userData.envRT = envRT;
        scene.userData.envMap = envMap;
        if (hdrTexture.dispose) {
          hdrTexture.dispose();
        }
        return envMap;
      })
      .catch(function (err) {
        console.warn('[LFCoast.env] HDR environment failed to load, using fallback environment.', err && err.message ? err.message : err);
        return null;
      });

    return Promise.all([skyPromise, hdrPromise]).then(function () {
      // Fallback environment: derive a PMREM from the display sky if possible,
      // otherwise leave scene.environment unset and rely on lights only.
      if (!envMap) {
        if (skyDisplay) {
          try {
            envRT = pmrem.fromEquirectangular(skyDisplay);
            envMap = envRT.texture;
            scene.environment = envMap;
            scene.userData.envRT = envRT;
            scene.userData.envMap = envMap;
          } catch (e) {
            console.warn('[LFCoast.env] Fallback PMREM from display sky failed.', e && e.message ? e.message : e);
            envMap = skyDisplay;
          }
        } else {
          if (!scene.background) {
            scene.background = new THREE.Color(FALLBACK_SKY_COLOR);
          }
          envMap = null;
        }
      }

      if (!skyDisplay) {
        // Return a fallback texture-like placeholder only if no texture loaded;
        // callers expecting a Texture for water sampling should guard for null.
        // Prefer creating a 1x1 fallback texture so the contract stays usable.
        try {
          var data = new Uint8Array([158, 200, 232, 255]);
          skyDisplay = new THREE.DataTexture(data, 1, 1);
          skyDisplay.encoding = THREE.sRGBEncoding;
          skyDisplay.mapping = THREE.EquirectangularReflectionMapping;
          skyDisplay.needsUpdate = true;
        } catch (e) {
          skyDisplay = null;
        }
      }

      // Ensure a single shadow render is scheduled after scene setup.
      renderer.shadowMap.needsUpdate = true;

      return {
        sunDir: sunDir,
        sunColor: sunColor,
        skyDisplay: skyDisplay,
        envMap: envMap
      };
    });
  }

  window.LFCoast = window.LFCoast || {};
  window.LFCoast.env = {
    init: init
  };
})();
