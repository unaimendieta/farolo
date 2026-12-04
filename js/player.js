/* Farolo · reproductor
   Tres formas de sonar, con la misma interfaz:
     mp3      → archivo propio (volumen y línea de tiempo completos)
     spotify  → reproductor oficial de Spotify (cuenta escuchas con sesión iniciada)
     demo     → maqueta generada en el navegador mientras no hay audio real   */
(function (F) {
  'use strict';

  const state = { backend: null, kind: null, playing: false, volume: 0.8 };
  const listeners = new Set();

  const saved = parseFloat(F.storage.get('farolo-volume'));
  if (saved >= 0 && saved <= 1) state.volume = saved;

  function setPlaying(p) {
    state.playing = p;
    listeners.forEach(fn => fn(p));
  }
  /** Al terminar: se levanta la aguja, el disco se para y vuelve al principio. */
  function ended() {
    if (!state.backend) return;
    state.backend.pause();
    state.backend.seek(0);
    setPlaying(false);
  }

  /* ------------------------------------------------------------------ */
  /* MP3                                                                 */
  /* ------------------------------------------------------------------ */
  const Mp3 = {
    create(track) {
      const a = new Audio(F.resolvePath(track.audio, 'audio'));
      let wanted = false;
      a.preload = 'auto';
      a.volume = state.volume;
      // Desbloquea el audio dentro del clic (iOS/Safari), sin que suene.
      a.muted = true;
      a.play().then(() => { if (!wanted) { a.pause(); a.currentTime = 0; } }).catch(() => {}).finally(() => { a.muted = false; });
      a.addEventListener('ended', ended);

      return {
        play() { wanted = true; a.muted = false; a.play().then(() => setPlaying(true)).catch(() => setPlaying(false)); },
        pause() { wanted = false; a.pause(); setPlaying(false); },
        seek(t) { a.currentTime = t; },
        position() { return a.currentTime; },
        duration() { return Number.isFinite(a.duration) ? a.duration : F.parseDur(track.dur); },
        setVolume(v) { a.volume = v; },
        destroy() { a.pause(); a.removeEventListener('ended', ended); a.removeAttribute('src'); a.load(); }
      };
    }
  };

  /* ------------------------------------------------------------------ */
  /* SPOTIFY (iFrame API, un único reproductor para toda la página)      */
  /* ------------------------------------------------------------------ */
  const Spotify = (() => {
    let controller = null, loading = false, pendingUri = '', active = null;
    const box = () => F.$('#spotify');

    function load(uri) {
      pendingUri = uri;
      if (controller) { controller.loadUri(uri); controller.play(); return; }
      if (loading) return;
      loading = true;
      window.onSpotifyIframeApiReady = api => {
        box().innerHTML = '<div></div>';
        api.createController(box().firstChild, { uri: pendingUri, width: '100%', height: 80 }, c => {
          controller = c;
          c.addListener('ready', () => c.play());
          c.addListener('playback_update', e => active && active.update(e.data));
        });
      };
      const s = document.createElement('script');
      s.src = 'https://open.spotify.com/embed/iframe-api/v1';
      s.async = true;
      s.onerror = () => { box().textContent = 'No se ha podido cargar Spotify.'; };
      document.head.appendChild(s);
    }

    return {
      create(track) {
        const uri = F.spotifyUri(track.spotify);
        const st = { pos: 0, dur: F.parseDur(track.dur), at: performance.now(), paused: true };
        let started = false;
        const b = {
          update(d) {
            Object.assign(st, { pos: d.position / 1000, dur: d.duration / 1000 || st.dur, at: performance.now(), paused: d.isPaused });
            setPlaying(!d.isPaused);
          },
          play() { if (!started) { started = true; load(uri); } else if (controller) controller.resume(); },
          pause() { if (controller) controller.pause(); st.paused = true; st.at = performance.now(); setPlaying(false); },
          seek(t) { if (controller) controller.seek(t); st.pos = t; st.at = performance.now(); },
          position() { return Math.min(st.dur || Infinity, st.pos + (st.paused ? 0 : (performance.now() - st.at) / 1000)); },
          duration() { return st.dur; },
          setVolume() { /* Spotify no permite controlar el volumen desde fuera */ },
          // Fin de la canción o de la muestra de 30 s: Spotify no siempre avisa, así que lo comprobamos.
          tick() { if (state.playing && st.dur > 0 && this.position() >= st.dur - 0.3) ended(); },
          destroy() { if (controller && active === b) controller.pause(); if (active === b) active = null; }
        };
        active = b;
        return b;
      }
    };
  })();

  /* ------------------------------------------------------------------ */
  /* DEMO: pequeño combo de jazz sintetizado (ii–V–I con bajo caminante) */
  /* ------------------------------------------------------------------ */
  const Demo = (() => {
    let ctx = null;
    const BASS   = [[38, 41, 45, 48], [43, 47, 50, 53], [36, 40, 43, 47], [33, 37, 40, 43]];
    const CHORDS = [[53, 57, 60, 64], [53, 59, 64, 69], [52, 55, 59, 62], [55, 61, 65, 70]];
    const SHIFT  = [0, -2, 3, -5, 5, -3, 2, -4, 4, 1];
    const BPM    = [92, 84, 104, 90, 110, 88, 100, 80, 96, 106];

    const audioCtx = () => (ctx = ctx || new (window.AudioContext || window.webkitAudioContext)());

    function note(out, midi, t, len, type, amp) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type;
      o.frequency.value = 440 * 2 ** ((midi - 69) / 12);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(amp, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0008, t + len);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + len + 0.05);
    }

    return {
      create(track, index) {
        const c = audioCtx();
        c.resume();                                   // dentro del clic: desbloquea el audio
        const out = c.createGain();
        out.gain.value = state.volume * 0.9;
        out.connect(c.destination);

        const shift = SHIFT[index % 10], beat = 60 / BPM[index % 10];
        const total = F.parseDur(track.dur) || 200;
        let base = 0, next = 0, n = 0, timer = null;

        function schedule() {
          while (next < c.currentTime + 0.15) {
            const bar = Math.floor(n / 4) % 4, b = n % 4;
            note(out, BASS[bar][b] + shift, next, beat * 0.95, 'triangle', 0.17);
            if (b === 0) CHORDS[bar].forEach(m => note(out, m + shift, next, beat * 3, 'sine', 0.045));
            if (b === 1) CHORDS[bar].forEach(m => note(out, m + shift, next + beat / 2, beat * 1.3, 'sine', 0.03));
            next += beat;
            n++;
          }
        }

        return {
          play() {
            if (!timer) { base = next = c.currentTime + 0.05; timer = setInterval(schedule, 25); }
            c.resume();
            setPlaying(true);
          },
          pause() { c.suspend(); setPlaying(false); },
          seek(t) { base = c.currentTime - t; },
          position() { return timer ? c.currentTime - base : 0; },
          duration() { return total; },
          setVolume(v) { out.gain.setTargetAtTime(v * 0.9, c.currentTime, 0.03); },
          tick() { if (state.playing && this.position() >= total) ended(); },
          destroy() { clearInterval(timer); out.disconnect(); }
        };
      }
    };
  })();

  /* ------------------------------------------------------------------ */
  /* API pública                                                         */
  /* ------------------------------------------------------------------ */
  F.player = {
    get playing() { return state.playing; },
    get volume() { return state.volume; },
    get kind() { return state.kind; },
    get hasVolume() { return state.kind !== 'spotify'; },

    onChange(fn) { listeners.add(fn); },

    /** Llamar dentro del clic: prepara (y desbloquea) el audio sin sonar todavía. */
    prepare(track, index) {
      this.stop();
      state.kind = track.audio ? 'mp3' : F.spotifyUri(track.spotify) ? 'spotify' : 'demo';
      const Backend = { mp3: Mp3, spotify: Spotify, demo: Demo }[state.kind];
      state.backend = Backend.create(track, index);
      return state.kind;
    },
    play()   { if (state.backend) state.backend.play(); },
    pause()  { if (state.backend) state.backend.pause(); },
    toggle() { state.playing ? this.pause() : this.play(); },
    seek(t)  { if (state.backend) state.backend.seek(Math.min(this.duration(), Math.max(0, t))); },
    position() { return state.backend ? state.backend.position() : 0; },
    duration() { return state.backend ? state.backend.duration() : 0; },
    setVolume(v) {
      state.volume = v;
      if (state.backend) state.backend.setVolume(v);
      F.storage.set('farolo-volume', v);
    },
    tick() { if (state.backend && state.backend.tick) state.backend.tick(); },
    stop() {
      if (state.backend) state.backend.destroy();
      state.backend = null;
      state.kind = null;
      setPlaying(false);
    }
  };
})(window.Farolo = window.Farolo || {});
