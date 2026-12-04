/* =====================================================================
   FAROLO · CONFIGURACIÓN
   Este es el único archivo que hace falta tocar para cambiar contenido.
   ---------------------------------------------------------------------
   Cada canción:
     lanzada   true  → se puede escuchar
               false → sale apagada (próximamente)
     titulo    nombre de la canción
     portada   nombre de la imagen de la carpeta portadas/, p. ej. 'agarrao.jpg'
     dur       duración 'm:ss' (se usa si el audio aún no la sabe)
     audio     nombre de un .mp3 de la carpeta audio/, p. ej. 'agarrao.mp3'
               → control total (volumen, línea de tiempo). No suma en Spotify.
     spotify   enlace de la canción (Spotify > Compartir > Copiar enlace)
               → si no hay audio, suena con el reproductor de Spotify.
     fecha     'AAAA-MM-DD' (solo para las no lanzadas)
     presave   enlace de pre-save (solo para las no lanzadas)

   Cuando todo sea real, pon  ejemplo: false
   ===================================================================== */
window.FAROLO_CONFIG = {
    ejemplo: true,
    artista: "FAROLO",

    redes: [
        { nombre: "Spotify", url: "https://open.spotify.com/artist/7buyVWJZPEHr0QaWkOsIr8" },
        { nombre: "Instagram", url: "" },
        { nombre: "TikTok", url: "" },
    ],

    canciones: [
        {
            lanzada: true,
            titulo: "Neii Motiv",
            dur: "4:44",
            portada: "portadas/neii_motiv.jpg",
            audio: "",
            spotify: "https://open.spotify.com/intl-es/track/56vCQKXaDyN408zt1q2NE1?si=e062d0eda45244cf",
        },
        {
            lanzada: true,
            titulo: "Agarrao",
            dur: "3:59",
            portada: "portadas/agarrao.jpg",
            audio: "",
            spotify: "https://open.spotify.com/intl-es/track/270RJMniCFKAYv5MT9AnHf?si=a2f7dbbe6aed4a6d",
        },
        {
            lanzada: false,
            titulo: "75",
            fecha: "2026-12-18",
            presave:
                "https://farolo.lnk.to/75-?fbclid=PAZXh0bgNhZW0CMTEAcGRvZgJzcnRjBmFwcF9pZA85MzY2MTk3NDMzOTI0NTkAAafPsdPiqUe0c2B2jZHEkKABFhUF_CtTkeEUL8hF7lH0JxiSuEsuY9X8_G19Lw_aem_0gkP-8fmI8UY_lvJvmAzOQ",
        },
        { lanzada: false, titulo: "", fecha: "", presave: "" },
        { lanzada: false, titulo: "", fecha: "", presave: "" },
        { lanzada: false, titulo: "", fecha: "", presave: "" },
        { lanzada: false, titulo: "", fecha: "", presave: "" },
        { lanzada: false, titulo: "", fecha: "", presave: "" },
        { lanzada: false, titulo: "", fecha: "", presave: "" },
        { lanzada: false, titulo: "", fecha: "", presave: "" },
    ],
};
