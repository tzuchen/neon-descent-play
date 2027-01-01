(function (global) {
  'use strict';

  function create(THREE, scene) {
    var group = null;
    var stayGroup = null;
    var returnGroup = null;
    var mode = null;
    var visible = false;
    var time = 0;
    var reduced = false;

    try {
      reduced = !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (e) { reduced = false; }

    var lanterns = [];
    var ripples = [];
    var nodes = [];
    var arcs = [];
    var relay = null;

    var haloTex = null;
    function getHaloTex() {
      if (haloTex) return haloTex;
      var c = document.createElement('canvas'); c.width = c.height = 128;
      var ctx = c.getContext('2d');
      var g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, 'rgba(255,255,255,0.85)');
      g.addColorStop(0.35, 'rgba(255,255,255,0.28)');
      g.addColorStop(0.7, 'rgba(255,255,255,0.07)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
      haloTex = new THREE.CanvasTexture(c);
      return haloTex;
    }
    function mat(color, opacity, additive) {
      return new THREE.MeshBasicMaterial({
        color: color, transparent: opacity < 1, opacity: opacity,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        depthWrite: opacity >= 1, side: THREE.DoubleSide, toneMapped: false
      });
    }
    function haloPlane(color, size, opacity, parent) {
      var m = new THREE.Mesh(new THREE.PlaneGeometry(size, size),
        new THREE.MeshBasicMaterial({ color: color, map: getHaloTex(), transparent: true, opacity: opacity, blending: THREE.NormalBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
      m.rotation.y = Math.PI / 2; parent.add(m); return m;
    }

    function mesh(geo, material, x, y, z, parent) {
      var m = new THREE.Mesh(geo, material);
      m.position.set(x, y, z);
      parent.add(m);
      return m;
    }

    function buildStay(parent) {
      var defs = [
        { z: -1.4, y: 1.7, r: 0.42, halo: 0.85 },
        { z: 1.3, y: 1.45, r: 0.30, halo: 0.62 }
      ];
      var i, d, core, halo, ring;
      for (i = 0; i < defs.length; i++) {
        d = defs[i];
        var g = new THREE.Group();
        g.position.set(0, d.y, d.z);
        parent.add(g);
        core = mesh(new THREE.OctahedronGeometry(d.r, 0), mat(0xe5ab50, 1, false), 0, 0, 0, g);
        core.scale.y=1.6; halo = haloPlane(0xffa646,d.halo*2.1,0.32,g);
        ring = mesh(new THREE.TorusGeometry(d.r * 1.15, 0.025, 8, 24), mat(0xb87935, 0.95, false), 0, 0, 0, g);
        ring.rotation.y = Math.PI / 2; ring.scale.x=1.55; mesh(new THREE.TorusGeometry(d.r*1.15,0.019,6,24),mat(0xd99a52,0.95,false),0,0,0,g).rotation.x=Math.PI/2;
        lanterns.push({ group: g, core: core, halo: halo, ring: ring, baseY: d.y, phase: i * 1.7 });
      }
      for (i = 0; i < 4; i++) {
        var r = mesh(new THREE.RingGeometry(0.85 + i * 0.35, 0.95 + i * 0.35, 32), mat(0xf4b76a, 0.28, false), 0, 0.18, 0, parent);
        r.rotation.x = -Math.PI / 2;
        ripples.push({ mesh: r, phase: i * 0.9, base: 0.85 + i * 0.35 });
      }
    }

    function buildReturn(parent) {
      var defs = [
        { z: -2.2, y: 1.35, c: 0x168d9e },
        { z: -0.7, y: 1.85, c: 0xc67b2e },
        { z: 1.6, y: 1.35, c: 0x168d9e }
      ];
      var i, d, core, halo;
      for (i = 0; i < defs.length; i++) {
        d = defs[i];
        var g = new THREE.Group();
        g.position.set(0, d.y, d.z);
        parent.add(g);
        core = mesh(new THREE.OctahedronGeometry(0.22, 0), mat(d.c, 1, false), 0, 0, 0, g);
        core.scale.y=1.6; halo=haloPlane(d.c,0.9,0.3,g);
        nodes.push({ group: g, core: core, halo: halo, baseY: d.y, phase: i * 1.3 });
      }
      relay = new THREE.Group();
      relay.position.set(0, 1.9, 0.45);
      parent.add(relay);
      mesh(new THREE.CylinderGeometry(0.09, 0.12, 2.2, 12), mat(0x4c9ca0, 1, false), 0, 0, 0, relay);
      haloPlane(0x8bd5c2,1.7,0.28,relay); var frame=mesh(new THREE.TorusGeometry(0.6,0.035,8,48),mat(0x258e9c,0.9,false),0,0,0,relay);frame.rotation.y=Math.PI/2;frame.scale.x=1.45;
      mesh(new THREE.OctahedronGeometry(0.16,0), mat(0xca872c, 1, false), 0, 1.25, 0, relay);
      mesh(new THREE.OctahedronGeometry(0.16,0), mat(0xca872c, 1, false), 0, -1.25, 0, relay);

      var targets = [
        { from: new THREE.Vector3(0, 1.35, -2.2), ctrl: new THREE.Vector3(0, 2.6, -1.3) },
        { from: new THREE.Vector3(0, 1.85, -0.7), ctrl: new THREE.Vector3(0, 2.7, 0.1) },
        { from: new THREE.Vector3(0, 1.35, 1.6), ctrl: new THREE.Vector3(0, 2.6, 1.1) }
      ];
      for (i = 0; i < targets.length; i++) {
        var curve = new THREE.QuadraticBezierCurve3(targets[i].from, targets[i].ctrl, new THREE.Vector3(0, 2.15, 0.45));
        var tube = mesh(new THREE.TubeGeometry(curve, 20, 0.035, 6, false), mat(i === 1 ? 0xb9762b : 0x218c99, 0.75, false), 0, 0, 0, parent);
        arcs.push({ mesh: tube, phase: i * 1.1 });
      }
    }

    function build() {
      group = new THREE.Group();
      group.name = 'memoryEnding';
      stayGroup = new THREE.Group();
      stayGroup.name = 'stay';
      returnGroup = new THREE.Group();
      returnGroup.name = 'return';
      group.add(stayGroup);
      group.add(returnGroup);
      buildStay(stayGroup);
      buildReturn(returnGroup);
      scene.add(group);
    }

    function show(m, x, z) {
      if (m !== 'stay' && m !== 'return') return;
      if (!group) build();
      mode = m;
      visible = true;
      time = 0;
      group.position.set(x, 0, z);
      group.visible = true;
      stayGroup.visible = (m === 'stay');
      returnGroup.visible = (m === 'return');
    }

    function hide() {
      visible = false;
      if (group) group.visible = false;
    }

    function update(dt) {
      if (!visible || !group) return;
      if (!(dt > 0)) dt = 0;
      if (dt > 0.05) dt = 0.05;
      if (reduced) return;
      time += dt;
      var i;
      if (mode === 'stay') {
        for (i = 0; i < lanterns.length; i++) {
          var L = lanterns[i];
          L.group.position.y = L.baseY + Math.sin(time * 0.8 + L.phase) * 0.08;
          L.halo.material.opacity = 0.20 + Math.sin(time * 1.1 + L.phase) * 0.04;
          L.ring.rotation.z = time * 0.15 + L.phase;
        }
        for (i = 0; i < ripples.length; i++) {
          var R = ripples[i];
          var s = 1 + ((time * 0.25 + R.phase) % 1) * 0.35;
          R.mesh.scale.set(s, s, 1);
          R.mesh.material.opacity = 0.30 * (1 - ((time * 0.25 + R.phase) % 1));
        }
      } else if (mode === 'return') {
        for (i = 0; i < nodes.length; i++) {
          var N = nodes[i];
          N.group.position.y = N.baseY + Math.sin(time * 0.9 + N.phase) * 0.06;
          N.halo.material.opacity = 0.23 + Math.sin(time * 1.2 + N.phase) * 0.04;
        }
        if (relay) relay.position.y = 1.9 + Math.sin(time * 0.7) * 0.05;
        for (i = 0; i < arcs.length; i++) {
          arcs[i].mesh.material.opacity = 0.75 + Math.sin(time * 1.0 + arcs[i].phase) * 0.12;
        }
      }
    }

    function snapshot() {
      return {
        mode: mode,
        visible: visible,
        groupCount: group ? group.children.length : 0
      };
    }

    return { show: show, hide: hide, update: update, snapshot: snapshot };
  }

  global.LFCoast = global.LFCoast || {};
  global.LFCoast.ending = { create: create };
})(typeof window !== 'undefined' ? window : this);
