/* Farolo · utilidades compartidas */
(function (F) {
  'use strict';

  F.$  = (sel, root = document) => root.querySelector(sel);
  F.$$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  F.esc = s => String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);

  F.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  /* ---- Spotify: acepta enlace normal o URI ---- */
  F.spotifyUri = link => {
    if (!link) return '';
    if (link.startsWith('spotify:')) return link;
    const m = link.match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(track|album)\/([A-Za-z0-9]+)/);
    return m ? `spotify:${m[1]}:${m[2]}` : '';
  };
  F.spotifyUrl = uri => {
    const [, type, id] = uri.split(':');
    return `https://open.spotify.com/${type}/${id}`;
  };

  /* ---- Tiempo y fechas ---- */
  F.fmtTime = secs => {
    const s = Math.max(0, Math.floor(secs || 0));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };
  F.parseDur = d => {
    const p = String(d || '').split(':').map(Number);
    return p.length === 2 && p.every(Number.isFinite) ? p[0] * 60 + p[1] : 0;
  };
  F.parseDate = iso => {               // fecha local, sin desfase UTC
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d);
  };
  F.fmtDate = (iso, opts) => F.parseDate(iso).toLocaleDateString('es-ES', opts);

  /* ---- localStorage sin romper si no está disponible ---- */
  F.storage = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* sin persistencia */ } }
  };

  /* ---- Rutas: 'agarrao.jpg' se busca en portadas/, 'x.mp3' en audio/ ---- */
  F.resolvePath = (file, folder) => {
    if (!file) return '';
    if (/^(https?:|data:|blob:|\/|\.)/.test(file) || file.includes('/')) return file;
    return `${folder}/${file}`;
  };

  /* ---- Portada: imagen real o arte de ejemplo ---- */
  F.paintCover = (el, track, index, artista) => {
    // Con imagen real no se pone el arte de ejemplo (cN), que pisaría el tamaño.
    el.className = track.portada ? 'cover-art is-image' : `cover-art c${index % 10}`;
    el.style.backgroundImage = '';
    if (track.portada) {
      el.style.backgroundImage = `url("${encodeURI(F.resolvePath(track.portada, 'portadas'))}")`;
      el.innerHTML = '';
    } else {
      el.innerHTML = track.lanzada
        ? `<span class="cover-art__text">${F.esc(artista)}<br>${F.esc(track.titulo)}</span>`
        : '';
    }
  };
})(window.Farolo = window.Farolo || {});
