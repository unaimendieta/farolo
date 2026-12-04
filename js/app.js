/* Farolo · aplicación: pinta la página y conecta fundas, plato y controles */
(function (F) {
    "use strict";

    const CONFIG = window.FAROLO_CONFIG;
    const TRACKS = CONFIG.canciones;
    const { $, $$, esc } = F;
    const body = document.body;

    const ICONS = {
        play: '<path d="M4 2.5v11l10-5.5z"/>',
        pause: '<path d="M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z"/>',
    };

    let current = -1;

    /* ------------------------------------------------------------------ */
    /* Pintado inicial                                                     */
    /* ------------------------------------------------------------------ */
    function renderHeader() {
        document.title = CONFIG.artista;
        $("#logo").textContent = CONFIG.artista;
        $("#artist").textContent = CONFIG.artista;
        $("#social").innerHTML = CONFIG.redes
            .filter((r) => r.url || CONFIG.ejemplo)
            .map((r) =>
                r.url
                    ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.nombre)}</a>`
                    : `<a href="#">${esc(r.nombre)}</a>`
            )
            .join("");
    }

    function renderFooter() {
        const note = CONFIG.ejemplo ? " · Portadas de ejemplo; el sonido es una maqueta hasta añadir los enlaces." : "";
        $("#fine").textContent = `© ${new Date().getFullYear()} ${CONFIG.artista}${note}`;
    }

    function upcomingText(t) {
        return t.fecha ? F.fmtDate(t.fecha, { day: "numeric", month: "short" }) : "Próximamente";
    }

    function renderCrate() {
        $("#crate").innerHTML = TRACKS.map((t, i) => {
            const label = t.lanzada ? `Poner ${t.titulo}` : "Próximamente";
            const caption = t.lanzada ? t.titulo : t.titulo || "Próximamente";
            const soon = t.lanzada ? "" : `<span class="sleeve__soon">${esc(upcomingText(t))}</span>`;
            return `
        <button class="sleeve${t.lanzada ? "" : " is-off"}" data-index="${i}" aria-label="${esc(label)}">
          <span class="sleeve__edge" aria-hidden="true"><span class="cover-art" data-cover="${i}"></span></span>
          <span class="sleeve__cover"><span class="cover-art" data-cover="${i}"></span>${soon}</span>
          <span class="sleeve__caption">${esc(caption)}</span>
        </button>`;
        }).join("");
        $$("[data-cover]").forEach((el) => {
            const i = Number(el.dataset.cover);
            F.paintCover(el, TRACKS[i], i, CONFIG.artista);
        });
    }

    /* ------------------------------------------------------------------ */
    /* Estado del plato y del panel                                        */
    /* ------------------------------------------------------------------ */
    const setState = (s) => {
        body.dataset.state = s;
    };

    function placeRecord(track, index) {
        F.paintCover($("#recordLabel"), track, index, CONFIG.artista);
        $("#record").classList.toggle("is-upcoming", !track.lanzada);
        body.classList.add("has-record");
    }

    function showPlaying(track) {
        const uri = F.spotifyUri(track.spotify);
        $("#trackTitle").textContent = track.titulo;
        const link = $("#spotifyLink");
        link.hidden = !uri;
        if (uri) link.href = F.spotifyUrl(uri);
        $("#spotify").hidden = F.player.kind !== "spotify";
        $("#volume").hidden = !F.player.hasVolume;
        updateTimeline();
        setState("playing");
    }

    function showUpcoming(track) {
        const released = track.fecha && F.parseDate(track.fecha) <= new Date();
        $("#upcomingLabel").hidden = !track.titulo;
        $("#upcomingTitle").textContent = track.titulo || "Próximamente";
        $("#upcomingDate").textContent = !track.fecha
            ? "Fecha por anunciar"
            : released
            ? "Ya está fuera"
            : `Este disco se lanzará el ${F.fmtDate(track.fecha, { day: "numeric", month: "long", year: "numeric" })}`;
        const btn = $("#presave");
        btn.hidden = !track.presave;
        if (track.presave) {
            btn.href = track.presave;
            btn.textContent = released ? "Escuchar ↗" : "Pre-guardar ↗";
        }
        setState("upcoming");
    }

    /* ------------------------------------------------------------------ */
    /* Animación: el disco sale de la funda y vuela al plato               */
    /* ------------------------------------------------------------------ */
    /** Devuelve una promesa con el ángulo (rad, sentido horario) con el que aterriza,
      para que el disco 3D siga girando desde ahí sin saltos. */
    function flyRecord(sleeve, track, index) {
        const target = $("#record").getBoundingClientRect();
        const from = sleeve.querySelector(".sleeve__cover").getBoundingClientRect();
        if (F.reducedMotion.matches || !target || !target.width) return Promise.resolve(0);

        const squash = target.height / target.width;
        const disc = document.createElement("div");
        disc.className = `flying-record${track.lanzada ? "" : " is-upcoming"}`;
        disc.style.width = disc.style.height = `${target.width}px`;
        disc.innerHTML =
            '<div class="flying-record__spin vinyl"><div class="record__label"><span class="cover-art"></span></div></div>';
        F.paintCover(disc.querySelector(".cover-art"), track, index, CONFIG.artista);
        document.body.appendChild(disc);

        const scale = (from.width * 0.94) / target.width;
        const x0 = from.left + from.width * 0.03;
        const y0 = from.top + from.height * 0.03;
        const t0 = performance.now();
        const SPIN_MS = 1800; // 33⅓ rpm, igual que el plato

        return new Promise((resolve) => {
            const flight = disc.animate(
                [
                    { transform: `translate(${x0}px, ${y0}px) scale(${scale})`, opacity: 0 },
                    {
                        transform: `translate(${x0}px, ${y0 - from.height * 0.6}px) scale(${scale})`,
                        opacity: 1,
                        offset: 0.25,
                    },
                    { transform: `translate(${target.left}px, ${target.top}px) scale(1, ${squash})`, opacity: 1 },
                ],
                { duration: 1000, easing: "cubic-bezier(.45,0,.15,1)", fill: "forwards" }
            );
            flight.onfinish = () => {
                const angle = track.lanzada ? ((performance.now() - t0) / SPIN_MS) * Math.PI * 2 : 0;
                resolve(angle);
                // Fundido corto mientras aparece el disco 3D en el mismo sitio
                disc.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: "forwards" }).onfinish = () =>
                    disc.remove();
            };
        });
    }

    /* ------------------------------------------------------------------ */
    /* Elegir una funda                                                    */
    /* ------------------------------------------------------------------ */
    async function select(index, sleeve) {
        const track = TRACKS[index];
        if (index === current && track.lanzada) return F.player.toggle();

        current = index;
        // Dentro del clic: prepara el audio para que el navegador lo deje sonar.
        if (track.lanzada) F.player.prepare(track, index);
        else F.player.stop();

        $$(".sleeve").forEach((s) => s.classList.toggle("is-selected", s === sleeve));
        body.classList.remove("has-record");
        setState("loading");

        // En 3D el disco vuela como objeto 3D (el anterior vuelve a su funda);
        // sin 3D, vuela una imagen del disco.
        const tt = F.turntable3d?.ready ? F.turntable3d : null;
        if (tt) await tt.swap(track, index);
        else await flyRecord(sleeve, track, index);
        if (current !== index) return; // se eligió otra mientras volaba

        placeRecord(track, index);
        if (!track.lanzada) return showUpcoming(track);

        showPlaying(track);
        // La música entra cuando la aguja toca el disco. Spotify tarda en arrancar,
        // así que con Spotify se le da al play ya y llega a la vez que la aguja.
        if (tt && F.player.kind !== "spotify")
            tt.onNeedleDown(() => {
                if (current === index) F.player.play();
            });
        else F.player.play();
    }

    /* ------------------------------------------------------------------ */
    /* Controles: play, línea de tiempo, volumen, teclado                  */
    /* ------------------------------------------------------------------ */
    function updateTimeline() {
        const pos = F.player.position(),
            dur = F.player.duration();
        const frac = dur ? Math.min(1, pos / dur) : 0;
        $("#timelineFill").style.width = `${frac * 100}%`;
        $("#elapsed").textContent = F.fmtTime(pos);
        $("#remaining").textContent = `-${F.fmtTime(dur - pos)}`;
        $("#timeline").setAttribute("aria-valuenow", Math.round(frac * 100));
    }

    function bindControls() {
        $("#crate").addEventListener("click", (e) => {
            const sleeve = e.target.closest(".sleeve");
            if (sleeve) select(Number(sleeve.dataset.index), sleeve);
        });

        $("#playBtn").addEventListener("click", () => F.player.toggle());

        const bar = $("#timeline");
        let dragging = false;
        const seekTo = (x) => {
            const r = bar.getBoundingClientRect();
            F.player.seek(Math.min(1, Math.max(0, (x - r.left) / r.width)) * F.player.duration());
        };
        bar.addEventListener("pointerdown", (e) => {
            dragging = true;
            bar.setPointerCapture(e.pointerId);
            seekTo(e.clientX);
        });
        bar.addEventListener("pointermove", (e) => {
            if (dragging) seekTo(e.clientX);
        });
        bar.addEventListener("pointerup", () => {
            dragging = false;
        });
        bar.addEventListener("keydown", (e) => {
            const step = { ArrowLeft: -5, ArrowRight: 5 }[e.key];
            if (step) {
                e.preventDefault();
                F.player.seek(F.player.position() + step);
            }
        });

        const vol = $("#volumeInput");
        vol.value = F.player.volume;
        vol.addEventListener("input", () => F.player.setVolume(Number(vol.value)));

        document.addEventListener("keydown", (e) => {
            if (e.code !== "Space" || e.target.closest('button, input, a, [role="slider"]')) return;
            if (body.dataset.state !== "playing") return;
            e.preventDefault();
            F.player.toggle();
        });

        F.player.onChange((playing) => {
            body.classList.toggle("is-playing", playing);
            $("#playIcon").innerHTML = playing ? ICONS.pause : ICONS.play;
            $("#playBtn").setAttribute("aria-label", playing ? "Pausar" : "Reproducir");
        });
    }

    /* Brazo: en reposo a 0°; sonando, entra a 20° (borde del disco) y avanza
     hasta 33° (cerca de la galleta) según el progreso de la canción. */
    const ARM = { rest: 0, start: 20, travel: 13, ease: 0.06 };
    let armAngle = ARM.rest;
    function moveArm() {
        if (F.turntable3d?.ready) return; // en 3D el brazo lo mueve turntable3d.js
        const dur = F.player.duration();
        const progress = dur ? Math.min(1, F.player.position() / dur) : 0;
        const target = F.player.playing ? ARM.start + ARM.travel * progress : ARM.rest;
        armAngle = F.reducedMotion.matches ? target : armAngle + (target - armAngle) * ARM.ease;
        $(".tonearm__swing").style.transform = `rotate(${armAngle.toFixed(2)}deg)`;
    }

    function frame() {
        if (body.dataset.state === "playing") {
            F.player.tick();
            updateTimeline();
        }
        moveArm();
        requestAnimationFrame(frame);
    }

    /* ------------------------------------------------------------------ */
    /* Arranque                                                            */
    /* ------------------------------------------------------------------ */
    renderHeader();
    renderCrate();
    renderFooter();
    bindControls();
    $("#playIcon").innerHTML = ICONS.play;
    F.particles.start($("#particles"), () => F.player.playing);
    requestAnimationFrame(frame);
})(window.Farolo);
