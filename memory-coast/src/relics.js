(function () {
  'use strict';

  function makeCanvas(THREE, size, draw) {
    var c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    var ctx = c.getContext('2d');
    draw(ctx, size);
    var tex = new THREE.CanvasTexture(c);
    if (THREE.SRGBColorSpace !== undefined && tex.colorSpace !== undefined) {
      tex.colorSpace = THREE.SRGBColorSpace;
    } else if (THREE.sRGBEncoding !== undefined && tex.encoding !== undefined) {
      tex.encoding = THREE.sRGBEncoding;
    }
    tex.needsUpdate = true;
    return tex;
  }

  function std(color, rough, metal, extra) {
    var m = new THREE.MeshStandardMaterial({
      color: color,
      roughness: rough === undefined ? 0.85 : rough,
      metalness: metal === undefined ? 0.05 : metal
    });
    if (extra) {
      for (var k in extra) m[k] = extra[k];
    }
    return m;
  }

  function mesh(geo, mat, x, y, z, rx, ry, rz) {
    var m = new THREE.Mesh(geo, mat);
    m.position.set(x || 0, y || 0, z || 0);
    if (rx) m.rotation.x = rx;
    if (ry) m.rotation.y = ry;
    if (rz) m.rotation.z = rz;
    m.castShadow = false;
    m.receiveShadow = false;
    return m;
  }

  function driftwoodBase(THREE) {
    var g = new THREE.Group();
    var wood = std(0x7a5c3e, 0.95, 0.0);
    var wood2 = std(0x8d6f4a, 0.95, 0.0);
    // main plank, lying on sand with mild organic tilt
    g.add(mesh(new THREE.BoxGeometry(0.42, 0.035, 0.30), wood, 0, 0.020, 0, 0, 0.06, 0.01));
    // second overlapping weathered board
    g.add(mesh(new THREE.BoxGeometry(0.30, 0.03, 0.12), wood2, 0.02, 0.038, 0.09, 0.01, -0.12, -0.01));
    return g;
  }

  function slateTexture(THREE) {
    return makeCanvas(THREE, 512, function (ctx, s) {
      ctx.fillStyle = '#173f3d';
      ctx.fillRect(0, 0, s, s);
      // mottling
      for (var i = 0; i < 90; i++) {
        var x = (i * 173 % s), y = (i * 97 % s);
        ctx.fillStyle = i % 3 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.12)';
        ctx.beginPath(); ctx.arc(x, y, 12 + (i % 28), 0, 6.283); ctx.fill();
      }
      ctx.strokeStyle = 'rgba(238,240,228,0.92)';
      ctx.fillStyle = 'rgba(238,240,228,0.92)';
      ctx.lineWidth = 3;
      // border
      ctx.strokeRect(28, 28, s - 56, s - 56);
      // title line (abstract, no font reliance)
      ctx.fillRect(70, 62, 220, 10);
      ctx.fillRect(70, 84, 140, 6);
      // tide chart: axes + wavy line
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(60, 360); ctx.lineTo(452, 360); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(60, 130); ctx.lineTo(60, 360); ctx.stroke();
      ctx.beginPath();
      for (var px = 60; px <= 452; px += 8) {
        var py = 245 + Math.sin((px - 60) * 0.035) * 38 + Math.sin((px - 60) * 0.011) * 18;
        if (px === 60) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
      // chart ticks
      for (var t = 0; t <= 10; t++) {
        ctx.beginPath(); ctx.moveTo(60 + t * 39, 360); ctx.lineTo(60 + t * 39, 372); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(60, 130 + t * 23); ctx.lineTo(72, 130 + t * 23); ctx.stroke();
      }
      // two rows of tally / dots
      ctx.lineWidth = 3;
      for (var r = 0; r < 2; r++) {
        var y0 = 398 + r * 34;
        for (var d = 0; d < 12; d++) {
          var dx = 70 + d * 30;
          if (d % 5 === 4) {
            ctx.beginPath(); ctx.moveTo(dx, y0); ctx.lineTo(dx + 12, y0 + 18); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(dx, y0 + 18); ctx.lineTo(dx + 12, y0); ctx.stroke();
          } else {
            ctx.beginPath(); ctx.arc(dx + 6, y0 + 9, 5, 0, 6.283); ctx.fill();
          }
        }
      }
      // scratches
      ctx.strokeStyle = 'rgba(255,255,255,0.25)';
      ctx.lineWidth = 1;
      for (var sc = 0; sc < 14; sc++) {
        var sx = (sc * 211 % 440) + 40, sy = (sc * 149 % 440) + 40;
        ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + 28, sy + 6); ctx.stroke();
      }
    });
  }

  function watchTexture(THREE) {
    return makeCanvas(THREE, 256, function (ctx, s) {
      var cx = s / 2, cy = s / 2;
      ctx.fillStyle = '#e8e2cf';
      ctx.beginPath(); ctx.arc(cx, cy, 126, 0, 6.283); ctx.fill();
      ctx.fillStyle = '#d8d0b8';
      ctx.beginPath(); ctx.arc(cx, cy, 112, 0, 6.283); ctx.fill();
      // patina spots
      for (var i = 0; i < 30; i++) {
        ctx.fillStyle = i % 2 ? 'rgba(120,110,70,0.18)' : 'rgba(90,90,80,0.12)';
        ctx.beginPath(); ctx.arc((i * 67 % 220) + 18, (i * 41 % 220) + 18, 4 + (i % 9), 0, 6.283); ctx.fill();
      }
      ctx.strokeStyle = '#2b2b22';
      ctx.fillStyle = '#2b2b22';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx, cy, 118, 0, 6.283); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, 88, 0, 6.283); ctx.stroke();
      // tick marks
      for (var t = 0; t < 12; t++) {
        var a = t * Math.PI / 6;
        var long = t % 3 === 0;
        var r1 = long ? 92 : 98, r2 = 112;
        ctx.lineWidth = long ? 5 : 2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.sin(a) * r1, cy - Math.cos(a) * r1);
        ctx.lineTo(cx + Math.sin(a) * r2, cy - Math.cos(a) * r2);
        ctx.stroke();
      }
      // minute ticks
      ctx.lineWidth = 1;
      for (var m = 0; m < 60; m++) {
        if (m % 5 === 0) continue;
        var ma = m * Math.PI / 30;
        ctx.beginPath();
        ctx.moveTo(cx + Math.sin(ma) * 106, cy - Math.cos(ma) * 106);
        ctx.lineTo(cx + Math.sin(ma) * 112, cy - Math.cos(ma) * 112);
        ctx.stroke();
      }
      // center dot
      ctx.beginPath(); ctx.arc(cx, cy, 6, 0, 6.283); ctx.fill();
    });
  }

  function buildSlate(THREE) {
    var root = new THREE.Group();
    root.scale.setScalar(1.7);
    root.add(driftwoodBase(THREE));

    var art = new THREE.Group();
    art.name = 'relic-art-slate';
    root.add(art);

    var dark = std(0x173f3d, 0.6, 0.15);
    var rimMat = std(0x2e5a55, 0.55, 0.2);
    var brass = std(0x9a7b3f, 0.45, 0.75);
    var faceTex = slateTexture(THREE);
    var faceMat = new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.55, metalness: 0.1 });

    // sloped stand: two legs + back support
    art.add(mesh(new THREE.BoxGeometry(0.34, 0.03, 0.05), rimMat, 0, 0.075, -0.11, -0.35, 0, 0));
    art.add(mesh(new THREE.BoxGeometry(0.05, 0.09, 0.05), rimMat, -0.13, 0.075, -0.10, 0, 0, 0));
    art.add(mesh(new THREE.BoxGeometry(0.05, 0.09, 0.05), rimMat, 0.13, 0.075, -0.10, 0, 0, 0));

    // Slate + rim as a single tilted group (local coords, face toward +Z/up).
    // Slightly raised texture face: face material on +Y top of a thin body,
    // with rim bars sitting just above the face plane.
    var slateGroup = new THREE.Group();
    slateGroup.position.set(0, 0.16, 0.01);
    slateGroup.rotation.x = -0.38;
    art.add(slateGroup);
    var slateGeo = new THREE.BoxGeometry(0.34, 0.018, 0.24);
    var mats = [rimMat, rimMat, faceMat, dark, rimMat, rimMat];
    var slate = new THREE.Mesh(slateGeo, mats);
    slate.position.set(0, 0.002, 0);
    slateGroup.add(slate);
    var rimGeoX = new THREE.BoxGeometry(0.36, 0.012, 0.02);
    var rimGeoZ = new THREE.BoxGeometry(0.02, 0.012, 0.26);
    slateGroup.add(mesh(rimGeoX, rimMat, 0, 0.014, -0.115, 0, 0, 0));
    slateGroup.add(mesh(rimGeoX, rimMat, 0, 0.014, 0.115, 0, 0, 0));
    slateGroup.add(mesh(rimGeoZ, rimMat, -0.165, 0.014, 0, 0, 0, 0));
    slateGroup.add(mesh(rimGeoZ, rimMat, 0.165, 0.014, 0, 0, 0, 0));
    // tether loop (torus) at top edge, in slate-local space
    slateGroup.add(mesh(new THREE.TorusGeometry(0.028, 0.006, 8, 20), brass, 0, 0.03, -0.13, 0.3, 0, 0));
    // small brass clip
    slateGroup.add(mesh(new THREE.BoxGeometry(0.03, 0.015, 0.015), brass, 0, 0.018, -0.12, 0, 0, 0));

    return root;
  }

  function buildWatch(THREE) {
    var root = new THREE.Group();
    root.scale.setScalar(1.7);
    root.add(driftwoodBase(THREE));

    var art = new THREE.Group();
    art.name = 'relic-art-watch';
    root.add(art);

    var brass = std(0xb08d45, 0.38, 0.85);
    var brassDark = std(0x7d6230, 0.5, 0.8);
    var strapMat = std(0x5a4630, 0.9, 0.0);
    var dialTex = watchTexture(THREE);
    var dialMat = new THREE.MeshStandardMaterial({ map: dialTex, roughness: 0.5, metalness: 0.15 });

    // Upright slanted group: face normal toward -Z (viewer on +Z) and up.
    // Y=PI flips the +Z dial face to -Z; X tilt leans the top toward -Z.
    var holder = new THREE.Group();
    holder.position.set(0, 0.16, 0);
    holder.rotation.set(0.61, Math.PI, 0);
    art.add(holder);

    // casing
    holder.add(mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.028, 28), brass, 0, 0, 0, Math.PI / 2, 0, 0));
    // back
    holder.add(mesh(new THREE.CylinderGeometry(0.078, 0.078, 0.012, 28), brassDark, 0, 0, -0.018, Math.PI / 2, 0, 0));
    // dial face
    holder.add(mesh(new THREE.CylinderGeometry(0.074, 0.074, 0.006, 28), dialMat, 0, 0, 0.016, Math.PI / 2, 0, 0));
    // bezel ring
    holder.add(mesh(new THREE.TorusGeometry(0.082, 0.008, 10, 32), brass, 0, 0, 0.016, 0, 0, 0));

    // stopped hands: hour ~10, minute ~10 (2 min past 10) - fixed
    var handMat = std(0x22221c, 0.4, 0.4);
    var hour = mesh(new THREE.BoxGeometry(0.008, 0.045, 0.004), handMat, -0.014, 0.022, 0.021, 0, 0, 0.85);
    var minute = mesh(new THREE.BoxGeometry(0.006, 0.062, 0.004), handMat, 0.008, -0.028, 0.021, 0, 0, -0.17);
    holder.add(hour); holder.add(minute);
    holder.add(mesh(new THREE.SphereGeometry(0.007, 10, 8), brassDark, 0, 0, 0.022, 0, 0, 0));

    // crown
    holder.add(mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.02, 12), brassDark, 0.098, 0, 0, 0, 0, Math.PI / 2));
    holder.add(mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.012, 10), brass, 0.11, 0, 0, 0, 0, Math.PI / 2));

    // Strap loops attached to holder in local coords (world y stays >= 0
    // via holder height/tilt, unlike art-space y=-0.10 which was underground).
    holder.add(mesh(new THREE.TorusGeometry(0.027, 0.007, 8, 20), brassDark, 0, 0.101, 0.0, 0, 0, 0));
    holder.add(mesh(new THREE.BoxGeometry(0.05, 0.055, 0.012), strapMat, 0, -0.092, -0.02, -0.4, 0, 0));
    // support prop under holder, bottom touching the driftwood stand (~0.035)
    art.add(mesh(new THREE.BoxGeometry(0.04, 0.10, 0.04), brassDark, 0, 0.085, 0.065, -0.3, 0, 0));

    return root;
  }

  function buildFloat(THREE) {
    var root = new THREE.Group();
    root.scale.setScalar(1.7);
    root.add(driftwoodBase(THREE));

    var art = new THREE.Group();
    art.name = 'relic-art-float';
    root.add(art);

    var glassMat = new THREE.MeshStandardMaterial({
      color: 0x2a9d8f, roughness: 0.25, metalness: 0.05,
      transparent: true, opacity: 0.82
    });
    var ropeMat = std(0xb8a67e, 0.95, 0.0);
    var brass = std(0xa8843f, 0.4, 0.8);
    var noteMat = std(0xe9e4d0, 0.9, 0.0);

    // lathe profile for rounded buoy
    var pts = [];
    var profile = [
      [0.001, 0.0], [0.055, 0.0], [0.085, 0.03], [0.095, 0.08],
      [0.09, 0.13], [0.07, 0.18], [0.045, 0.215], [0.02, 0.235], [0.001, 0.24]
    ];
    for (var i = 0; i < profile.length; i++) pts.push(new THREE.Vector2(profile[i][0], profile[i][1]));
    var buoy = mesh(new THREE.LatheGeometry(pts, 24), glassMat, 0, 0.055, 0, 0, 0, 0);
    art.add(buoy);

    // inner rolled note (visible through glass, no text)
    art.add(mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.13, 14), noteMat, 0, 0.15, 0, 0, 0, 0));
    art.add(mesh(new THREE.SphereGeometry(0.028, 12, 8), noteMat, 0, 0.215, 0, 0, 0, 0));

    // rope cage: 3 horizontal rings + 2 vertical wraps
    art.add(mesh(new THREE.TorusGeometry(0.096, 0.007, 8, 28), ropeMat, 0, 0.09, 0, Math.PI / 2, 0, 0));
    art.add(mesh(new THREE.TorusGeometry(0.092, 0.007, 8, 28), ropeMat, 0, 0.14, 0, Math.PI / 2, 0, 0));
    art.add(mesh(new THREE.TorusGeometry(0.075, 0.006, 8, 24), ropeMat, 0, 0.19, 0, Math.PI / 2, 0, 0));
    art.add(mesh(new THREE.TorusGeometry(0.095, 0.006, 8, 28), ropeMat, 0, 0.12, 0, 0, 0, 0));
    art.add(mesh(new THREE.TorusGeometry(0.095, 0.006, 8, 28), ropeMat, 0, 0.12, 0, 0, Math.PI / 2, 0));

    // brass cap + ring
    art.add(mesh(new THREE.CylinderGeometry(0.032, 0.04, 0.03, 16), brass, 0, 0.305, 0, 0, 0, 0));
    art.add(mesh(new THREE.TorusGeometry(0.022, 0.005, 8, 18), brass, 0, 0.335, 0, 0, 0, 0));
    // base collar
    art.add(mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.02, 16), brass, 0, 0.06, 0, 0, 0, 0));

    return root;
  }

  function build(THREE, id) {
    if (!THREE) return null;
    if (id === 'slate') return buildSlate(THREE);
    if (id === 'watch') return buildWatch(THREE);
    if (id === 'float') return buildFloat(THREE);
    return null;
  }

  window.LFCoast = window.LFCoast || {};
  window.LFCoast.relics = { build: build };
})();
