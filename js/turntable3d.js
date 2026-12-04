/* Farolo · tocadiscos en 3D (Three.js, módulo)
   ─────────────────────────────────────────────────────────────────────
   Tocadiscos de DJ completo: chasis plateado sobre base negra, plato con
   puntos estroboscópicos, start·stop, 33/45, pitch, luz de aguja y brazo
   con base, palanca y reposo.

   El lienzo 3D es el fondo de la página (pantalla completa, sin capturar
   clics) y encuadra el tocadiscos en el hueco #deck3d. El disco es un objeto
   3D desde que sale de detrás de su funda hasta que se posa en el plato.

   Realismo: entorno de estudio (RoomEnvironment), una luz suave con sombras,
   oclusión ambiental en tiempo real (GTAO), aluminio cepillado anisotrópico,
   plato torneado y mandos moleteados.

   Secuencia al elegir un disco:
     1. Si hay uno sonando, la aguja se levanta y vuelve al reposo.
     2. El disco viejo vuela de vuelta a su funda; el nuevo sale de la suya.
     3. El nuevo se posa, el plato arranca, la aguja baja → empieza la música.

   Unidades: el vinilo mide 1 de radio (15 cm). Origen en el eje del plato;
   y hacia arriba, z hacia la cámara.                                    */
import * as T from "three";
import { RoomEnvironment } from "./vendor/addons/environments/RoomEnvironment.js";
import { EffectComposer } from "./vendor/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "./vendor/addons/postprocessing/RenderPass.js";
import { GTAOPass } from "./vendor/addons/postprocessing/GTAOPass.js";
import { OutputPass } from "./vendor/addons/postprocessing/OutputPass.js";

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
const PAGE_BG = "#f7f6f2";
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

/** Aluminio cepillado: rugosidad con rayas finas en una dirección. */
function brushedRoughness(base = 110, spread = 40) {
    const c = makeCanvas(1024),
        g = c.getContext("2d");
    g.fillStyle = `rgb(${base},${base},${base})`;
    g.fillRect(0, 0, 1024, 1024);
    for (let y = 0; y < 1024; y++) {
        const v = base + rand(-spread, spread);
        g.fillStyle = `rgba(${v},${v},${v},${rand(0.25, 0.8)})`;
        g.fillRect(0, y, 1024, rand(0.5, 1.5));
    }
    const t = new T.CanvasTexture(c);
    t.wrapS = t.wrapT = T.RepeatWrapping;
    return t;
}

/** Moleteado: estrías verticales en el lateral de mandos y contrapeso. */
function knurlNormal(count) {
    const c = makeCanvas(1024, 16),
        g = c.getContext("2d");
    const step = 1024 / count;
    for (let x = 0; x < 1024; x++) {
        const ph = (x % step) / step; // 0..1 dentro de cada estría
        const nx = Math.sin(ph * Math.PI * 2) * 0.6;
        const v = Math.round(128 + nx * 127);
        g.fillStyle = `rgb(${v},128,255)`;
        g.fillRect(x, 0, 1, 16);
    }
    const t = new T.CanvasTexture(c);
    t.wrapS = T.RepeatWrapping;
    return t;
}

/** Cara superior de un dial con marcas y números. */
function dialFace(label, marks = 6) {
    const c = makeCanvas(512),
        g = c.getContext("2d");
    g.fillStyle = "#121212";
    g.fillRect(0, 0, 512, 512);
    g.strokeStyle = "#d8d6cf";
    g.fillStyle = "#d8d6cf";
    g.lineWidth = 6;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = "600 46px Helvetica, Arial, sans-serif";
    for (let i = 0; i <= marks; i++) {
        const a = -Math.PI * 0.75 + i * ((Math.PI * 1.5) / marks);
        const x = 256 + Math.cos(a) * 200,
            y = 256 + Math.sin(a) * 200;
        g.beginPath();
        g.moveTo(256 + Math.cos(a) * 225, 256 + Math.sin(a) * 225);
        g.lineTo(256 + Math.cos(a) * 245, 256 + Math.sin(a) * 245);
        g.stroke();
        g.fillText(String(i), x - Math.cos(a) * 40, y - Math.sin(a) * 40);
    }
    if (label) {
        g.font = "500 34px Helvetica, Arial, sans-serif";
        g.fillText(label, 256, 300);
    }
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    t.anisotropy = 8;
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
    // Marca: el logo de Farolo serigrafiado (zona delantera, entre el plato y el pitch)
    g.font = `400 ${0.045 * px}px Helvetica, Arial, sans-serif`;
    g.fillText("Direct Drive Turntable System", X(0.48), Z(1.13));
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
    loadImage("img/logo.png").then((img) => {
        if (img) {
            const h = 0.15 * px,
                w = (h * img.width) / img.height;
            g.drawImage(img, X(0.48), Z(1.0) - h / 2, w, h);
        } else {
            g.font = `italic 700 ${0.1 * px}px Georgia, serif`;
            g.fillText(CONFIG.artista, X(0.48), Z(1.0));
        }
        t.needsUpdate = true;
    });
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
    const pmrem = new T.PMREMGenerator(renderer);
    const tex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    return tex;
}

/* ═════════════ Materiales ═════════════ */
function materials() {
    const grooves = grooveMaps(TEX);
    const brushed = brushedRoughness();
    const knurl48 = knurlNormal(48),
        knurl90 = knurlNormal(90);
    return {
        // Placa: aluminio cepillado en horizontal (anisotropía a lo largo de x)
        plate: new T.MeshPhysicalMaterial({
            color: 0xd4d2cb,
            metalness: 1,
            roughness: 0.4,
            roughnessMap: brushed,
            anisotropy: 0.75,
            anisotropyRotation: 0,
            envMapIntensity: 1,
        }),
        body: new T.MeshPhysicalMaterial({
            color: 0x111111,
            metalness: 0,
            roughness: 0.62,
            clearcoat: 0.15,
            clearcoatRoughness: 0.5,
        }),
        alu: new T.MeshPhysicalMaterial({ color: 0xc9c9c5, metalness: 1, roughness: 0.3, anisotropy: 0.6 }),
        brushed: new T.MeshPhysicalMaterial({
            color: 0xc4c3be,
            metalness: 1,
            roughness: 0.32,
            roughnessMap: brushed,
            anisotropy: 0.6,
        }),
        chrome: new T.MeshStandardMaterial({ color: 0xe8e8e6, metalness: 1, roughness: 0.07 }),
        knurled: new T.MeshStandardMaterial({
            color: 0xd2d2ce,
            metalness: 1,
            roughness: 0.28,
            normalMap: knurl48,
            normalScale: new T.Vector2(1, 1),
        }),
        knurledFine: new T.MeshStandardMaterial({
            color: 0x1a1a1a,
            metalness: 0.3,
            roughness: 0.45,
            normalMap: knurl90,
            normalScale: new T.Vector2(0.8, 0.8),
        }),
        blackGloss: new T.MeshPhysicalMaterial({
            color: 0x0f0f0f,
            metalness: 0,
            roughness: 0.4,
            clearcoat: 0.5,
            clearcoatRoughness: 0.25,
        }),
        rubberBlack: new T.MeshStandardMaterial({ color: 0x101010, metalness: 0, roughness: 0.9 }),
        cartridge: new T.MeshStandardMaterial({ color: 0x141414, metalness: 0.1, roughness: 0.45 }),
        cartridgeRed: new T.MeshPhysicalMaterial({ color: 0x9a1212, metalness: 0, roughness: 0.35, clearcoat: 0.6 }),
        felt: new T.MeshStandardMaterial({
            color: 0x1c1c1c,
            metalness: 0,
            roughness: 1,
            envMapIntensity: 0.15,
            normalMap: noiseNormal(512, 38, 6),
            normalScale: new T.Vector2(0.7, 0.7),
        }),
        vinyl: new T.MeshPhysicalMaterial({
            color: 0x090909,
            metalness: 0,
            roughness: 0.32,
            roughnessMap: grooves.rough,
            normalMap: grooves.normal,
            normalScale: new T.Vector2(0.22, 0.22),
            anisotropy: 0.45,
            anisotropyMap: grooves.aniso,
            clearcoat: 0.4,
            clearcoatRoughness: 0.12,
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
            roughness: 0.55,
            metalness: 0,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -2,
        }),
        antiskate: new T.MeshStandardMaterial({ map: dialFace("", 7), roughness: 0.5 }),
        heightRing: new T.MeshStandardMaterial({ map: dialFace("", 6), roughness: 0.5 }),
        lamp: new T.MeshStandardMaterial({
            color: 0xffffff,
            emissive: 0xfff2d0,
            emissiveIntensity: 0.5,
            roughness: 0.3,
        }),
        led: new T.MeshStandardMaterial({ color: 0x330000, emissive: 0xff2a1a, emissiveIntensity: 0, roughness: 0.4 }),
        shadow: new T.MeshBasicMaterial({ map: contactShadow(), transparent: true, depthWrite: false, opacity: 0.5 }),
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
    const back = cz - d / 2,
        front = cz + d / 2;

    // Cuerpo negro, placa de aluminio cepillado y serigrafía
    const body = slab(w, d, PLINTH.body, PLINTH.radius, 0.025, mat.body);
    body.position.set(cx, top - PLINTH.plate - PLINTH.body, cz);
    const plate = slab(w - 0.01, d - 0.01, PLINTH.plate, PLINTH.radius, 0.008, mat.plate);
    plate.position.set(cx, top - PLINTH.plate, cz);
    const decal = new T.Mesh(new T.PlaneGeometry(w, d), mat.decal);
    decal.rotation.x = -Math.PI / 2;
    decal.position.set(cx, top + 0.0012, cz);
    decal.receiveShadow = true;
    g.add(body, plate, decal);

    // Patas de goma estriada
    const footGeo = new T.CylinderGeometry(0.17, 0.18, 0.12, 64);
    [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
    ].forEach(([sx, sz]) => {
        g.add(
            mesh(
                footGeo,
                [mat.knurledFine, mat.rubberBlack, mat.rubberBlack],
                cx + sx * (w / 2 - 0.32),
                top - PLINTH.plate - PLINTH.body - 0.04,
                cz + sz * (d / 2 - 0.3)
            )
        );
    });
    // Bisagras de la tapa, atrás
    [cx - 0.95, cx + 0.95].forEach((x) => {
        const h = slab(0.34, 0.1, 0.12, 0.015, 0.006, mat.blackGloss);
        h.position.set(x, top - 0.11, back - 0.035);
        g.add(h);
    });

    // Start · stop: hueco negro + botón cepillado
    const startBed = slab(0.34, 0.24, 0.012, 0.02, 0.003, mat.rubberBlack);
    startBed.position.set(-1.0, top, 0.95);
    const start = slab(0.3, 0.2, 0.03, 0.015, 0.006, mat.brushed);
    start.position.set(-1.0, top + 0.006, 0.95);
    g.add(startBed, start);
    // 33 / 45 con piloto rojo de velocidad
    [-0.8, -0.62].forEach((x) => {
        const b = slab(0.13, 0.05, 0.018, 0.01, 0.004, mat.blackGloss);
        b.position.set(x, top, 1.12);
        g.add(b);
    });
    g.add(mesh(new T.SphereGeometry(0.012, 16, 8), mat.led, -0.8, top + 0.022, 1.06));
    // Mando de encendido moleteado
    g.add(
        mesh(
            new T.CylinderGeometry(0.1, 0.1, 0.07, 64),
            [mat.knurled, mat.brushed, mat.brushed],
            -1.02,
            top + 0.035,
            0.6
        )
    );
    g.add(mesh(new T.CylinderGeometry(0.055, 0.055, 0.075, 40), mat.blackGloss, -1.02, top + 0.04, 0.6));
    // Luz de aguja
    g.add(mesh(new T.CylinderGeometry(0.028, 0.032, 0.16, 32), mat.chrome, -0.62, top + 0.08, 0.98));
    g.add(mesh(new T.SphereGeometry(0.024, 24, 12), mat.lamp, -0.62, top + 0.165, 0.98));
    // Pitch: marco cepillado, ranura, cursor con estrías y piloto verde
    g.add(mesh(new T.BoxGeometry(0.22, 0.008, 1.05), mat.brushed, 1.5, top + 0.004, 0.62));
    g.add(mesh(new T.BoxGeometry(0.03, 0.01, 0.95), mat.rubberBlack, 1.5, top + 0.006, 0.62));
    const fader = new T.Group();
    fader.position.set(1.5, top, 0.68);
    fader.add(mesh(new T.BoxGeometry(0.17, 0.05, 0.1), mat.blackGloss, 0, 0.03, 0));
    fader.add(mesh(new T.BoxGeometry(0.172, 0.012, 0.02), mat.chrome, 0, 0.056, 0));
    [-0.03, 0.03].forEach((z) => fader.add(mesh(new T.BoxGeometry(0.15, 0.004, 0.008), mat.chrome, 0, 0.057, z)));
    g.add(fader);
    g.add(
        mesh(
            new T.SphereGeometry(0.012, 16, 8),
            new T.MeshStandardMaterial({ color: 0x053005, emissive: 0x2bff4a, emissiveIntensity: 0.6 }),
            1.36,
            top + 0.008,
            0.12
        )
    );
    // Base del brazo: disco de goma, dial antiskating y palanca de subida
    g.add(mesh(new T.CylinderGeometry(0.32, 0.32, 0.03, 64), mat.rubberBlack, ARM.pivot.x, top + 0.015, ARM.pivot.z));
    g.add(
        mesh(
            new T.CylinderGeometry(0.08, 0.08, 0.05, 48),
            [mat.knurledFine, mat.antiskate, mat.blackGloss],
            ARM.pivot.x + 0.3,
            top + 0.04,
            ARM.pivot.z + 0.28
        )
    );
    g.add(
        mesh(
            new T.CylinderGeometry(0.03, 0.03, 0.03, 24),
            mat.blackGloss,
            ARM.pivot.x + 0.36,
            top + 0.015,
            ARM.pivot.z + 0.55
        )
    );
    g.add(
        mesh(
            new T.CylinderGeometry(0.01, 0.01, 0.12, 12),
            mat.chrome,
            ARM.pivot.x + 0.36,
            top + 0.07,
            ARM.pivot.z + 0.55
        )
    );
    g.add(mesh(new T.BoxGeometry(0.04, 0.016, 0.13), mat.chrome, ARM.pivot.x + 0.36, top + 0.135, ARM.pivot.z + 0.61));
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
        new T.MeshPhysicalMaterial({
            map: platterTexture(3 / n, 4 / n),
            metalness: 1,
            roughness: 0.28,
            anisotropy: 0.7,
        })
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

    const column = mesh(
        new T.CylinderGeometry(0.17, 0.18, 0.12, 64),
        [mat.knurledFine, mat.heightRing, mat.blackGloss],
        0,
        0.06,
        0
    );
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

    // Tubo en S, como el de un tocadiscos de DJ
    const path = new T.CatmullRomCurve3(
        [
            new T.Vector3(0, 0, -0.12),
            new T.Vector3(0, 0, 0.3),
            new T.Vector3(0.06, 0, 0.62),
            new T.Vector3(0.03, 0, 0.98),
            new T.Vector3(-0.07, 0, 1.22),
            new T.Vector3(-0.17, 0, 1.36),
        ],
        false,
        "centripetal"
    );
    lift.add(new T.Mesh(new T.TubeGeometry(path, 200, 0.021, 24, false), mat.chrome));

    // Contrapeso con estrías
    const weight = new T.Mesh(new T.CylinderGeometry(0.07, 0.07, 0.17, 64), [mat.knurledFine, mat.chrome, mat.chrome]);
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
    composer: null,
    gtao: null,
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

/** El lienzo cubre toda la página (no la pantalla) y hace scroll con ella de forma
       nativa: el tocadiscos nunca se desfasa al hacer scroll, ni con la barra del móvil.
       La cámara encuadra el tocadiscos en el hueco #deck3d. */
const page = document.querySelector(".page") || document.body;
function layout() {
    const W = document.documentElement.clientWidth;
    const H = Math.ceil(Math.max(page.offsetHeight, page.scrollHeight));
    if (W !== s.w || H !== s.h) {
        s.w = W;
        s.h = H;
        const heavy = W * Math.min(H, window.innerHeight * 1.5) * (window.devicePixelRatio || 1) ** 2 > 4.5e6;
        const pr = Math.min(window.devicePixelRatio || 1, heavy ? 1.5 : 2);
        s.renderer.setPixelRatio(pr);
        s.renderer.setSize(W, H); // también fija el tamaño CSS
        if (s.composer) {
            s.composer.setPixelRatio(pr);
            s.composer.setSize(W, H);
        }
    }
    const r = relRect(s.slot.getBoundingClientRect());
    if (!r.width || !r.height) return;
    const cam = s.camera;
    cam.aspect = r.width / r.height;
    const t = Math.tan(T.MathUtils.degToRad(CAMERA.fov / 2));
    const halfW = cam.aspect < 1.4 ? CAMERA.halfW * 1.12 : CAMERA.halfW; // en móvil, algo de aire a los lados
    const dist = Math.max(halfW / (t * cam.aspect), CAMERA.halfH / t);
    const el = T.MathUtils.degToRad(CAMERA.elevation);
    cam.position.set(CAMERA.target.x, CAMERA.target.y + Math.sin(el) * dist, CAMERA.target.z + Math.cos(el) * dist);
    cam.lookAt(CAMERA.target);
    // El encuadre del hueco se extiende a todo el lienzo
    cam.setViewOffset(r.width, r.height, -r.left, -r.top, s.w, s.h);
    cam.updateProjectionMatrix();
}

/** Rectángulo de pantalla → coordenadas dentro del lienzo. */
function relRect(r) {
    const c = s.renderer.domElement.getBoundingClientRect();
    return { left: r.left - c.left, top: r.top - c.top, width: r.width, height: r.height };
}

/* ─────────── Vuelo del disco ─────────── */
const UP = new T.Vector3(0, 1, 0);
const _v = new T.Vector3(),
    _q = new T.Quaternion(),
    _e = new T.Euler();

/** Pose del disco «dentro» de la funda: de pie mirando a la cámara, del tamaño de la portada. */
function sleevePose(index) {
    const raw = s.sleeveRect(index);
    const rect = raw && relRect(raw);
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
    s.mat.led.emissiveIntensity = running ? 1.4 : 0; // piloto de 33 rpm
    if (s.composer) s.composer.render();
    else s.renderer.render(s.scene, s.camera);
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
        renderer = new T.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    } catch (e) {
        return false;
    }
    if (!renderer.getContext()) return false;

    renderer.toneMapping = T.NeutralToneMapping;
    renderer.toneMappingExposure = 0.92;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.VSMShadowMap;
    renderer.domElement.className = "scene3d";
    renderer.domElement.setAttribute("aria-hidden", "true");
    document.body.appendChild(renderer.domElement);

    const scene = new T.Scene();
    scene.background = new T.Color(PAGE_BG); // el 3D es el fondo de la página
    scene.environment = studioEnvironment(renderer);
    scene.environmentIntensity = 0.75;
    scene.environmentRotation.y = -0.6;
    const camera = new T.PerspectiveCamera(CAMERA.fov, 1, 0.1, 80);

    const key = new T.DirectionalLight(0xfffaf0, 1.5);
    key.position.set(-2.2, 5.5, 1.6);
    key.target.position.copy(CAMERA.target);
    key.castShadow = true;
    key.shadow.mapSize.set(SMALL ? 1024 : 2048, SMALL ? 1024 : 2048);
    Object.assign(key.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 1, far: 14 });
    key.shadow.bias = -0.0006;
    key.shadow.radius = 9;
    key.shadow.blurSamples = 20;
    scene.add(key, key.target, new T.HemisphereLight(0xffffff, 0xd8d6cf, 0.2));

    const mat = materials();
    const floorY = PLINTH.top - PLINTH.plate - PLINTH.body - 0.1;
    const floor = new T.Mesh(new T.PlaneGeometry(14, 14), new T.ShadowMaterial({ opacity: 0.2 }));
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

    // Oclusión ambiental en tiempo real (en móviles se omite por rendimiento)
    if (!SMALL) {
        try {
            const rt = new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, samples: 4 });
            const composer = new EffectComposer(renderer, rt);
            composer.addPass(new RenderPass(scene, camera));
            const gtao = new GTAOPass(scene, camera, 1, 1);
            gtao.output = GTAOPass.OUTPUT.Default;
            gtao.blendIntensity = 1;
            gtao.updateGtaoMaterial({
                radius: 0.22,
                distanceExponent: 1.4,
                thickness: 1,
                scale: 1.25,
                samples: 16,
                distanceFallOff: 1,
                screenSpaceRadius: false,
            });
            gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
            composer.addPass(gtao);
            composer.addPass(new OutputPass());
            s.composer = composer;
            s.gtao = gtao;
            // Con el procesado, el tono se aplica también al fondo: este valor lineal
            // sale exactamente como #f7f6f2 tras el mapeo de tonos (calculado aparte).
            scene.background = new T.Color().setRGB(1.50452, 1.49029, 1.43414, T.LinearSRGBColorSpace);
        } catch (e) {
            s.composer = null;
        }
    }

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
