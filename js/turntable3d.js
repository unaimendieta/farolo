/* Farolo · tocadiscos en 3D (Three.js, módulo)
   ─────────────────────────────────────────────────────────────────────
   Tocadiscos de DJ completo: chasis plateado sobre base negra, plato con
   puntos estroboscópicos, start·stop, 33/45, pitch, luz de aguja y brazo
   con base, palanca y reposo.

   El lienzo 3D ocupa toda la pantalla (sin capturar clics) y se alinea con
   el hueco #deck3d. Así el disco es un objeto 3D desde que sale de la funda
   hasta que se posa en el plato: sin cortes ni cambios de imagen.

   Secuencia al elegir un disco:
     1. Si hay uno sonando, la aguja se levanta y vuelve al reposo.
     2. El disco viejo vuela de vuelta a su funda; el nuevo sale de la suya.
     3. El nuevo se posa, el plato arranca, la aguja baja → empieza la música.

   Unidades: el vinilo mide 1 de radio (15 cm). Origen en el eje del plato;
   y hacia arriba, z hacia la cámara.                                    */
import * as T from "./vendor/three.module.min.js";

const F = window.Farolo;
const CONFIG = window.FAROLO_CONFIG;

/* ═════════════ Medidas y ajustes ═════════════ */
const RECORD = { radius: 1, thickness: 0.014, labelRadius: 0.34, labelZoom: 1.3 };
const PLATTER = { radius: 1.085, height: 0.12, matHeight: 0.012 };
const RECORD_TOP = PLATTER.matHeight + RECORD.thickness;
const PLINTH = { w: 3.1, d: 2.4, cx: 0.3, cz: 0.05, top: -0.075, plate: 0.025, body: 0.3, radius: 0.07 };
const ARM = {
    pivot: { x: 1.18, z: -0.82 }, // eje del brazo, atrás a la derecha
    startRadius: 0.93, // surco de entrada
    endRadius: 0.45, // surco final, cerca de la galleta
    liftAngle: 0.09, // cuánto se levanta para viajar (rad)
    yawSpeed: 0.1,
    returnSpeed: 0.16, // vuelta al reposo, más rápida
    clearYaw: 0.07, // por debajo de este giro la aguja ya está fuera del disco
    liftSpeed: 0.25,
};
const FLIGHT = { inMs: 1050, outMs: 850, overlapMs: 320 };
const OMEGA = (33.333 / 60) * Math.PI * 2; // 33⅓ rpm en rad/s
const CAMERA = { fov: 24, elevation: 42, halfW: 1.78, halfH: 1.12, target: new T.Vector3(0.3, -0.12, 0.08) };
const START_GRACE = 8000; // ms que el plato gira esperando al audio
const SMALL = Math.min(window.innerWidth, window.innerHeight) < 600;
const TEX = SMALL ? 1024 : 2048;

/* ═════════════ Utilidades ═════════════ */
function makeCanvas(w, h = w) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
}
const rand = (a, b) => a + Math.random() * (b - a);
const smooth = (t) => t * t * (3 - 2 * t);
const smoother = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const clamp01 = (t) => Math.min(1, Math.max(0, t));
let frameK = 1;
/** Acerca v al objetivo; k = fracción por fotograma a 60 fps (igual a 30, 60 o 120 fps). */
const approach = (v, target, k) => v + (target - v) * (1 - Math.pow(1 - k, frameK));

/* ═════════════ Texturas generadas ═════════════ */
/** Surcos: normales, dirección anisotrópica (tangente al surco) y rugosidad, en espacio UV. */
function grooveMaps(size) {
    const normal = makeCanvas(size),
        aniso = makeCanvas(size);
    const nCtx = normal.getContext("2d"),
        aCtx = aniso.getContext("2d");
    const nImg = nCtx.createImageData(size, size),
        aImg = aCtx.createImageData(size, size);
    const nd = nImg.data,
        ad = aImg.data;
    const half = size / 2,
        grooves = 150;
    const gaps = [0.93, 0.81, 0.7, 0.6, 0.51];
    const inner = RECORD.labelRadius + 0.05,
        outer = 0.975;
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const u = (x - half) / half,
                v = -(y - half) / half;
            const r = Math.hypot(u, v) || 1e-6;
            const ru = u / r,
                rv = v / r;
            const grooved = r > inner && r < outer && !gaps.some((g) => Math.abs(r - g) < 0.006);
            const slope = grooved ? Math.sin(r * grooves * Math.PI * 2) * 0.35 : 0;
            const len = Math.sqrt(slope * slope + 1);
            const i = (y * size + x) * 4;
            nd[i] = (((ru * slope) / len) * 0.5 + 0.5) * 255;
            nd[i + 1] = (((rv * slope) / len) * 0.5 + 0.5) * 255;
            nd[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
            nd[i + 3] = 255;
            ad[i] = (-rv * 0.5 + 0.5) * 255;
            ad[i + 1] = (ru * 0.5 + 0.5) * 255;
            ad[i + 2] = grooved ? 255 : r > inner && r < outer ? 90 : 20;
            ad[i + 3] = 255;
        }
    }
    nCtx.putImageData(nImg, 0, 0);
    aCtx.putImageData(aImg, 0, 0);

    const rough = makeCanvas(size),
        g = rough.getContext("2d");
    g.fillStyle = "rgb(80,80,80)";
    g.fillRect(0, 0, size, size);
    g.strokeStyle = "rgb(46,46,46)";
    g.lineWidth = size * 0.01;
    gaps.forEach((gp) => {
        g.beginPath();
        g.arc(half, half, gp * half, 0, Math.PI * 2);
        g.stroke();
    });
    g.lineCap = "round";
    for (let k = 0; k < 60; k++) {
        const r0 = rand(inner, outer) * half,
            a0 = rand(0, Math.PI * 2);
        g.strokeStyle = `rgba(190,190,190,${rand(0.12, 0.35)})`;
        g.lineWidth = (rand(0.4, 1.1) * size) / 1024;
        g.beginPath();
        g.arc(half, half, r0, a0, a0 + rand(0.05, 0.5));
        g.stroke();
    }
    for (let k = 0; k < 200; k++) {
        const r0 = rand(inner, outer) * half,
            a0 = rand(0, Math.PI * 2);
        g.fillStyle = `rgba(230,230,230,${rand(0.15, 0.5)})`;
        g.beginPath();
        g.arc(half + Math.cos(a0) * r0, half + Math.sin(a0) * r0, (rand(0.5, 1.4) * size) / 1024, 0, Math.PI * 2);
        g.fill();
    }
    const tex = (c) => {
        const t = new T.CanvasTexture(c);
        t.anisotropy = 16;
        return t;
    };
    return { normal: tex(normal), aniso: tex(aniso), rough: tex(rough) };
}

/** Lateral del plato (torno): aluminio con tres filas de puntos estroboscópicos. */
function platterTexture(vFrom, vTo) {
    const c = makeCanvas(2048, 512),
        g = c.getContext("2d");
    g.fillStyle = "#d9d9d6";
    g.fillRect(0, 0, 2048, 512);
    for (let k = 0; k < 2048; k += 2) {
        g.fillStyle = `rgba(255,255,255,${rand(0, 0.06)})`;
        g.fillRect(k, 0, 1, 512);
    }
    const y0 = (1 - vTo) * 512,
        h = (vTo - vFrom) * 512;
    g.fillStyle = "#2e2e2c";
    [
        [0.2, 180],
        [0.5, 183],
        [0.8, 186],
    ].forEach(([p, n]) => {
        for (let i = 0; i < n; i++) g.fillRect((i * 2048) / n, y0 + h * p - h * 0.09, (2048 / n) * 0.45, h * 0.18);
    });
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    t.wrapS = T.RepeatWrapping;
    t.anisotropy = 8;
    return t;
}

/** Ruido fino para fieltro y aluminio cepillado. */
function noiseNormal(size, amp, repeat, stretch = 1) {
    const c = makeCanvas(size),
        g = c.getContext("2d");
    const img = g.createImageData(size, size),
        d = img.data;
    for (let y = 0; y < size; y++) {
        const row = rand(-amp, amp) * (stretch > 1 ? 1 : 0);
        for (let x = 0; x < size; x++) {
            const i = (y * size + x) * 4;
            d[i] = 128 + (stretch > 1 ? rand(-amp, amp) * 0.15 : rand(-amp, amp));
            d[i + 1] = 128 + (stretch > 1 ? row : rand(-amp, amp));
            d[i + 2] = 255;
            d[i + 3] = 255;
        }
    }
    g.putImageData(img, 0, 0);
    const t = new T.CanvasTexture(c);
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.repeat.set(repeat, repeat);
    return t;
}

/** Sombra de contacto (oclusión ambiental). */
function contactShadow() {
    const c = makeCanvas(256),
        g = c.getContext("2d");
    const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    grad.addColorStop(0, "rgba(0,0,0,.5)");
    grad.addColorStop(0.7, "rgba(0,0,0,.3)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
    return new T.CanvasTexture(c);
}

/** Serigrafía de la placa: marca, start·stop, 33/45, escala del pitch. */
function plateDecal() {
    const W = PLINTH.w,
        D = PLINTH.d,
        px = 700; // px por unidad
    const c = makeCanvas(Math.round(W * px), Math.round(D * px)),
        g = c.getContext("2d");
    const X = (x) => (x - (PLINTH.cx - W / 2)) * px; // mundo → lienzo
    const Z = (z) => (z - (PLINTH.cz - D / 2)) * px;
    g.fillStyle = "#1a1a1a";
    g.textBaseline = "middle";
    // Marca (zona delantera, entre el plato y el pitch)
    g.font = `italic 700 ${0.1 * px}px Georgia, serif`;
    g.fillText(CONFIG.artista.charAt(0) + CONFIG.artista.slice(1).toLowerCase(), X(0.48), Z(1.0));
    g.font = `400 ${0.045 * px}px Helvetica, Arial, sans-serif`;
    g.fillText("Direct Drive Turntable System", X(0.48), Z(1.1));
    // start · stop y 33 / 45
    g.font = `500 ${0.04 * px}px Helvetica, Arial, sans-serif`;
    g.fillText("start · stop", X(-1.08), Z(0.78));
    g.fillText("33", X(-0.8), Z(1.18));
    g.fillText("45", X(-0.62), Z(1.18));
    // Escala del pitch
    g.fillText("+8", X(1.42), Z(0.12));
    g.fillText("0", X(1.45), Z(0.61));
    g.fillText("-8", X(1.42), Z(1.1));
    g.fillText("pitch adj.", X(1.45), Z(1.22));
    g.strokeStyle = "#1a1a1a";
    g.lineWidth = 0.004 * px;
    for (let i = 0; i <= 16; i++) {
        const z = 0.12 + i * (0.98 / 16),
            w = i % 4 === 0 ? 0.06 : 0.035;
        g.beginPath();
        g.moveTo(X(1.53), Z(z));
        g.lineTo(X(1.53 + w), Z(z));
        g.stroke();
    }
    // Escala del contrapeso / antiskating junto a la base del brazo
    g.font = `400 ${0.032 * px}px Helvetica, Arial, sans-serif`;
    g.fillText("anti-skating", X(1.3), Z(-0.38));
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
}

/* ═════════════ Portadas (preparadas al cargar) ═════════════ */
const PLACEHOLDER = [
    ["#ff4d2e", "#5b1a7a", "#ffd23f"],
    ["#ffd23f", "#ff3d2e", "#ff8a1f"],
    ["#2ec4b6", "#ffd23f", "#111111"],
    ["#2d5bff", "#ffd23f", "#ff7ab6"],
    ["#ff3d2e", "#2d5bff", "#ffffff"],
    ["#ff7ab6", "#7b2cff", "#ffffff"],
    ["#ff8a1f", "#ff3d2e", "#ffd23f"],
    ["#6a1bff", "#2a0a66", "#c6ff3d"],
    ["#ff3d2e", "#2d5bff", "#ffffff"],
    ["#ffd23f", "#ffd23f", "#2d5bff"],
];
function placeholderArt(index) {
    const [a, b, dot] = PLACEHOLDER[index % PLACEHOLDER.length];
    const c = makeCanvas(1024),
        g = c.getContext("2d");
    const grad = g.createLinearGradient(0, 0, 1024, 1024);
    grad.addColorStop(0, a);
    grad.addColorStop(1, b);
    g.fillStyle = grad;
    g.fillRect(0, 0, 1024, 1024);
    g.fillStyle = dot;
    g.beginPath();
    g.arc(660, 380, 160, 0, Math.PI * 2);
    g.fill();
    return c;
}
function loadImage(src) {
    return new Promise((resolve) => {
        const img = new Image();
        img.decoding = "async";
        img.onload = () => (img.decode ? img.decode().catch(() => {}) : Promise.resolve()).then(() => resolve(img));
        img.onerror = () => resolve(null);
        img.src = src;
    });
}
async function labelCanvas(track, index) {
    const img = track.portada ? await loadImage(F.resolvePath(track.portada, "portadas")) : null;
    const c = makeCanvas(1024),
        g = c.getContext("2d");
    const src = img || placeholderArt(index);
    if (!track.lanzada) {
        if ("filter" in g) g.filter = "grayscale(1) blur(22px) brightness(.4)";
        g.drawImage(src, -80, -80, 1184, 1184);
        if (!("filter" in g)) {
            g.fillStyle = "rgba(20,20,20,.75)";
            g.fillRect(0, 0, 1024, 1024);
        }
    } else {
        g.drawImage(src, 0, 0, 1024, 1024);
    }
    return c;
}
function labelTexture(c) {
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    t.anisotropy = 8;
    const k = 1 / RECORD.labelZoom;
    t.repeat.set(k, k);
    t.offset.set((1 - k) / 2, (1 - k) / 2);
    return t;
}

/* ═════════════ Estudio de luz ═════════════ */
function studioEnvironment(renderer) {
    const env = new T.Scene();
    env.add(new T.Mesh(new T.BoxGeometry(20, 20, 20), new T.MeshBasicMaterial({ color: 0x8a8a88, side: T.BackSide })));
    const panel = (w, h, pos, k) => {
        const m = new T.Mesh(
            new T.PlaneGeometry(w, h),
            new T.MeshBasicMaterial({ color: new T.Color(k, k, k), side: T.DoubleSide })
        );
        m.position.copy(pos);
        m.lookAt(0, 0, 0);
        env.add(m);
    };
    panel(13, 6, new T.Vector3(-4, 8, 2), 3.2);
    panel(3, 8, new T.Vector3(9, 3, -2), 0.9);
    panel(8, 2, new T.Vector3(0, 4, 9), 1.1);
    panel(10, 3, new T.Vector3(-1, 5, -8), 1.8);
    const pmrem = new T.PMREMGenerator(renderer);
    const tex = pmrem.fromScene(env, 0.03).texture;
    pmrem.dispose();
    return tex;
}

/* ═════════════ Materiales ═════════════ */
function materials() {
    const grooves = grooveMaps(TEX);
    return {
        alu: new T.MeshStandardMaterial({ color: 0xdedede, metalness: 1, roughness: 0.3 }),
        plate: new T.MeshStandardMaterial({
            color: 0xc8c6bf,
            metalness: 0.85,
            roughness: 0.42,
            normalMap: noiseNormal(512, 30, 3, 2),
            normalScale: new T.Vector2(0.15, 0.15),
        }),
        body: new T.MeshStandardMaterial({ color: 0x141414, metalness: 0.1, roughness: 0.6 }),
        brushed: new T.MeshStandardMaterial({ color: 0xd6d6d3, metalness: 1, roughness: 0.22 }),
        chrome: new T.MeshStandardMaterial({ color: 0xf4f4f2, metalness: 1, roughness: 0.1 }),
        blackGloss: new T.MeshPhysicalMaterial({
            color: 0x101010,
            metalness: 0,
            roughness: 0.45,
            clearcoat: 0.35,
            clearcoatRoughness: 0.3,
        }),
        rubberBlack: new T.MeshStandardMaterial({ color: 0x0e0e0e, metalness: 0, roughness: 0.85 }),
        cartridge: new T.MeshStandardMaterial({ color: 0x141414, metalness: 0.1, roughness: 0.45 }),
        cartridgeRed: new T.MeshStandardMaterial({ color: 0xa01616, metalness: 0.1, roughness: 0.4 }),
        felt: new T.MeshStandardMaterial({
            color: 0x1a1a1a,
            metalness: 0,
            roughness: 1,
            envMapIntensity: 0.2,
            normalMap: noiseNormal(512, 38, 6),
            normalScale: new T.Vector2(0.6, 0.6),
        }),
        vinyl: new T.MeshPhysicalMaterial({
            color: 0x0a0a0a,
            metalness: 0,
            roughness: 0.34,
            roughnessMap: grooves.rough,
            normalMap: grooves.normal,
            normalScale: new T.Vector2(0.22, 0.22),
            anisotropy: 0.4,
            anisotropyMap: grooves.aniso,
            clearcoat: 0.3,
            clearcoatRoughness: 0.15,
        }),
        vinylEdge: new T.MeshPhysicalMaterial({
            color: 0x080808,
            roughness: 0.25,
            clearcoat: 0.6,
            clearcoatRoughness: 0.1,
        }),
        decal: new T.MeshStandardMaterial({
            map: plateDecal(),
            transparent: true,
            roughness: 0.5,
            metalness: 0,
            depthWrite: false,
        }),
        lamp: new T.MeshStandardMaterial({
            color: 0xffffff,
            emissive: 0xfff2d0,
            emissiveIntensity: 0.6,
            roughness: 0.3,
        }),
        shadow: new T.MeshBasicMaterial({ map: contactShadow(), transparent: true, depthWrite: false, opacity: 0.55 }),
    };
}
const labelMaterial = () =>
    new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0, envMapIntensity: 0.15 });

/* ═════════════ Piezas ═════════════ */
function roundedRect(w, d, r) {
    const s = new T.Shape(),
        x = -w / 2,
        y = -d / 2;
    s.moveTo(x + r, y);
    s.lineTo(x + w - r, y);
    s.quadraticCurveTo(x + w, y, x + w, y + r);
    s.lineTo(x + w, y + d - r);
    s.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
    s.lineTo(x + r, y + d);
    s.quadraticCurveTo(x, y + d, x, y + d - r);
    s.lineTo(x, y + r);
    s.quadraticCurveTo(x, y, x + r, y);
    return s;
}
function slab(w, d, h, r, bevel, mat) {
    const geo = new T.ExtrudeGeometry(roundedRect(w, d, r), {
        depth: h - bevel * 2,
        bevelEnabled: true,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: 3,
        curveSegments: 10,
    });
    geo.rotateX(-Math.PI / 2); // la extrusión pasa a ser altura (y)
    geo.translate(0, bevel, 0);
    const m = new T.Mesh(geo, mat);
    m.castShadow = m.receiveShadow = true;
    return m;
}
const mesh = (geo, mat, x = 0, y = 0, z = 0) => {
    const m = new T.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    return m;
};

function buildPlinth(mat) {
    const g = new T.Group();
    const top = PLINTH.top,
        { w, d, cx, cz } = PLINTH;
    // Cuerpo negro y placa plateada
    const body = slab(w, d, PLINTH.body, PLINTH.radius, 0.02, mat.body);
    body.position.set(cx, top - PLINTH.plate - PLINTH.body, cz);
    const plate = slab(w, d, PLINTH.plate, PLINTH.radius, 0.008, mat.plate);
    plate.position.set(cx, top - PLINTH.plate, cz);
    // Serigrafía
    const decal = new T.Mesh(new T.PlaneGeometry(w, d), mat.decal);
    decal.rotation.x = -Math.PI / 2;
    decal.position.set(cx, top + 0.0015, cz);
    decal.receiveShadow = true;
    g.add(body, plate, decal);

    // Patas
    const footGeo = new T.CylinderGeometry(0.17, 0.18, 0.12, 40);
    [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
    ].forEach(([sx, sz]) => {
        g.add(
            mesh(
                footGeo,
                mat.rubberBlack,
                cx + sx * (w / 2 - 0.32),
                top - PLINTH.plate - PLINTH.body - 0.04,
                cz + sz * (d / 2 - 0.3)
            )
        );
    });

    // Start · stop y 33 / 45
    const start = slab(0.3, 0.2, 0.035, 0.015, 0.006, mat.brushed);
    start.position.set(-1.0, top, 0.95);
    g.add(start);
    [-0.8, -0.62].forEach((x) => {
        const b = slab(0.13, 0.05, 0.018, 0.01, 0.004, mat.blackGloss);
        b.position.set(x, top, 1.12);
        g.add(b);
    });
    // Mando de encendido
    g.add(mesh(new T.CylinderGeometry(0.1, 0.105, 0.07, 48), mat.chrome, -1.02, top + 0.035, 0.6));
    g.add(mesh(new T.CylinderGeometry(0.06, 0.06, 0.075, 32), mat.blackGloss, -1.02, top + 0.04, 0.6));
    // Luz de aguja (emergente)
    g.add(mesh(new T.CylinderGeometry(0.028, 0.032, 0.16, 32), mat.chrome, -0.62, top + 0.08, 0.98));
    g.add(mesh(new T.SphereGeometry(0.024, 24, 12), mat.lamp, -0.62, top + 0.165, 0.98));
    // Pitch: ranura, marco y cursor
    g.add(mesh(new T.BoxGeometry(0.22, 0.01, 1.05), mat.brushed, 1.5, top + 0.005, 0.62));
    g.add(mesh(new T.BoxGeometry(0.035, 0.012, 0.95), mat.rubberBlack, 1.5, top + 0.008, 0.62));
    g.add(mesh(new T.BoxGeometry(0.16, 0.06, 0.09), mat.chrome, 1.5, top + 0.04, 0.68));
    // Base del brazo: disco negro antirresonancia, antiskating y palanca
    g.add(mesh(new T.CylinderGeometry(0.32, 0.32, 0.03, 64), mat.rubberBlack, ARM.pivot.x, top + 0.015, ARM.pivot.z));
    g.add(
        mesh(
            new T.CylinderGeometry(0.08, 0.08, 0.05, 40),
            mat.blackGloss,
            ARM.pivot.x + 0.3,
            top + 0.04,
            ARM.pivot.z + 0.28
        )
    );
    g.add(
        mesh(
            new T.CylinderGeometry(0.012, 0.012, 0.14, 12),
            mat.chrome,
            ARM.pivot.x + 0.36,
            top + 0.07,
            ARM.pivot.z + 0.55
        )
    );
    g.add(mesh(new T.BoxGeometry(0.05, 0.02, 0.12), mat.chrome, ARM.pivot.x + 0.36, top + 0.14, ARM.pivot.z + 0.6));
    return g;
}

function buildPlatter(mat) {
    const H = PLATTER.height,
        R = PLATTER.radius;
    const profile = [
        [0, 0],
        [R - 0.03, 0],
        [R - 0.008, -0.004],
        [R, -0.016],
        [R, -H + 0.016],
        [R - 0.008, -H + 0.004],
        [R - 0.03, -H],
        [0, -H],
    ].map(([x, y]) => new T.Vector2(x, y));
    const n = profile.length - 1;
    const platter = new T.Mesh(
        new T.LatheGeometry(profile, 200),
        new T.MeshStandardMaterial({ map: platterTexture(3 / n, 4 / n), metalness: 1, roughness: 0.3 })
    );
    platter.castShadow = platter.receiveShadow = true;
    const felt = mesh(new T.CylinderGeometry(1.0, 1.0, PLATTER.matHeight, 200), mat.felt, 0, PLATTER.matHeight / 2, 0);
    const spindle = mesh(new T.CylinderGeometry(0.016, 0.016, 0.07, 24), mat.chrome, 0, 0.035, 0);
    const g = new T.Group();
    g.add(platter, felt, spindle);
    return g;
}

function buildRecord(mat) {
    const group = new T.Group();
    const label = labelMaterial();
    const disc = new T.Mesh(new T.CylinderGeometry(RECORD.radius, RECORD.radius, RECORD.thickness, 220, 1), [
        mat.vinylEdge,
        mat.vinyl,
        mat.vinyl,
    ]);
    disc.position.y = RECORD.thickness / 2;
    disc.castShadow = disc.receiveShadow = true;
    const bead = new T.Mesh(new T.TorusGeometry(RECORD.radius - 0.006, 0.0085, 12, 220), mat.vinylEdge);
    bead.rotation.x = Math.PI / 2;
    bead.position.y = RECORD.thickness * 0.62;
    const top = new T.Mesh(new T.CircleGeometry(RECORD.labelRadius, 128), label);
    top.rotation.x = -Math.PI / 2;
    top.position.y = RECORD.thickness + 0.0006;
    const bottom = new T.Mesh(new T.CircleGeometry(RECORD.labelRadius, 128), label);
    bottom.rotation.x = Math.PI / 2;
    bottom.position.y = -0.0006;
    const hole = new T.Mesh(new T.CircleGeometry(0.02, 32), new T.MeshBasicMaterial({ color: 0x111111 }));
    hole.rotation.x = -Math.PI / 2;
    hole.position.y = RECORD.thickness + 0.001;
    group.add(disc, bead, top, bottom, hole);
    group.visible = false;
    return { group, label, phase: "idle", index: -1 };
}

function buildTonearm(mat) {
    const base = new T.Group();
    base.position.set(ARM.pivot.x, PLINTH.top, ARM.pivot.z);

    const column = mesh(new T.CylinderGeometry(0.17, 0.18, 0.12, 64), mat.blackGloss, 0, 0.06, 0);
    const ring = mesh(new T.CylinderGeometry(0.14, 0.14, 0.014, 64), mat.alu, 0, 0.125, 0);
    const post = mesh(new T.CylinderGeometry(0.05, 0.055, 0.07, 32), mat.chrome, 0, 0.165, 0);
    base.add(column, ring, post);

    const yaw = new T.Group(),
        lift = new T.Group();
    yaw.add(lift);
    base.add(yaw);

    const gimbal = new T.Mesh(new T.TorusGeometry(0.055, 0.012, 16, 48), mat.chrome);
    gimbal.rotation.y = Math.PI / 2;
    lift.add(gimbal, new T.Mesh(new T.SphereGeometry(0.035, 32, 16), mat.chrome));

    // Tubo en J
    const path = new T.CatmullRomCurve3([
        new T.Vector3(0, 0, -0.12),
        new T.Vector3(0, 0, 0.5),
        new T.Vector3(0, 0, 0.98),
        new T.Vector3(-0.05, 0, 1.2),
        new T.Vector3(-0.16, 0, 1.36),
    ]);
    lift.add(new T.Mesh(new T.TubeGeometry(path, 200, 0.021, 24, false), mat.chrome));

    // Contrapeso con estrías
    const weight = new T.Mesh(new T.CylinderGeometry(0.07, 0.07, 0.17, 48), mat.blackGloss);
    weight.rotation.x = Math.PI / 2;
    weight.position.z = -0.27;
    lift.add(weight);
    [-0.2, -0.235, -0.27, -0.305, -0.34].forEach((z) => {
        const r = new T.Mesh(new T.TorusGeometry(0.071, 0.003, 8, 48), mat.chrome);
        r.position.z = z;
        lift.add(r);
    });

    // Cabezal con levantador, cápsula roja y aguja
    const head = new T.Group();
    head.position.copy(path.getPoint(1));
    const tan = path.getTangent(1);
    head.rotation.y = Math.atan2(tan.x, tan.z);
    head.scale.setScalar(1.4);
    lift.add(head);
    const collar = new T.Mesh(new T.CylinderGeometry(0.024, 0.024, 0.05, 24), mat.chrome);
    collar.rotation.x = Math.PI / 2;
    collar.position.z = 0.015;
    const plate = mesh(new T.BoxGeometry(0.09, 0.01, 0.17), mat.blackGloss, 0, -0.012, 0.11);
    const finger = new T.Mesh(new T.CylinderGeometry(0.006, 0.006, 0.09, 12), mat.blackGloss);
    finger.rotation.z = Math.PI / 2 - 0.25;
    finger.position.set(0.085, -0.004, 0.14);
    const cart = mesh(new T.BoxGeometry(0.056, 0.05, 0.088), mat.cartridgeRed, 0, -0.042, 0.115);
    const cartTop = mesh(new T.BoxGeometry(0.057, 0.012, 0.089), mat.cartridge, 0, -0.022, 0.115);
    const stylus = new T.Mesh(new T.ConeGeometry(0.005, 0.03, 12), mat.chrome);
    stylus.rotation.x = Math.PI;
    stylus.position.set(0, -0.082, 0.145);
    head.add(collar, plate, finger, cart, cartTop, stylus);
    lift.traverse((o) => {
        if (o.isMesh) o.castShadow = true;
    });

    head.updateMatrix();
    const tipLocal = new T.Vector3(0, -0.097, 0.145).applyMatrix4(head.matrix);
    yaw.position.y = RECORD_TOP + 0.002 - tipLocal.y - PLINTH.top;

    // Reposo del brazo bajo el tubo
    const restZ = 0.82,
        tubeY = yaw.position.y - 0.021;
    base.add(mesh(new T.CylinderGeometry(0.014, 0.014, tubeY, 12), mat.chrome, 0.07, tubeY / 2, restZ));
    base.add(mesh(new T.BoxGeometry(0.07, 0.025, 0.05), mat.blackGloss, 0.035, tubeY, restZ));

    return { base, yaw, lift, tipLocal };
}

/* ═════════════ Escena ═════════════ */
const s = {
    ready: false,
    slot: null,
    renderer: null,
    scene: null,
    camera: null,
    mat: null,
    spinner: null,
    arm: null,
    records: [],
    labels: [],
    yawStart: 0,
    yawEnd: 0,
    spin: 0,
    angle: 0,
    yaw: 0,
    lift: 0,
    onPlatter: null,
    startAt: 0,
    needle: null,
    w: 0,
    h: 0,
    sleeveRect: (i) =>
        document.querySelector(`.sleeve[data-index="${i}"] .sleeve__cover`)?.getBoundingClientRect() || null,
};

function solveYaw(R) {
    const tipDist = (a) => {
        s.arm.yaw.rotation.y = a;
        s.arm.lift.rotation.x = 0;
        s.arm.base.updateMatrixWorld(true);
        const p = s.arm.tipLocal.clone().applyMatrix4(s.arm.lift.matrixWorld);
        return Math.hypot(p.x, p.z);
    };
    const dir = tipDist(-0.3) < tipDist(0.3) ? -1 : 1;
    let lo = 0,
        hi = 1.4;
    for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2;
        if (tipDist(mid * dir) > R) lo = mid;
        else hi = mid;
    }
    s.arm.yaw.rotation.y = 0;
    return ((lo + hi) / 2) * dir;
}

/** Lienzo a pantalla completa; la cámara encuadra el tocadiscos en el hueco #deck3d. */
function layout() {
    const vw = window.innerWidth,
        vh = window.innerHeight;
    if (vw !== s.w || vh !== s.h) {
        s.w = vw;
        s.h = vh;
        const heavy = vw * vh * (window.devicePixelRatio || 1) ** 2 > 4.5e6;
        s.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, heavy ? 1.5 : 2));
        s.renderer.setSize(vw, vh, false);
    }
    const r = s.slot.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const cam = s.camera;
    cam.aspect = r.width / r.height;
    const t = Math.tan(T.MathUtils.degToRad(CAMERA.fov / 2));
    const halfW = cam.aspect < 1.4 ? CAMERA.halfW * 1.12 : CAMERA.halfW; // en móvil, algo de aire a los lados
    const dist = Math.max(halfW / (t * cam.aspect), CAMERA.halfH / t);
    const el = T.MathUtils.degToRad(CAMERA.elevation);
    cam.position.set(CAMERA.target.x, CAMERA.target.y + Math.sin(el) * dist, CAMERA.target.z + Math.cos(el) * dist);
    cam.lookAt(CAMERA.target);
    // El encuadre del hueco se extiende a toda la pantalla
    cam.setViewOffset(r.width, r.height, -r.left, -r.top, vw, vh);
    cam.updateProjectionMatrix();
}

/* ─────────── Vuelo del disco ─────────── */
const UP = new T.Vector3(0, 1, 0);
const _v = new T.Vector3(),
    _q = new T.Quaternion(),
    _e = new T.Euler();

/** Pose del disco «dentro» de la funda: de pie mirando a la cámara, del tamaño de la portada. */
function sleevePose(index) {
    const rect = s.sleeveRect(index);
    const cam = s.camera;
    if (!rect) return { pos: new T.Vector3(0, -2, 3), quat: new T.Quaternion() };
    const cx = rect.left + rect.width / 2,
        cy = rect.top + rect.height / 2;
    const ndc = new T.Vector2((cx / s.w) * 2 - 1, -((cy / s.h) * 2 - 1));
    const ray = new T.Raycaster();
    ray.setFromCamera(ndc, cam);
    // Distancia a la que un disco de radio 1 mide lo mismo que la funda en pantalla
    const probe = (d) => {
        const p = ray.ray.at(d, new T.Vector3());
        const right = new T.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
        const a = p.clone().project(cam),
            b = p.clone().add(right).project(cam);
        return (Math.abs(b.x - a.x) * s.w) / 2;
    };
    const want = rect.width * 0.46;
    let d = 6;
    for (let i = 0; i < 3; i++) d *= probe(d) / want;
    const pos = ray.ray.at(d, new T.Vector3());
    const toCam = cam.position.clone().sub(pos).normalize();
    const quat = new T.Quaternion().setFromUnitVectors(UP, toCam);
    return { pos, quat };
}

function bezier(p0, p1, p2, p3, t, out) {
    const u = 1 - t;
    return out
        .set(0, 0, 0)
        .addScaledVector(p0, u * u * u)
        .addScaledVector(p1, 3 * u * u * t)
        .addScaledVector(p2, 3 * u * t * t)
        .addScaledVector(p3, t * t * t);
}

function flyIn(rec, track, index, startDelay) {
    return new Promise(async (resolve) => {
        const token = (rec.token = (rec.token || 0) + 1);
        rec.phase = "waiting";
        rec.index = index;
        rec.track = track;
        const tex = await s.labels[index];
        if (rec.token !== token || rec.phase !== "waiting") return resolve(false); // cancelado por otro clic
        rec.label.map = tex;
        rec.label.needsUpdate = true;
        const from = sleevePose(index);
        const onPlatter = new T.Vector3(0, PLATTER.matHeight, 0);
        rec.path = [from.pos, from.pos.clone().addScaledVector(UP, 0.9), new T.Vector3(0, 1.4, 0.5), onPlatter];
        rec.fromQuat = from.quat;
        rec.t0 = performance.now() + startDelay;
        rec.dur = F.reducedMotion.matches ? 1 : FLIGHT.inMs;
        rec.phase = "in";
        rec.done = resolve;
    });
}

function flyOut(rec, waitArm = false) {
    if (rec.phase === "idle" || rec.phase === "out") return;
    if (rec.phase === "waiting") {
        rec.phase = "idle";
        return;
    }
    const to = sleevePose(rec.index);
    const p = rec.group.position.clone();
    rec.path = [p, p.clone().add(new T.Vector3(0, 1.3, 0.3)), to.pos.clone().addScaledVector(UP, 0.9), to.pos];
    rec.fromQuat = rec.group.quaternion.clone();
    rec.toQuat = to.quat;
    rec.t0 = performance.now();
    rec.waitArm = waitArm;
    rec.dur = F.reducedMotion.matches ? 1 : FLIGHT.outMs;
    rec.phase = "out";
    if (rec.done) {
        rec.done(false);
        rec.done = null;
    }
}

function updateRecord(rec, now) {
    if (rec.phase === "idle" || rec.phase === "waiting") return;
    const g = rec.group;
    if (rec.phase === "on") {
        g.position.set(0, PLATTER.matHeight, 0);
        g.quaternion.setFromEuler(_e.set(0, s.angle + rec.offset, 0));
        return;
    }
    // Salida: no despega hasta que la aguja está fuera del disco
    if (rec.phase === "out" && rec.waitArm) {
        if (Math.abs(s.yaw) > ARM.clearYaw) {
            rec.t0 = now;
            return;
        }
        rec.waitArm = false;
    }
    // Entrada: sale de su funda poco después de que despegue el anterior
    if (rec.phase === "in" && rec.after) {
        const a = rec.after;
        if (a.phase === "out" && (a.waitArm || now < a.t0 + FLIGHT.overlapMs)) {
            rec.t0 = now;
            g.visible = false;
            return;
        }
        rec.after = null;
    }
    const t = clamp01((now - rec.t0) / rec.dur);
    if (t <= 0) {
        if (rec.phase === "in") g.visible = false;
        return;
    } // fuera: espera quieto en el plato
    g.visible = true;
    const e = smoother(t);
    bezier(rec.path[0], rec.path[1], rec.path[2], rec.path[3], e, g.position);
    if (rec.phase === "in") {
        // Gira de «de pie» a plano; al final ya va alineado con el plato
        _q.setFromEuler(_e.set(0, s.angle, 0));
        g.quaternion.slerpQuaternions(rec.fromQuat, _q, smooth(clamp01(t * 1.15)));
        if (t >= 1) {
            rec.phase = "on";
            rec.offset = 0;
            if (rec.done) {
                rec.done(true);
                rec.done = null;
            }
        }
    } else {
        g.quaternion.slerpQuaternions(rec.fromQuat, rec.toQuat, smooth(t));
        if (t >= 1) {
            rec.phase = "idle";
            g.visible = false;
        }
    }
}

/* ─────────── Bucle ─────────── */
function animate(now) {
    const dt = Math.min(0.25, (now - (s.last || now)) / 1000);
    s.last = now;
    frameK = dt * 60;
    const reduced = F.reducedMotion.matches;
    layout();

    const rec = s.onPlatter;
    const landed = !!(rec && rec.phase === "on");
    if (F.player.playing) s.startAt = 0;
    const waiting = s.startAt && (s.needle || now - s.startAt < START_GRACE);
    const running = !!(landed && rec.track.lanzada && (F.player.playing || waiting));

    // Plato: par alto, como un plato de tracción directa
    s.spin = approach(s.spin, running ? OMEGA : 0, reduced ? 1 : 0.07);
    s.angle -= s.spin * dt;
    s.spinner.rotation.y = s.angle;

    // Brazo: levantar → viajar → bajar; mientras suena, avanza hacia el centro
    const dur = F.player.duration();
    const progress = F.player.playing && dur ? Math.min(1, F.player.position() / dur) : 0;
    const target = running ? s.yawStart + (s.yawEnd - s.yawStart) * progress : 0;
    const far = Math.abs(target - s.yaw) > 0.015;
    const wantLift = (running && far) || (!running && Math.abs(s.yaw) > 0.01) ? ARM.liftAngle : 0;
    s.lift = reduced ? wantLift : approach(s.lift, wantLift, ARM.liftSpeed);
    const lifted = s.lift > ARM.liftAngle * 0.8;
    if (reduced) s.yaw = target;
    else if (lifted || !far) s.yaw = approach(s.yaw, target, !far ? 0.25 : running ? ARM.yawSpeed : ARM.returnSpeed);
    s.arm.yaw.rotation.y = s.yaw;
    s.arm.lift.rotation.x = -s.lift;

    if (s.needle && running && !far && s.lift < 0.004) {
        const cb = s.needle;
        s.needle = null;
        cb();
    }

    s.records.forEach((r) => updateRecord(r, now));
    s.renderer.render(s.scene, s.camera);
    requestAnimationFrame(animate);
}

function preloadLabels() {
    CONFIG.canciones.forEach((track, i) => {
        s.labels[i] = labelCanvas(track, i).then((c) => {
            const tex = labelTexture(c);
            s.renderer.initTexture(tex);
            return tex;
        });
    });
}

function init(slot) {
    let renderer;
    try {
        renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    } catch (e) {
        return false;
    }
    if (!renderer.getContext()) return false;

    renderer.toneMapping = T.NeutralToneMapping;
    renderer.toneMappingExposure = 1;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.VSMShadowMap;
    renderer.domElement.className = "scene3d";
    renderer.domElement.setAttribute("aria-hidden", "true");
    document.body.appendChild(renderer.domElement);

    const scene = new T.Scene();
    scene.environment = studioEnvironment(renderer);
    scene.environmentIntensity = 0.9;
    const camera = new T.PerspectiveCamera(CAMERA.fov, 1, 0.1, 80);

    const key = new T.DirectionalLight(0xffffff, 2.6);
    key.position.set(-2.2, 5.5, 1.6);
    key.target.position.copy(CAMERA.target);
    key.castShadow = true;
    key.shadow.mapSize.set(SMALL ? 1024 : 2048, SMALL ? 1024 : 2048);
    Object.assign(key.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 1, far: 14 });
    key.shadow.bias = -0.0006;
    key.shadow.radius = 9;
    key.shadow.blurSamples = 20;
    const rim = new T.DirectionalLight(0xffffff, 0.7);
    rim.position.set(-1.2, 3.2, -3.2);
    scene.add(key, key.target, rim, new T.HemisphereLight(0xffffff, 0xd8d6cf, 0.9));

    const mat = materials();
    const floorY = PLINTH.top - PLINTH.plate - PLINTH.body - 0.1;
    const floor = new T.Mesh(new T.PlaneGeometry(14, 14), new T.ShadowMaterial({ opacity: 0.16 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = floorY;
    floor.receiveShadow = true;
    const ao = new T.Mesh(new T.PlaneGeometry(PLINTH.w * 1.35, PLINTH.d * 1.45), mat.shadow);
    ao.rotation.x = -Math.PI / 2;
    ao.position.set(PLINTH.cx, floorY + 0.001, PLINTH.cz);
    scene.add(floor, ao, buildPlinth(mat));

    const spinner = new T.Group();
    spinner.add(buildPlatter(mat));
    scene.add(spinner);

    Object.assign(s, { slot, renderer, scene, camera, mat, spinner });
    s.records = [buildRecord(mat), buildRecord(mat), buildRecord(mat)];
    s.records.forEach((r) => scene.add(r.group));
    s.arm = buildTonearm(mat);
    scene.add(s.arm.base);
    s.yawStart = solveYaw(ARM.startRadius);
    s.yawEnd = solveYaw(ARM.endRadius);

    layout();
    preloadLabels();
    s.ready = true;
    requestAnimationFrame(animate);
    return true;
}

/* ═════════════ API pública ═════════════ */
F.turntable3d = {
    get ready() {
        return s.ready;
    },

    /** Cambia el disco: el que hay vuelve a su funda y el nuevo se posa.
         Resuelve true al aterrizar (false si se eligió otro por el camino). */
    swap(track, index) {
        if (!s.ready) return Promise.resolve(false);
        const old = s.onPlatter;
        const needleDown = old && old.phase === "on" && s.lift < ARM.liftAngle * 0.5 && Math.abs(s.yaw) > 0.05;
        // Todo lo que esté en el plato o llegando vuelve a su funda
        // (si la aguja estaba en el disco, este espera a que el brazo se aparte)
        s.records.forEach((r) => flyOut(r, r === old && needleDown));
        s.onPlatter = null;
        s.startAt = 0;
        s.needle = null;

        const rec = s.records.find((r) => r.phase === "idle") || s.records[0];
        s.onPlatter = rec;
        // El nuevo sale de su funda cuando el viejo ya ha despegado
        rec.after = old && old.phase === "out" ? old : null;
        return flyIn(rec, track, index, 0).then((ok) => {
            if (ok && s.onPlatter === rec && track.lanzada) s.startAt = performance.now();
            return ok && s.onPlatter === rec;
        });
    },

    /** cb se llama cuando la aguja toca el disco. */
    onNeedleDown(cb) {
        s.needle = cb;
    },
};

/* ═════════════ Arranque ═════════════ */
const slot = document.getElementById("deck3d");
if (slot && init(slot)) document.body.classList.add("is-3d");
