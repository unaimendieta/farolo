/* Farolo · partículas de fondo (polvo en el aire)
   Suben despacio; cuando suena un disco se aceleran. El cursor las aparta. */
(function (F) {
  'use strict';

  const DENSITY = 7000;   // px² por partícula (más alto = menos partículas)
  const MAX = 260;
  const MOUSE_R2 = 12000; // radio² de repulsión del cursor

  F.particles = {
    start(canvas, isActive) {
      const g = canvas.getContext('2d');
      let w = 0, h = 0, dots = [], energy = 0, mx = -999, my = -999, color = '#000', frame = 0;

      function resize() {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        w = window.innerWidth;
        h = window.innerHeight;
        canvas.width = w * dpr;
        canvas.height = h * dpr;
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        dots = Array.from({ length: Math.min(MAX, Math.round(w * h / DENSITY)) }, () => ({
          x: Math.random() * w,
          y: Math.random() * h,
          r: Math.random() * 1.5 + 0.4,
          vx: (Math.random() - 0.5) * 0.14,
          vy: -(Math.random() * 0.22 + 0.04),
          a: Math.random() * 0.32 + 0.08,
          ph: Math.random() * Math.PI * 2
        }));
      }

      function move(d, t, speed) {
        d.x += d.vx * speed + Math.sin(t / 1700 + d.ph) * 0.1 * speed;
        d.y += d.vy * speed + Math.cos(t / 2100 + d.ph) * 0.05;
        const dx = d.x - mx, dy = d.y - my, dd = dx * dx + dy * dy;
        if (dd < MOUSE_R2) {
          const f = (1 - dd / MOUSE_R2) * 1.6 / Math.sqrt(dd + 1);
          d.x += dx * f;
          d.y += dy * f;
        }
        if (d.y < -5) { d.y = h + 5; d.x = Math.random() * w; }
        if (d.x < -5) d.x = w + 5; else if (d.x > w + 5) d.x = -5;
      }

      function draw(t) {
        if (frame++ % 60 === 0) color = getComputedStyle(canvas).color;
        energy += ((isActive() ? 1 : 0) - energy) * 0.025;
        const speed = 1 + energy * 3.5;

        g.clearRect(0, 0, w, h);
        g.fillStyle = color;
        for (const d of dots) {
          if (!F.reducedMotion.matches) move(d, t, speed);
          g.globalAlpha = d.a * (0.65 + 0.35 * Math.sin(t / 900 + d.ph)) * (1 + energy * 0.5);
          g.beginPath();
          g.arc(d.x, d.y, d.r * (1 + energy * 0.35), 0, Math.PI * 2);
          g.fill();
        }
        g.globalAlpha = 1;
        requestAnimationFrame(draw);
      }

      window.addEventListener('resize', resize);
      window.addEventListener('pointermove', e => { mx = e.clientX; my = e.clientY; });
      document.addEventListener('pointerleave', () => { mx = my = -999; });
      resize();
      requestAnimationFrame(draw);
    }
  };
})(window.Farolo = window.Farolo || {});
