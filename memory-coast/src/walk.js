(function () {
  'use strict';
  window.LFCoast = window.LFCoast || {};
  if (window.LFCoast.walk) return;

  var STORIES = [
    {
      id: 'slate',
      name: '潛水寫字板',
      text: '苒：「潮汐表故意少抄一行，等你回來補。」\n\n這是你們小時候的約定：誰先學會看潮汐，就替對方記住回家的路。苒把真正的童年記憶藏進了這塊寫字板，因為雨港的記憶網絡只會複製「回聲」，不會保存一個人真正經歷過的夏天。\n\n你不是被找回來的檔案——你曾經和她一起在這裡笑過。'
    },
    {
      id: 'watch',
      name: '停擺潮汐錶',
      text: '苒：「雨港的鐘走得太快。海龜從來不趕時間，就算你遲到也還算準時。」\n\n錶停在雨港開始改寫記憶的那一刻。為了讓城市永遠「準時」，網絡會刪去人們不合時宜的悲傷與等待——包括苒離開的真相。\n\n她沒有逃走。她選擇留在海岸，把被刪掉的部分一塊一塊藏起來，等你親自走過來取回。'
    },
    {
      id: 'float',
      name: '玻璃浮標',
      text: '苒：「我把這些記憶藏在潮汐誤差裡。總得有一個人替你記住，你叫許澄，不是回聲07。」\n許澄：「這次我終於聽見了。」\n\n浮標玻璃的內側刻著兩個字：許澄。這是她留下最後一份證據。雨港替每個人編了一個號碼，卻遺失了他們的名字。你可以留在海風裡守住這些真實，也可以帶著這個名字回到雨港，讓還沒醒來的人找回自己。'
    }
  ];

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function isFiniteNum(v) { return typeof v === 'number' && isFinite(v); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function create(state) {
    var THREE = window.THREE;
    var active = false;
    var saved = null;
    var x = 0, z = 0, groundY = 0, yaw = 0, pitch = 0;
    var route = null; // {minZ,maxZ}
    var routeBuilt = false;
    var markers = []; // {id,x,z,y,group,visited}
    var markerGroup = null;
    var visited = []; // ids in discovery order
    var choice = null;
    var blocked = false;
    var modal = false; // memory panel open
    var modalKind = null; // 'single' | 'all'
    var modalId = null;
    var keys = {}; // code -> true
    var smoothWalk = !/(?:[?&])smoothWalk=0(?:&|$)/.test(window.location ? window.location.search : '');
    var storyEnabled = !/(?:[?&])memoryStory=0(?:&|$)/.test(window.location ? window.location.search : '');
    var introSeen = false;
    var ending = storyEnabled && !/(?:[?&])ending=0(?:&|$)/.test(window.location.search) && window.LFCoast.ending ? window.LFCoast.ending.create(THREE,state.scene) : null;
    function appendEndingActions() {
      if (!ending || !choice || visited.length !== 3) return;
      var mode = choice === '留在海風裡' ? 'stay' : 'return', actions = el('div','walk-ending-actions');
      function action(label,fn){var b=el('button',null,label);b.type='button';b.addEventListener('click',fn);actions.appendChild(b);}
      action('望向海面',function(){var sx=shoreX(12,z);if(!active||!isFiniteNum(sx))return;closePanel();yaw=Math.PI/2;pitch=0;ending.show(mode,sx,z);});
      action('重新選擇',function(){ending.hide();choice=null;openAllPanel();});
      if(mode==='return')action('帶著微光回城',function(){window.location.assign('../?view=3d&projection=perspective&coastEnding=return');});
      ui.panelBody.appendChild(actions);
    }
    var ringGeo = null;
    var ringMats = null;
    var velocityX = 0, velocityZ = 0;
    var padPointers = {}; // pointerId -> {button, dirs}
    var padHeld = {}; // aggregate directions
    var pointers = {}; // pointerId -> {lastX,lastY}
    var uiBuilt = false;
    var buttonBuilt = false;
    var handlersInstalled = false;
    var pulseTimer = null;
    var lastStatus = '';
    var lastDistText = '';
    var lastArrowText = '';
    var lastHint = '';

    var ui = {};
    var cssText = [
      '#walkUI{position:fixed;inset:0;pointer-events:none;z-index:40;font-family:inherit;color:#2f4a4a;display:none;box-sizing:border-box}',
      '#walkUI *{box-sizing:border-box}',
      '#walkUI .walk-top{position:absolute;top:calc(116px + env(safe-area-inset-top));left:50%;transform:translateX(-50%);pointer-events:auto;display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:center;max-width:calc(100vw - 16px)}',
      '#walkUI .walk-status{background:rgba(250,246,238,.92);border:1px solid rgba(47,74,74,.25);border-radius:999px;padding:6px 12px;font-size:13px;line-height:1.4;box-shadow:0 2px 10px rgba(47,74,74,.12);text-align:center;max-width:fit-content}',
      '#walkUI .walk-actions{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}',
      '#walkUI button{pointer-events:auto;cursor:pointer;background:rgba(250,246,238,.95);color:#2f4a4a;border:1px solid rgba(47,74,74,.35);border-radius:999px;padding:8px 14px;font-size:14px;min-height:40px}',
      '#walkUI button:disabled{opacity:.55;cursor:default}',
      '#walkUI button:focus-visible{outline:3px solid #2a9d8f;outline-offset:2px}',
      '#walkUI .walk-pad{position:absolute;left:12px;bottom:calc(130px + env(safe-area-inset-bottom));pointer-events:auto;display:grid;grid-template-columns:44px 44px 44px;grid-template-rows:44px 44px;gap:6px;align-items:center;justify-items:center}',
      '#walkUI .walk-pad button{width:44px;height:44px;min-height:44px;padding:0;border-radius:12px;font-size:20px;line-height:1;touch-action:none;user-select:none;-webkit-user-select:none}',
      '#walkUI .walk-pad .pad-up{grid-column:2;grid-row:1}',
      '#walkUI .walk-pad .pad-left{grid-column:1;grid-row:2}',
      '#walkUI .walk-pad .pad-down{grid-column:2;grid-row:2}',
      '#walkUI .walk-pad .pad-right{grid-column:3;grid-row:2}',
      '#walkUI .walk-pad button.held{background:#2a9d8f;color:#fff}',
      '#walkUI .walk-hint{position:absolute;left:50%;transform:translateX(-50%);bottom:calc(76px + env(safe-area-inset-bottom));pointer-events:none;font-size:13px;background:rgba(47,74,74,.72);color:#f5efe2;padding:6px 12px;border-radius:999px;white-space:nowrap;max-width:calc(100vw - 180px);overflow:hidden;text-overflow:ellipsis}',
      '#walkUI .walk-panel{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);pointer-events:auto;width:min(420px,calc(100vw - 32px));max-height:calc(100vh - 160px);overflow:auto;background:rgba(250,246,238,.98);border:1px solid rgba(47,74,74,.3);border-radius:16px;padding:18px;box-shadow:0 10px 30px rgba(47,74,74,.25);display:none}',
      '#walkUI .walk-panel h2{margin:0 0 8px;font-size:18px;color:#2f4a4a}',
      '#walkUI .walk-panel p{margin:8px 0;line-height:1.7;font-size:15px;white-space:pre-line}',
      '#walkUI .walk-panel .walk-panel-actions,#walkUI .walk-panel .walk-ending-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}',
      '#walkUI .walk-panel .walk-entry{border-top:1px solid rgba(47,74,74,.15);padding:10px 0}',
      '#walkUI .walk-panel .walk-entry h3{margin:0 0 4px;font-size:15px}',
      '#walkUI .walk-choices{display:none;gap:8px;flex-wrap:wrap;margin-top:12px}',
      '#walkUI .walk-help{width:44px;height:44px;min-height:44px;padding:0;border-radius:50%;font-size:18px;font-weight:700;flex:0 0 auto}',
      '#walkUI .walk-pulse{position:absolute;inset:0;pointer-events:none;box-shadow:inset 0 0 0 0 var(--walk-pulse-color,rgba(42,157,143,0));opacity:0}',
      '#walkUI.found-pulse .walk-pulse{animation:walkPulse 1s ease-out 1}',
      '@keyframes walkPulse{0%{opacity:0;box-shadow:inset 0 0 60px 12px var(--walk-pulse-color,rgba(42,157,143,.35))}45%{opacity:1}100%{opacity:0;box-shadow:inset 0 0 0 0 var(--walk-pulse-color,rgba(42,157,143,0))}}',
      '@media (prefers-reduced-motion:reduce){#walkUI.found-pulse .walk-pulse{animation:none;opacity:0}}',
      '@media (max-width:560px){#walkUI .walk-top{top:calc(110px + env(safe-area-inset-top));width:calc(100vw - 24px)}#walkUI .walk-status{width:100%}#walkUI .walk-actions{flex-wrap:wrap;gap:5px;justify-content:center}#walkUI .walk-actions button{padding:7px 10px;font-size:13px}#walkUI .walk-hint{bottom:calc(242px + env(safe-area-inset-bottom));left:12px;transform:none;font-size:11px;white-space:normal;max-width:calc(100vw - 24px);width:max-content;text-align:center}#walkUI .walk-pad{bottom:calc(140px + env(safe-area-inset-bottom))}}',
      '@media (orientation:landscape) and (max-height:500px){#walkUI .walk-top{top:calc(70px + env(safe-area-inset-top))}#walkUI .walk-actions{flex-wrap:wrap;gap:5px}#walkUI .walk-pad{bottom:calc(76px + env(safe-area-inset-bottom))}}',
      '@media (min-width:641px){#walkUI .walk-pad{bottom:calc(76px + env(safe-area-inset-bottom))}}'
    ].join('\n');

    function terrain() { return state && state.terrain ? state.terrain : null; }
    function obstacles() {
      try {
        if (state && state.reef && Array.isArray(state.reef.walkObstacles)) return state.reef.walkObstacles;
      } catch (e) {}
      return [];
    }
    function shoreX(d, zz) {
      var t = terrain();
      if (t && typeof t.shoreX === 'function') {
        var v = t.shoreX(zz);
        if (isFiniteNum(v) && isFiniteNum(d)) return v + d;
      }
      return NaN;
    }
    function shoreDist(xx, zz) {
      var t = terrain();
      if (t && typeof t.shoreDist === 'function') {
        var v = t.shoreDist(xx, zz);
        if (isFiniteNum(v)) return v;
      }
      return null;
    }
    function heightAt(xx, zz) {
      var t = terrain();
      if (t && typeof t.heightAt === 'function') {
        var v = t.heightAt(xx, zz);
        if (isFiniteNum(v)) return v;
      }
      return NaN;
    }
    function inExpandedRock(xx, zz, expand) {
      var obs = obstacles();
      for (var i = 0; i < obs.length; i++) {
        var o = obs[i];
        if (!o || !isFiniteNum(o.minX) || !isFiniteNum(o.maxX) || !isFiniteNum(o.minZ) || !isFiniteNum(o.maxZ)) continue;
        if (xx >= o.minX - expand && xx <= o.maxX + expand && zz >= o.minZ - expand && zz <= o.maxZ + expand) return true;
      }
      return false;
    }
    function isSafePoint(xx, zz, expand) {
      if (!isFiniteNum(xx) || !isFiniteNum(zz)) return false;
      if (zz < -65 || zz > 65) return false;
      if (route && (zz < route.minZ || zz > route.maxZ)) return false;
      var d = shoreDist(xx, zz);
      if (d === null || d < -6.3 || d > -4.4) return false;
      var h = heightAt(xx, zz);
      if (!isFiniteNum(h) || h < 0.4) return false;
      if (inExpandedRock(xx, zz, expand)) return false;
      return true;
    }
    function isSafeSample(zz) {
      var ds = [-5.7, -6.2, -5.2];
      for (var i = 0; i < ds.length; i++) {
        if (!isSafePoint(shoreX(ds[i], zz), zz, 0.45)) return false;
      }
      return true;
    }
    function computeRoute() {
      var savedRoute = route; route = null;
      var best = null, curStart = null, curEnd = null;
      for (var zz = -65; zz <= 65.0001; zz += 0.5) {
        var zr = Math.round(zz * 2) / 2;
        if (isSafeSample(zr)) {
          if (curStart === null) { curStart = zr; curEnd = zr; }
          else curEnd = zr;
        } else {
          if (curStart !== null) {
            var len = curEnd - curStart;
            if (!best || len > best.len) best = { minZ: curStart, maxZ: curEnd, len: len };
            curStart = null; curEnd = null;
          }
        }
      }
      if (curStart !== null) {
        var len2 = curEnd - curStart;
        if (!best || len2 > best.len) best = { minZ: curStart, maxZ: curEnd, len: len2 };
      }
      route = savedRoute;
      if (!best || best.len < 40) return null;
      return { minZ: best.minZ, maxZ: best.maxZ };
    }
    function findMarkerSpot(targetZ) {
      var ds = [-5.0, -5.2, -4.8, -5.4, -4.6];
      for (var i = 0; i < ds.length; i++) {
        var xx = shoreX(ds[i], targetZ);
        if (!isSafePoint(xx, targetZ, 0.45)) continue;
        var h = heightAt(xx, targetZ);
        if (!isFiniteNum(h)) continue;
        // extra rock clearance check already via expand; ensure not too close to other markers
        var ok = true;
        for (var j = 0; j < markers.length; j++) {
          var dx = xx - markers[j].x, dz = targetZ - markers[j].z;
          if (dx * dx + dz * dz < 1.0) { ok = false; break; }
        }
        if (ok) return { x: xx, z: targetZ, y: h };
      }
      return null;
    }
    function buildMarkers() {
      if (!THREE || !state.scene) return;
      if (markerGroup) {
        try { state.scene.remove(markerGroup); } catch (e) {}
        markerGroup = null;
      }
      markers = [];
      markerGroup = new THREE.Group();
      markerGroup.name = 'walkMarkers';
      markerGroup.visible = false;
      var woodMat = new THREE.MeshStandardMaterial({ color: 0x9a7b5f, roughness: 0.9 });
      var slateMat = new THREE.MeshStandardMaterial({ color: 0x5b6b6b, roughness: 0.8 });
      var tealMat = new THREE.MeshStandardMaterial({ color: 0x2a9d8f, roughness: 0.6 });
      var glassMat = new THREE.MeshStandardMaterial({ color: 0xbfe8e0, roughness: 0.25, metalness: 0.1, transparent: true, opacity: 0.85 });
      var brassMat = new THREE.MeshStandardMaterial({ color: 0xb08d57, roughness: 0.45, metalness: 0.6 });
      var boxGeo = new THREE.BoxGeometry(1, 1, 1);
      var cylGeo = new THREE.CylinderGeometry(1, 1, 1, 16);
      var torusGeo = new THREE.TorusGeometry(1, 0.28, 10, 20);
      function mesh(geo, mat, sx, sy, sz, px, py, pz, rx, ry, rz) {
        var m = new THREE.Mesh(geo, mat);
        m.scale.set(sx, sy, sz);
        m.position.set(px, py, pz);
        if (rx) m.rotation.x = rx;
        if (ry) m.rotation.y = ry;
        if (rz) m.rotation.z = rz;
        return m;
      }
      var fracs = [0.12, 0.48, 0.85];
      for (var i = 0; i < 3; i++) {
        var tz = route.minZ + (route.maxZ - route.minZ) * fracs[i];
        var spot = findMarkerSpot(tz);
        if (!spot) continue;
        var g = new THREE.Group();
        g.position.set(spot.x, spot.y, spot.z);
        var propArt = storyEnabled && !/(?:[?&])propArt=0(?:&|$)/.test(window.location.search) && window.LFCoast.relics;
        if (propArt) g.add(propArt.build(THREE, STORIES[i].id));
        else {
        if(i!==0)g.add(mesh(boxGeo,woodMat,.82,.16,.64,0,.06,0,0,.18,0));
        if (i === 0) {
          g.add(mesh(boxGeo, woodMat, 0.9, 0.08, 0.18, 0, 0.04, 0, 0, 0.4, 0.12));
          g.add(mesh(boxGeo, woodMat, 0.8, 0.08, 0.16, 0.05, 0.12, 0.05, 0, -0.3, -0.1));
          g.add(mesh(boxGeo, slateMat, 0.42, 0.05, 0.3, 0, 0.18, 0, -0.25, 0, 0));
        } else if (i === 1) {
          g.add(mesh(cylGeo, brassMat, 0.32, 0.07, 0.32, 0, 0.12, 0, 0, 0, 0));
          g.add(mesh(cylGeo, slateMat, 0.26, 0.08, 0.26, 0, 0.14, 0, 0, 0, 0));
          g.add(mesh(boxGeo, brassMat, 0.04, 0.02, 0.18, 0, 0.19, -0.05, 0, 0, 0));
          g.add(mesh(boxGeo, brassMat, 0.14, 0.02, 0.04, 0.05, 0.19, 0.02, 0, 0, 0));
        } else {
          g.add(mesh(torusGeo, tealMat, 0.28, 0.28, 0.28, 0, 0.22, 0, Math.PI / 2, 0, 0));
          g.add(mesh(cylGeo, glassMat, 0.12, 0.22, 0.12, 0, 0.32, 0, 0, 0, 0));
          g.add(mesh(boxGeo, glassMat, 0.2, 0.08, 0.2, 0, 0.12, 0, 0, 0.5, 0));
        }
        }
        markerGroup.add(g);
        markers.push({ id: STORIES[i].id, x: spot.x, z: spot.z, y: spot.y, group: g });
      }
      state.scene.add(markerGroup);
    }
    var prevNavState = null;
    function ensureButton() {
      if (buttonBuilt) return;
      try {
        var nav = document.querySelector('nav.actions');
        if (!nav) return;
        if (document.getElementById('walkView')) { buttonBuilt = true; return; }
        var btn = document.createElement('button');
        btn.id = 'walkView';
        btn.className = 'btn';
        btn.type = 'button';
        btn.textContent = '散步';
        btn.setAttribute('aria-pressed', 'false');
        btn.addEventListener('click', function () {
          if (active) exit(); else enter();
        });
        nav.insertBefore(btn, nav.firstChild);
        buttonBuilt = true;
      } catch (e) {}
    }
    function setWalkButton(on) {
      var b = document.getElementById('walkView');
      if (!b) return;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (on) b.classList.add('active'); else b.classList.remove('active');
    }
    function buildUI() {
      if (uiBuilt) return;
      var hud = document.getElementById('hud');
      if (!hud) return;
      var style = el('style');
      style.textContent = cssText;
      document.head.appendChild(style);
      var root = el('div');
      root.id = 'walkUI';
      root.setAttribute('aria-hidden', 'true');
      var top = el('div', 'walk-top');
      var status = el('div', 'walk-status', '散步模式');
      status.setAttribute('role', 'status');
      status.setAttribute('aria-live', 'polite');
      var actions = el('div', 'walk-actions');
      if (storyEnabled) {
        var helpBtn = el('button', 'walk-help', '?');
        helpBtn.type = 'button';
        helpBtn.setAttribute('aria-label', '重看教學');
        helpBtn.addEventListener('click', function () { if (active) openPanel('intro', null); });
        
      }
      var exitBtn = el('button', null, '離開散步');
      exitBtn.type = 'button';
      var rememberBtn = el('button', null, '記住');
      rememberBtn.type = 'button';
      var readBtn = el('button', null, '閱讀記憶');
      readBtn.type = 'button';
      exitBtn.addEventListener('click', function () { exit(); });
      rememberBtn.addEventListener('click', function () { interact(); });
      readBtn.addEventListener('click', function () { openAllPanel(); });
      actions.appendChild(exitBtn); actions.appendChild(rememberBtn); actions.appendChild(readBtn); if (storyEnabled) actions.appendChild(helpBtn);
      top.appendChild(status); top.appendChild(actions);
      var pad = el('div', 'walk-pad');
      pad.setAttribute('aria-label', '移動控制');
      var dirs = [
        { d: 'up', label: '↑', cls: 'pad-up' },
        { d: 'left', label: '←', cls: 'pad-left' },
        { d: 'down', label: '↓', cls: 'pad-down' },
        { d: 'right', label: '→', cls: 'pad-right' }
      ];
      dirs.forEach(function (cfg) {
        var b = el('button', cfg.cls, cfg.label);
        b.type = 'button';
        b.setAttribute('aria-label', cfg.d === 'up' ? '向前' : cfg.d === 'down' ? '向後' : cfg.d === 'left' ? '向左' : '向右');
        b.dataset.dir = cfg.d;
        function down(e) {
          if (!active || modal) return;
          e.preventDefault();
          padPointers[e.pointerId] = { button: b, dirs: [cfg.d] };
          try { b.setPointerCapture(e.pointerId); } catch (err) {}
          refreshPad();
        }
        function move(e) {
          var p = padPointers[e.pointerId];
          if (!p || p.button !== b) return;
          e.preventDefault();
          var r = pad.getBoundingClientRect();
          var px = (e.clientX - r.left) / r.width;
          var py = (e.clientY - r.top) / r.height;
          p.dirs = [];
          if (px >= 0 && px <= 1 && py >= 0 && py <= 1) {
            if (px < 1 / 3) p.dirs.push('left');
            if (px > 2 / 3) p.dirs.push('right');
            if (py < 0.5) p.dirs.push('up');
            else if (!p.dirs.length || py > 0.9) p.dirs.push('down');
          }
          refreshPad();
        }
        function up(e) {
          var p = padPointers[e.pointerId];
          if (!p || p.button !== b) return;
          delete padPointers[e.pointerId];
          refreshPad();
          try { b.releasePointerCapture(e.pointerId); } catch (err) {}
        }
        b.addEventListener('pointerdown', down);
        b.addEventListener('pointermove', move);
        b.addEventListener('pointerup', up);
        b.addEventListener('pointercancel', up);
        b.addEventListener('lostpointercapture', up);
        b.addEventListener('click', function (e) { e.preventDefault(); });
        pad.appendChild(b);
      });
      var pulse = el('div', 'walk-pulse');
      var hint = el('div', 'walk-hint', '');
      var panel = el('div', 'walk-panel');
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-modal', 'false');
      var panelTitle = el('h2', null, ''); panelTitle.id='walkPanelTitle'; panel.setAttribute('aria-labelledby','walkPanelTitle');
      panelTitle.id = 'walkPanelTitle';
      panel.setAttribute('aria-labelledby', 'walkPanelTitle');
      var panelBody = el('div', null, '');
      var panelActions = el('div', 'walk-panel-actions');
      var closeBtn = el('button', null, '關閉');
      closeBtn.type = 'button';
      closeBtn.addEventListener('click', function () { closePanel(); });
      var choices = el('div', 'walk-choices');
      var c1 = el('button', null, '留在海風裡');
      var c2 = el('button', null, '帶著微光回雨港');
      c1.type = 'button'; c2.type = 'button';
      function finishChoice(label,line){if(!active||visited.length!==3)return;choice=label;ui.panelTitle.textContent=label;ui.panelBody.replaceChildren(el('p',null,line));if(ending){ui.panelBody.appendChild(el('p',null,label==='留在海風裡'?'苒的影子留在溫熱的浪光裡，像一封不用寄出的回信。':'這次不再是被抹除的回聲07，而是替這座城作證的許澄。'));appendEndingActions();}ui.choices.style.display='none';setStatus('3/3 已記住 · '+label);ui.closeBtn.focus();}
      c1.addEventListener('click', function () { finishChoice('留在海風裡','許澄：不必再被任何網格讀取。這裡本來就屬於海，也屬於她。'); });
      c2.addEventListener('click', function () { finishChoice('帶著微光回雨港','許澄：雨港還有沒醒來的人。但這一次，我知道自己從哪裡出發。'); });
      choices.appendChild(c1); choices.appendChild(c2);
      panelActions.appendChild(closeBtn);
      panel.appendChild(panelTitle); panel.appendChild(panelBody); panel.appendChild(choices); panel.appendChild(panelActions);
      root.appendChild(pulse); root.appendChild(top); root.appendChild(pad); root.appendChild(hint); root.appendChild(panel);
      hud.appendChild(root);
      ui = { root: root, status: status, hint: hint, panel: panel, panelTitle: panelTitle, panelBody: panelBody, choices: choices, exitBtn: exitBtn, rememberBtn: rememberBtn, readBtn: readBtn, closeBtn: closeBtn };
      uiBuilt = true;
    }
    function setStatus(t) {
      if (t === lastStatus) return;
      lastStatus = t;
      if (ui.status) ui.status.textContent = t;
    }
    function setHint(t) {
      if (t === lastHint) return;
      lastHint = t;
      if (ui.hint) ui.hint.textContent = t;
    }
    function showUI(show) {
      if (!ui.root) return;
      ui.root.style.display = show ? 'block' : 'none';
      ui.root.setAttribute('aria-hidden', show ? 'false' : 'true');
    }
    function refreshPad() {
      padHeld = {};
      Object.keys(padPointers).forEach(function (pid) {
        padPointers[pid].dirs.forEach(function (d) { padHeld[d] = true; });
      });
      if (ui.root) ui.root.querySelectorAll('.walk-pad button').forEach(function (b) {
        b.classList.toggle('held', !!padHeld[b.dataset.dir]);
      });
    }
    function releaseCaptures() {
      var canvas = state && state.renderer && state.renderer.domElement;
      Object.keys(pointers).forEach(function (pid) {
        try { if (canvas) canvas.releasePointerCapture(Number(pid)); } catch (e) {}
      });
      Object.keys(padPointers).forEach(function (pid) {
        var p = padPointers[pid];
        if (p) try { p.button.releasePointerCapture(Number(pid)); } catch (e) {}
      });
    }
    function clearInput() {
      velocityX = velocityZ = 0;
      releaseCaptures(); keys = {}; pointers = {}; padPointers = {};
      refreshPad();
    }
    function safeMove(xx, zz) {
      if (!isSafePoint(xx, zz, 0.45)) return false;
      for (var i = 0; i < markers.length; i++) {
        var dx = xx - markers[i].x, dz = zz - markers[i].z;
        if (dx * dx + dz * dz < 0.09) return false;
      }
      return true;
    }
    function smoothStep(dt, fwd, strafe) {
      var len = Math.hypot(fwd, strafe) || 1;
      var tx = (Math.sin(yaw) * fwd - Math.cos(yaw) * strafe) / len * 2.1;
      var tz = (Math.cos(yaw) * fwd + Math.sin(yaw) * strafe) / len * 2.1;
      var rate = fwd || strafe ? 10 : 14;
      var decay = Math.exp(-rate * dt);
      // Integrate the exponential response so travel is independent of frame rate.
      var dx = tx * dt + (velocityX - tx) * (1 - decay) / rate;
      var dz = tz * dt + (velocityZ - tz) * (1 - decay) / rate;
      velocityX = tx + (velocityX - tx) * decay;
      velocityZ = tz + (velocityZ - tz) * decay;
      // Project back onto the curved shore strip, preserving along-shore progress.
      var nz = route ? clamp(z + dz, route.minZ, route.maxZ) : z + dz;
      var lo = shoreX(-6.25, nz), hi = shoreX(-4.45, nz);
      var nx = isFiniteNum(lo) && isFiniteNum(hi) ? clamp(x + dx, Math.min(lo, hi), Math.max(lo, hi)) : x + dx;
      if (safeMove(nx, nz)) {
        x = nx; z = nz; blocked = false;
      } else {
        blocked = true;
        if (safeMove(nx, z)) x = nx; else velocityX = 0;
        if (safeMove(x, nz)) z = nz; else velocityZ = 0;
      }
      var h = heightAt(x, z);
      if (isFiniteNum(h)) groundY = h;
    }
    function nearestMarker() {
      var best = null, bd = Infinity;
      for (var i = 0; i < markers.length; i++) {
        var dx = markers[i].x - x, dz = markers[i].z - z;
        var d = Math.sqrt(dx * dx + dz * dz);
        if (d < bd) { bd = d; best = markers[i]; }
      }
      return best ? { marker: best, dist: bd } : null;
    }
    function storyFor(id) {
      for (var i = 0; i < STORIES.length; i++) if (STORIES[i].id === id) return STORIES[i];
      return null;
    }
    function legacyTextFor(st) {
      if (!st) return '';
      if (st.legacyText) return st.legacyText;
      var parts = String(st.text || '').split('\n\n');
      return parts[0] || st.text || '';
    }
    function openPanel(kind, id) {
      if (!uiBuilt) return;
      modal = true; modalKind = kind; modalId = id || null;
      ui.rememberBtn.disabled = true;
      releaseCaptures(); clearInput();
      if (ui.closeBtn) ui.closeBtn.textContent = kind === 'intro' ? '開始散步' : '關閉';
      if (kind === 'intro') {
        ui.panelTitle.textContent = '重拾海岸的記憶';
        ui.panelBody.innerHTML = '';
        ui.panelBody.appendChild(el('p', null, '你醒來時，系統只記得你叫「回聲07」。但潮聲裡有人喊著一個陌生的名字——你還不知道那是誰的名字。有人把被雨港記憶網絡偷走的片段藏在這片海岸的潮汐誤差裡。'));
        ui.panelBody.appendChild(el('p', null, '跟著箭頭走：按住或拖曳畫面上的方向鍵，或用 WASD 移動；拖曳畫面轉向。靠近標記時，點「記住」或按 E。找回三段記憶後，你再決定是否帶著微光回到雨港。'));
      } else if (kind === 'all') {
        ui.panelTitle.textContent = '所有記憶';
        ui.panelBody.innerHTML = '';
        STORIES.forEach(function (s) {
          var entry = el('div', 'walk-entry');
          var h = el('h3', null, s.name);
          var found = visited.indexOf(s.id) !== -1;
          entry.appendChild(h);
          entry.appendChild(el('p', null, !storyEnabled ? legacyTextFor(s) : found ? s.text : '尚未找回——沿著箭頭去海岸上尋找。'));
          ui.panelBody.appendChild(entry);
        });
      } else {
        var st = storyFor(id);
        if (!st) return;
        ui.panelTitle.textContent = st.name;
        ui.panelBody.innerHTML = '';
        ui.panelBody.appendChild(el('p', null, storyEnabled ? st.text : legacyTextFor(st)));
      }
      if(kind==='all' && choice) appendEndingActions();
      ui.choices.style.display = (kind !== 'intro' && visited.length >= 3 && !choice) ? 'flex' : 'none';
      ui.panel.style.display = 'block';
      try { ui.exitBtn.blur(); ui.closeBtn.focus(); } catch (e) {}
    }
    function openAllPanel() { if (active) openPanel('all', null); }
    function closePanel() {
      modal = false; modalKind = null; modalId = null;
      clearInput();
      if (ui.closeBtn) ui.closeBtn.textContent = '關閉';
      if (ui.panel) ui.panel.style.display = 'none';
    }
    function interact() {
      if (!active || modal) return;
      var n = nearestMarker();
      if (!n || n.dist > 2.5) {
        setStatus('附近沒有可以記住的東西。');
        return;
      }
      var firstDiscovery = visited.indexOf(n.marker.id) === -1;
      if (firstDiscovery) {
        visited.push(n.marker.id);
        if (storyEnabled && !n.marker.ring && window.THREE) {
          if (!ringGeo) {
            ringGeo = new THREE.TorusGeometry(0.55, 0.035, 8, 32);
            ringMats = [0x2a9d8f, 0xe9c46a, 0x8ecae6].map(function (c) { return new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.9 }); });
          }
          var sIdx = 0;
          for (var si = 0; si < STORIES.length; si++) if (STORIES[si].id === n.marker.id) sIdx = si;
          var ring = new THREE.Mesh(ringGeo, ringMats[sIdx % ringMats.length]);
          ring.name = 'memoryEcho-' + n.marker.id;
          ring.rotation.x = Math.PI / 2;
          ring.position.set(n.marker.x, n.marker.y + 0.12, n.marker.z);
          ring.castShadow = false; ring.receiveShadow = false;
          if (markerGroup) markerGroup.add(ring);
          n.marker.ring = ring;
        }
        if (storyEnabled && ui.root) {
          if (pulseTimer) { clearTimeout(pulseTimer); pulseTimer = null; }
          var pulseColors = ['#2a9d8f', '#e9c46a', '#8ecae6'];
          ui.root.style.setProperty('--walk-pulse-color', pulseColors[Math.max(0, STORIES.findIndex(function(s){return s.id===n.marker.id;}))]+'59');
          ui.root.classList.remove('found-pulse');
          void ui.root.offsetWidth;
          ui.root.classList.add('found-pulse');
          pulseTimer = setTimeout(function () { pulseTimer = null; if (ui.root) ui.root.classList.remove('found-pulse'); }, 1100);
        }
      }
      setStatus(visited.length+'/3 已記住'+(visited.length===3?' · 記憶找回來了':'')+'：'+storyFor(n.marker.id).name);
      lastArrowText=''; openPanel('single', n.marker.id);
    }
    function enter() {
      if (active) return true;
      clearInput();
      ensureButton();
      buildUI();
      if (!uiBuilt) return false;
      route = computeRoute();
      if (!route) {
        var wb=document.getElementById('walkView');if(wb)wb.title='目前沒有安全的散步路線';
        setStatus('這段海岸目前沒有安全的散步路線，請稍後再試。');
        showUI(true);
        // graceful: show UI with message but not active; hide again after? Keep visible briefly via status only
        // Spec: do not enter. Hide walk UI entirely when inactive.
        showUI(false);
        return false;
      }
      if (!routeBuilt || !markers.length) {
        buildMarkers();
        if (markers.length !== 3) {
          if (markerGroup) { try { state.scene.remove(markerGroup); } catch (e) {} markerGroup = null; }
          markers = []; routeBuilt = false;
          var wb = document.getElementById('walkView'); if (wb) wb.title = '這段海岸目前沒有安全的散步路線，請稍後再試。';
          setStatus('這段海岸目前沒有安全的散步路線，請稍後再試。');
          showUI(false); return false;
        }
        routeBuilt = true;
      }
      saved = {
        pos: state.camera.position.clone(),
        quat: state.camera.quaternion.clone(),
        target: state.controls && state.controls.target ? state.controls.target.clone() : null,
        enabled: state.controls ? state.controls.enabled : true
      };
      if (state.controls) state.controls.enabled = false;
      x = shoreX(-5.7, route.minZ);
      z = route.minZ;
      groundY = heightAt(x, z);
      if (!isFiniteNum(groundY)) groundY = 0;
      var first = markers[0];
      yaw = (first.z >= z) ? Math.PI : 0; // forward vector: (-sin yaw, -cos yaw) in XZ? define below
      // We define forward = (sin(yaw), cos(yaw)) in XZ so yaw=0 -> +z, yaw=PI -> -z
      yaw = (first.z >= z) ? 0 : Math.PI;
      pitch = 0;
      blocked = false;
      closePanel();
      clearInput();
      active = true;
      showUI(true);
      if (markerGroup) markerGroup.visible = true;
      prevNavState=Array.from(document.querySelectorAll('nav.actions button[aria-pressed]:not(#walkView):not(#dry):not(#hideHud)')).map(function(b){return {el:b,pressed:b.getAttribute('aria-pressed'),active:b.classList.contains('active')};});
      prevNavState.forEach(function(p){p.el.setAttribute('aria-pressed','false');p.el.classList.remove('active');});
      setWalkButton(true);
      lastArrowText=''; setStatus(storyEnabled ? (visited.length >= 3 ? '三段記憶已找回——閱讀記憶，決定是否回到雨港。' : '尋找苒藏起的記憶：'+visited.length+'/3 已記住，靠近標記時按 E 記住。') : '散步模式：'+visited.length+'/3 已記住，靠近標記時按 E 記住。');
      update(0);
      if (storyEnabled && !introSeen) { introSeen = true; openPanel('intro', null); }
      return true;
    }
    function exit() {
      if (!active) return;
      if (pulseTimer) { clearTimeout(pulseTimer); pulseTimer = null; }
      if (ui.root) ui.root.classList.remove('found-pulse');
      active = false;
      releaseCaptures();
      closePanel();
      clearInput();
      if (markerGroup) markerGroup.visible = false;
      if (ending) ending.hide();
      showUI(false);
      if (saved && state.camera) {
        state.camera.position.copy(saved.pos);
        state.camera.quaternion.copy(saved.quat);
      }
      if (saved && state.controls) {
        if (saved.target) state.controls.target.copy(saved.target);
        state.controls.enabled = saved.enabled;
      }
      saved = null;
      setWalkButton(false);
      if (prevNavState) { try { prevNavState.forEach(function (p) { if (p.el) { p.el.setAttribute('aria-pressed', p.pressed); if (p.active) p.el.classList.add('active'); else p.el.classList.remove('active'); } }); } catch (e) {} prevNavState = null; }
    }
    function update(dt) {
      if (!active) return;
      // Hiding HUD exits walk
      var hud = document.getElementById('hud');
      if (hud && window.getComputedStyle && getComputedStyle(hud).display === 'none') { exit(); return; }
      if (!isFiniteNum(dt) || dt < 0) dt = 0;
      if (ending) ending.update(dt);
      dt = Math.min(dt, smoothWalk ? 0.15 : 0.05);
      if (!modal && dt > 0) {
        var fwd = 0, strafe = 0;
        if (keys['KeyW'] || keys['ArrowUp'] || padHeld.up) fwd += 1;
        if (keys['KeyS'] || keys['ArrowDown'] || padHeld.down) fwd -= 1;
        if (keys['KeyD'] || keys['ArrowRight'] || padHeld.right) strafe += 1;
        if (keys['KeyA'] || keys['ArrowLeft'] || padHeld.left) strafe -= 1;
        if (smoothWalk) {
          var steps = Math.ceil(dt / (1 / 60));
          for (var step = 0; step < steps; step++) smoothStep(dt / steps, fwd, strafe);
        } else if (fwd !== 0 || strafe !== 0) {
          var len = Math.sqrt(fwd * fwd + strafe * strafe);
          fwd /= len; strafe /= len;
          var fx = Math.sin(yaw), fz = Math.cos(yaw);
          var rx = -Math.cos(yaw), rz = Math.sin(yaw);
          var nx = x + (fx * fwd + rx * strafe) * 2.1 * dt;
          var nz = z + (fz * fwd + rz * strafe) * 2.1 * dt;
          if (route) nz = clamp(nz, route.minZ, route.maxZ);
          var lo = shoreX(-6.25, nz), hi = shoreX(-4.45, nz);
          if (isFiniteNum(lo) && isFiniteNum(hi)) nx = clamp(nx, Math.min(lo, hi), Math.max(lo, hi));
          var ok = isSafePoint(nx, nz, 0.45);
          if (ok) {
            // avoid markers within 0.3m
            for (var i = 0; i < markers.length; i++) {
              var dx = nx - markers[i].x, dz = nz - markers[i].z;
              if (dx * dx + dz * dz < 0.09) { ok = false; break; }
            }
          }
          if (ok) { x = nx; z = nz; blocked = false; }
          else blocked = true;
          var h = heightAt(x, z);
          if (isFiniteNum(h)) groundY = h;
        }
      }
      if (state.camera) {
        state.camera.position.set(x, groundY + 1.65, z);
        state.camera.lookAt(x + Math.sin(yaw) * Math.cos(pitch), groundY + 1.65 + Math.sin(pitch), z + Math.cos(yaw) * Math.cos(pitch));
      }
      // status / hint only when changed
      var n = nearestMarker();
      if (ui.rememberBtn) ui.rememberBtn.disabled = modal || !n || n.dist > 2.5;
      // guidance: nearest undiscovered, fallback nearest any
      var unseen = markers.filter(function (m) { return visited.indexOf(m.id) === -1; });
      if (unseen.length) {
        var bn = null, bd = Infinity;
        unseen.forEach(function (m) { var d = Math.hypot(m.x - x, m.z - z); if (d < bd) { bd = d; bn = m; } });
        if (bn) n = { marker: bn, dist: bd };
      }
      if (n) {
        var distText = n.dist.toFixed(1) + ' 米';
        if (distText !== lastDistText) { lastDistText = distText; }
        var dx = n.marker.x - x, dz = n.marker.z - z;
        var bearing = Math.atan2(dx, dz); // 0 = +z
        var rel = bearing - yaw;
        while (rel > Math.PI) rel -= Math.PI * 2;
        while (rel < -Math.PI) rel += Math.PI * 2;
        var arrows = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];
        var idx = ((Math.round(-rel / (Math.PI / 4)) % 8) + 8) % 8;
        var arrow = arrows[idx];
        var arrowText = arrow + ' ' + distText;
        if (arrowText !== lastArrowText) {
          lastArrowText = arrowText;
          if (!modal) setStatus((storyEnabled && visited.length >= 3 ? '三段記憶已找回——閱讀記憶，決定是否回到雨港。' : visited.length + '/3 已記住：距離「' + (storyFor(n.marker.id) || {}).name + '」' + arrowText + (n.dist <= 2.5 ? '，按 E 記住' : '')) + (choice ? '（' + choice + '）' : ''));
        }
        setHint((storyEnabled && visited.length >= 3 ? '三段記憶已找回 · 閱讀記憶，決定是否回到雨港' : '按住／拖曳方向鍵移動 · 滑動畫面轉向 · 尋找 3 個標記') + (n.dist <= 2.5 ? ' · 點「記住」或按 E' : ' · ' + arrow + ' ' + distText));
      }
    }
    function snapshot() {
      var held = [];
      Object.keys(keys).forEach(function (k) { if (keys[k]) held.push(k); });
      Object.keys(padHeld).forEach(function (k) { if (padHeld[k]) held.push('pad:' + k); });
      return JSON.parse(JSON.stringify({
        active: active,
        x: x, z: z, groundY: groundY, yaw: yaw, pitch: pitch,
        visited: visited.slice(),
        markers: markers.map(function (m) { return { id: m.id, x: m.x, z: m.z, y: m.y }; }),
        bounds: route ? { minZ: route.minZ, maxZ: route.maxZ, minD: -6.3, maxD: -4.4 } : { minZ: -65, maxZ: 65, minD: -6.3, maxD: -4.4 },
        choice: choice,
        ending: ending ? ending.snapshot() : null,
        storyEnabled: storyEnabled,
        introSeen: introSeen,
        foundRings: markers.filter(function (m) { return !!m.ring; }).map(function (m) { return m.id; }),
        blocked: blocked,
        modal: modal,
        keys: { size: held.length, held: held, pointers: Object.keys(pointers).map(Number) }
      }));
    }
    function installHandlers() {
      if (handlersInstalled) return;
      handlersInstalled = true;
      var relevant = { KeyW: 1, KeyA: 1, KeyS: 1, KeyD: 1, ArrowUp: 1, ArrowDown: 1, ArrowLeft: 1, ArrowRight: 1, KeyE: 1, Escape: 1 };
      document.addEventListener('keydown', function (e) {
        if (!active) return;
        if (!relevant[e.code]) return;
        if (e.code === 'KeyE' && e.repeat) return;
        e.preventDefault();
        if (e.code === 'Escape') {
          if (modal) closePanel(); else exit();
          return;
        }
        if (modal) return;
        if (e.code === 'KeyE') { interact(); return; }
        keys[e.code] = true;
      });
      document.addEventListener('keyup', function (e) {
        if (!active) return;
        if (!relevant[e.code]) return;
        delete keys[e.code];
      });
      window.addEventListener('blur', function () { if (active) { releaseCaptures(); clearInput(); } });
      document.addEventListener('visibilitychange', function () { if (active && document.hidden) clearInput(); });
      var canvas = state && state.renderer ? state.renderer.domElement : null;
      if (canvas) {
        canvas.addEventListener('pointerdown', function (e) {
          if (!active || modal) return;
          if (pointers[e.pointerId]) return;
          pointers[e.pointerId] = { lastX: e.clientX, lastY: e.clientY };
          try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
        });
        canvas.addEventListener('pointermove', function (e) {
          if (!active || modal) return;
          var p = pointers[e.pointerId];
          if (!p) return;
          var dx = e.clientX - p.lastX, dy = e.clientY - p.lastY;
          p.lastX = e.clientX; p.lastY = e.clientY;
          yaw -= dx * 0.004;
          pitch = clamp(pitch + dy * 0.004, -1.2, 1.2);
        });
        function endPointer(e) { delete pointers[e.pointerId]; }
        canvas.addEventListener('pointerup', endPointer);
        canvas.addEventListener('pointercancel', endPointer);
        canvas.addEventListener('lostpointercapture', endPointer);
      }
      // main handles exit on setView; do not wrap
    }
    installHandlers();
    ensureButton();
    return {
      enter: enter,
      exit: exit,
      update: update,
      snapshot: snapshot,
      get active() { return active; }
    };
  }
  window.LFCoast.walk = { create: create };
})();
