(function(){
  // Dot-grid background: faint dots, with glowing "comets" drifting across. Dots near a comet (or the pointer) swell and warm up.
  if (window.__tpbg) return; window.__tpbg = 1;
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var cv = document.createElement('canvas');
  cv.setAttribute('aria-hidden', 'true');
  cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:-1;pointer-events:none';
  document.body.appendChild(cv);
  var ctx = cv.getContext('2d'), W = 0, H = 0, dpr = 1, GAP = 26, R = 150;
  var mouse = { x: -9999, y: -9999, on: false };
  var comets = [];
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var n = W < 700 ? 2 : 4;
    while (comets.length < n) comets.push(mk());
    comets.length = n;
  }
  function mk() {
    var c = { x: Math.random() * W, y: Math.random() * H, a: Math.random() * 6.283, v: 28 + Math.random() * 22, t: Math.random() * 1000, hue: 0 };
    c.hue = Math.random() < .5 ? 0 : 1; return c;
  }
  addEventListener('resize', resize);
  addEventListener('pointermove', function (e) { mouse.x = e.clientX; mouse.y = e.clientY; mouse.on = true; }, { passive: true });
  addEventListener('pointerleave', function () { mouse.on = false; });
  resize();
  var last = 0, running = true;
  document.addEventListener('visibilitychange', function () { running = !document.hidden; if (running) { last = 0; requestAnimationFrame(frame); } });
  // colors: base dots are a soft white; comets tint gold or white-red
  function frame(t) {
    if (!running) return;
    var dt = last ? Math.min((t - last) / 1000, .05) : 0; last = t;
    ctx.clearRect(0, 0, W, H);
    for (var i = 0; i < comets.length; i++) {
      var c = comets[i];
      c.t += dt; c.a += Math.sin(c.t * .6 + i) * .9 * dt;
      c.x += Math.cos(c.a) * c.v * dt; c.y += Math.sin(c.a) * c.v * dt;
      if (c.x < -60) c.x = W + 60; if (c.x > W + 60) c.x = -60;
      if (c.y < -60) c.y = H + 60; if (c.y > H + 60) c.y = -60;
    }
    var sources = comets.slice();
    if (mouse.on) sources.push({ x: mouse.x, y: mouse.y, hue: 0, m: 1 });
    var cols = Math.ceil(W / GAP) + 1, rows = Math.ceil(H / GAP) + 1;
    for (var r = 0; r < rows; r++) for (var q = 0; q < cols; q++) {
      var x = q * GAP + (r % 2 ? GAP / 2 : 0), y = r * GAP;
      var k = 0, hue = 0;
      for (var s = 0; s < sources.length; s++) {
        var dx = x - sources[s].x, dy = y - sources[s].y, d = Math.sqrt(dx * dx + dy * dy);
        if (d < R) { var w = 1 - d / R; w = w * w * (3 - 2 * w); if (w > k) { k = w; hue = sources[s].hue; } }
      }
      var rad = 1.1 + k * 3.4;
      if (k > .02) ctx.fillStyle = hue ? 'rgba(255,255,255,' + (.18 + k * .75) + ')' : 'rgba(124,240,176,' + (.18 + k * .8) + ')';
      else ctx.fillStyle = 'rgba(255,255,255,.13)';
      ctx.beginPath(); ctx.arc(x, y, rad, 0, 6.2832); ctx.fill();
    }
    // the comet heads
    for (var j = 0; j < comets.length; j++) {
      ctx.fillStyle = comets[j].hue ? '#fff' : '#7cf0b0';
      ctx.beginPath(); ctx.arc(comets[j].x, comets[j].y, 3.6, 0, 6.2832); ctx.fill();
    }
    if (!reduce) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
