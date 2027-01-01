(function () {
  'use strict';

  var THREE = window.THREE;
  var LF = window.LFCoast || (window.LFCoast = {});

  var canvas = document.getElementById('coast');
  var loadingEl = document.getElementById('loading');
  var hudEl = document.getElementById('hud');
  var statsEl = document.getElementById('stats');
  var aerialBtn = document.getElementById('aerial');
  var shoreBtn = document.getElementById('shore');
  var dryBtn = document.getElementById('dry');
  var hideHudBtn = document.getElementById('hideHud');

  function setLoading(msg, isError) {
    if (!loadingEl) return;
    loadingEl.textContent = msg;
    loadingEl.setAttribute('role', isError ? 'alert' : 'status');
    loadingEl.setAttribute('aria-live', 'polite');
    if (isError) {
      loadingEl.style.display = 'block';
      loadingEl.style.color = '#ff8a8a';
    }
  }

  function hideLoading() {
    if (!loadingEl) return;
    loadingEl.style.display = 'none';
    loadingEl.textContent = '';
  }

  function fail(err) {
    console.error(err);
    setLoading('Failed to initialize coast scene: ' + (err && err.message ? err.message : String(err)), true);
    throw err;
  }

  if (!THREE) {
    fail(new Error('THREE is not available. Load the local Three.js build before src/main.js.'));
    return;
  }
  if (!canvas) {
    fail(new Error('Canvas #coast not found.'));
    return;
  }

  var params = new URLSearchParams(window.location.search);
  var fastWalk = params.get("walkQuality") === "fast" || (params.get("walkQuality") !== "full" && window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
  var initialDry = params.get('dry') === '1' || params.get('dry') === 'true';
  var initialHideHud = params.get('hideHUD') === '1' || params.get('hideHUD') === 'true' ||
    params.get('hideHud') === '1' || params.get('hideHud') === 'true';

  // Environment configuration: prefer explicit LFCoast.env / LFCoast.config,
  // fall back to deterministic defaults. No network access.
  var envConfig = LF.env || LF.config || {};
  var outputColorSpace = envConfig.outputColorSpace || envConfig.outputEncoding || 'srgb';
  var toneMapping = envConfig.toneMapping || 'aces';
  var toneMappingExposure = typeof envConfig.toneMappingExposure === 'number' ? envConfig.toneMappingExposure : 1.0;

  var renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas: canvas,
      antialias: true,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance'
    });
  } catch (e) {
    fail(e);
    return;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.shadowMap.enabled = true;
  if (THREE.PCFSoftShadowMap !== undefined) renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  // sRGB output
  if (THREE.SRGBColorSpace !== undefined && outputColorSpace !== 'linear') {
    renderer.outputColorSpace = THREE.SRGBColorSpace;
  } else if (THREE.sRGBEncoding !== undefined) {
    renderer.outputEncoding = THREE.sRGBEncoding;
  }
  // ACES tone mapping
  if (toneMapping === 'aces' && THREE.ACESFilmicToneMapping !== undefined) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
  } else if (toneMapping === 'neutral' && THREE.NeutralToneMapping !== undefined) {
    renderer.toneMapping = THREE.NeutralToneMapping;
  } else if (toneMapping === 'none') {
    renderer.toneMapping = THREE.NoToneMapping;
  }
  renderer.toneMappingExposure = toneMappingExposure;

  var scene = new THREE.Scene();
  scene.background = new THREE.Color(0x87b5d6);

  var camera = new THREE.PerspectiveCamera(46, 1, 0.3, 1000);

  var OrbitControls = THREE.OrbitControls || (window.OrbitControls);
  var controls = null;
  if (OrbitControls) {
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 6;
    controls.maxDistance = 230;
    controls.maxPolarAngle = Math.PI / 2 - 0.02; // < PI/2, keep above water plane
    controls.target.set(18, 0, 0);
  }

  var VIEWS = {
    aerial: { position: [27, 105, 24], target: [27, 0, 0] },
    shore: { position: [8, 5, 43], target: [-12, 2, -25] }
  };

  function setView(name) {
    var v = VIEWS[name];
    if (!v) return false;
    if (state && state.walk && state.walk.active) state.walk.exit();
    camera.position.set(v.position[0], v.position[1], v.position[2]);
    if (controls) {
      controls.target.set(v.target[0], v.target[1], v.target[2]);
      controls.update();
    } else {
      camera.lookAt(v.target[0], v.target[1], v.target[2]);
    }
    ['aerial','shore','fish','turtle','ray'].forEach(function(k) {
      var b=document.getElementById(k==='aerial'||k==='shore'?k:k+'View');
      if(b){b.classList.toggle('active',k===name);b.setAttribute('aria-pressed',String(k===name));}
    });
    return true;
  }

  // Recovered memory opens at the shoreline.
  setView('shore');

  var state = {
    renderer: renderer,
    scene: scene,
    camera: camera,
    terrain: null,
    environment: null,
    foliage: null,
    reef: null,
    fish: null, wildlife: null, ray: null, controls: controls,
    water: null,
    setView: setView,
    setDry: null // assigned below
  };
  window.coastState = state;
  window.coastReady = false;

  var isDry = !!initialDry;
  var waterActive = false;

  function setDry(dry) {
    isDry = !!dry;
    if (state.terrain && state.terrain.setWetSandDry) state.terrain.setWetSandDry(isDry || !waterActive);
    if (state.water && state.water.mesh) {
      state.water.mesh.visible = !isDry;
    }
    [state.fish, state.wildlife, state.ray].forEach(function (fauna) { if (fauna && typeof fauna.setDry === "function") fauna.setDry(isDry); });
    if (dryBtn) {
      dryBtn.setAttribute('aria-pressed', String(isDry));
      dryBtn.textContent = isDry ? '顯示海水' : '海床';
    }
    return isDry;
  }
  state.setDry = setDry;

  function setHudVisible(visible) {
    if (!visible && state.walk && state.walk.active) state.walk.exit();
    if (hudEl) hudEl.style.display = visible ? '' : 'none';
    if (hideHudBtn) hideHudBtn.setAttribute('aria-pressed', String(!visible));
  }

  function viewFauna(kind) {
    var p = kind === 'fish' ? state.fish && state.fish.snapshot().positions[0] :
      kind === 'ray' ? state.ray && state.ray.snapshot() : state.wildlife && state.wildlife.snapshot().turtle;
    if (!p) return;
    if (isDry) setDry(false);
    VIEWS[kind] = { position: [p.x + 2, kind === 'fish' ? 7.8 : kind === 'ray' ? 2.5 : 5.8, p.z + 3],
      target: [p.x, p.y, p.z] };
    setView(kind);
  }
  ['fish', 'turtle', 'ray'].forEach(function (kind) {
    var button = document.getElementById(kind + 'View');
    if (button) button.addEventListener('click', function () { viewFauna(kind); });
  });
  if (aerialBtn) aerialBtn.addEventListener('click', function () { setView('aerial'); });
  if (shoreBtn) shoreBtn.addEventListener('click', function () { setView('shore'); });
  if (dryBtn) dryBtn.addEventListener('click', function () { setDry(!isDry); });
  if (hideHudBtn) hideHudBtn.addEventListener('click', function () {
    setHudVisible(hudEl ? hudEl.style.display === 'none' : !initialHideHud);
  });

  setDry(isDry);
  setHudVisible(!initialHideHud);

  function resize() {
    var w = window.innerWidth || canvas.clientWidth || 1;
    var h = window.innerHeight || canvas.clientHeight || 1;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(w, h, false);
    if (state.water && typeof state.water.resize === 'function') {
      try { state.water.resize(w, h); } catch (e) { console.error('water.resize failed', e); }
    }
  }
  window.addEventListener('resize', resize);

  // Frame timing ring buffer (actual measured deltas only)
  var RING_SIZE = 120;
  var frameTimes = new Float64Array(RING_SIZE);
  var ringIndex = 0;
  var ringCount = 0;
  var lastStatsTime = 0;

  function updateStats(now) {
    if (!statsEl || now - lastStatsTime < 250) return;
    lastStatsTime = now;
    var sum = 0;
    for (var i = 0; i < ringCount; i++) sum += frameTimes[i];
    var avg = ringCount ? sum / ringCount : 0;
    var fps = avg > 0 ? (1000 / avg) : 0;
    var info = renderer.info ? renderer.info.render : { calls: 0, triangles: 0 };
    statsEl.textContent = 'FPS: ' + (ringCount ? fps.toFixed(1) : '—') +
      ' | Calls: ' + info.calls + ' | Triangles: ' + info.triangles;
  }

  var clock = new THREE.Clock();
  var started = false;

  function renderLoop() {
    requestAnimationFrame(renderLoop);
    var dt = clock.getDelta();
    var t = clock.elapsedTime;
    var now = performance.now();

    if (dt > 0 && isFinite(dt)) {
      frameTimes[ringIndex] = dt * 1000;
      ringIndex = (ringIndex + 1) % RING_SIZE;
      if (ringCount < RING_SIZE) ringCount++;
    }

    try {
      if (state.terrain && typeof state.terrain.update === 'function') state.terrain.update(t);
      if (state.water && typeof state.water.update === 'function') state.water.update(t);
      if (state.walk && state.walk.active) state.walk.update(dt);
      else if (controls) controls.update();
      if (state.foliage && typeof state.foliage.update === "function") state.foliage.update(camera, fastWalk && state.walk && state.walk.active ? 0 : undefined);
      if (state.fish) state.fish.update(t);
      if (state.wildlife) state.wildlife.update(t);
      if (state.ray) state.ray.update(t);

      if (state.water && waterActive && !isDry && typeof state.water.renderPrePass === 'function') {
        state.water.renderPrePass(renderer, scene, camera);
        renderer.setRenderTarget(null);
      }
      renderer.render(scene, camera);
      updateStats(now);
    } catch (e) {
      console.error('Render loop error', e);
    }
  }

  function callMaybeAsync(fn, thisArg) {
    if (typeof fn !== 'function') return Promise.resolve(null);
    try {
      var r = fn.call(thisArg);
      return Promise.resolve(r);
    } catch (e) {
      return Promise.reject(e);
    }
  }

  function initModule(mod, method, args) {
    if (!mod) return Promise.resolve(null);
    if (typeof mod[method] === 'function') return callMaybeAsync(mod[method], mod).then(function (r) { return r || mod; });
    if (typeof mod.init === 'function') return callMaybeAsync(mod.init, mod).then(function (r) { return r || mod; });
    if (typeof mod.create === 'function') return callMaybeAsync(mod.create, mod).then(function (r) { return r || mod; });
    return Promise.resolve(mod);
  }

  async function initialize() {
    setLoading('Loading environment…');
    resize();

    try {
      // Async initialize environment, terrain
      state.environment = await LF.env.init(renderer, scene);

      setLoading('Loading terrain…');
      state.terrain = await Promise.resolve(LF.terrain.create(scene));

      // Terrain may expose a mesh/group to add
      if (state.terrain) {
        var tObj = state.terrain.mesh || state.terrain.group || state.terrain.object || null;
        if (tObj && tObj.isObject3D && !tObj.parent) scene.add(tObj);
        else if (state.terrain.isObject3D && !state.terrain.parent) scene.add(state.terrain);
      }

      setLoading('Populating foliage and reef…');
      var foliageMod = LF.foliage || null;
      var reefMod = LF.reef || null;

      var foliagePromise = (foliageMod && typeof foliageMod.populate === 'function')
        ? foliageMod.populate(scene, state.terrain)
        : Promise.resolve(foliageMod);
      var reefPromise = (reefMod && typeof reefMod.populate === 'function')
        ? reefMod.populate(scene, state.terrain)
        : Promise.resolve(reefMod);

      var settled = await Promise.all([foliagePromise, reefPromise]);
      state.foliage = settled[0] || foliageMod;
      state.reef = settled[1] || reefMod;

      // Add populated groups if returned / exposed
      [state.foliage, state.reef].forEach(function (m) {
        if (!m) return;
        var o = m.group || m.mesh || m.object || null;
        if (o && o.isObject3D && !o.parent) scene.add(o);
        else if (m.isObject3D && !m.parent) scene.add(m);
      });

      // Water: guard absent (this file may run before water module)
      setLoading("Populating reef wildlife…");
      state.fish = LF.fish.create(scene, state.terrain);
      state.wildlife = LF.wildlife.create(scene, state.terrain);
      state.ray = LF.ray.create(scene, state.terrain);
      [state.fish, state.wildlife, state.ray].forEach(function (fauna) { if (fauna.group && !fauna.group.parent) scene.add(fauna.group); });

      if (LF.water && typeof LF.water.create === 'function') {
        setLoading('Loading water…');
        try {
          var w = LF.water.create(scene, state.terrain, state.environment, renderer);
          state.water = await Promise.resolve(w);
          if (state.water && state.water.mesh && !state.water.mesh.parent) scene.add(state.water.mesh);
          waterActive = !!(state.water && state.water.mesh);
          if (typeof state.water.resize === 'function') state.water.resize(window.innerWidth, window.innerHeight);
          setDry(isDry);
        } catch (e) {
          console.error('Water creation failed; continuing without water', e);
          state.water = null;
          waterActive = false;
        }
      } else {
        state.water = null;
        waterActive = false;
      }

      if (renderer.shadowMap) renderer.shadowMap.needsUpdate = true;
      scene.traverse(function (o) { if (o && o.material) (Array.isArray(o.material)?o.material:[o.material]).forEach(m=>{if ("envMapIntensity" in m) m.envMapIntensity=Math.min(m.envMapIntensity,0.18);m.needsUpdate=true;}); });

      resize();
      setView('shore');
      setDry(isDry);
      setHudVisible(!initialHideHud);
      hideLoading();
      if (LF.walk && params.get('walk') !== '0') state.walk=LF.walk.create(state);
      window.coastReady = true;
      if (!started) { started = true; renderLoop(); }
    } catch (err) {
      fail(err);
    }
  }

  initialize();
})();
