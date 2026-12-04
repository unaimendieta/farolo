# FAROLO · web

Web de una sola página: un tocadiscos en el centro y las canciones como fundas de disco.

## Estructura

```
index.html        estructura de la página (no hace falta tocarlo)
css/styles.css    estilos, ordenados por secciones
js/config.js      ← CONTENIDO: canciones, portadas, fechas, enlaces y redes
js/utils.js       utilidades (fechas, enlaces de Spotify, portadas)
js/player.js      reproductor: mp3, Spotify o maqueta de prueba
js/particles.js   partículas del fondo
js/turntable3d.js tocadiscos en 3D (plato, vinilo con surcos, brazo cromado)
js/vendor/        librería 3D (Three.js). No tocar.
js/app.js         une todo: fundas, animación del disco, controles
portadas/         aquí van las imágenes de las portadas
audio/            aquí van los .mp3 (opcional)
```

## Cambiar contenido

Todo se edita en `js/config.js`:

- **Portada:** pon la imagen en `portadas/` y escribe la ruta, por ejemplo `portada: 'portadas/agarrao.jpg'`.
- **Spotify:** en la app, abre la canción y ve a *Compartir* > *Copiar enlace*. Pega ese enlace en `spotify`.
- **Sacar una canción nueva:** cambia `lanzada: false` por `true` y rellena el título, la portada y el enlace.
- **Próximo lanzamiento:** pon `fecha: 'AAAA-MM-DD'` y el enlace de pre-save en `presave`.
- Cuando todo sea real, pon `ejemplo: false`.

## Cómo suena

| Opción | Volumen y línea de tiempo | Suma escuchas en Spotify |
|---|---|---|
| `audio` (mp3 propio) | Sí, completos | No |
| `spotify` (enlace) | Línea de tiempo sí, volumen no | Sí, si el oyente tiene la sesión de Spotify abierta |

Si una canción tiene las dos, se usa el mp3. Si no tiene ninguna, suena una maqueta de prueba.

## Ver la web en tu ordenador

Por seguridad, los navegadores no dejan usar imágenes en 3D si abres `index.html` con doble clic (`file://`).
En ese caso el disco 3D muestra colores de ejemplo en vez de la portada.
Para verla bien, ábrela con un servidor local. En VS Code: extensión **Live Server** → botón *Go Live*.
Publicada en internet funciona sin hacer nada.

Si el navegador no tiene 3D (WebGL), la web usa automáticamente el tocadiscos en 2D.

## Publicar

Arrastra la carpeta entera a https://app.netlify.com/drop. Es gratis y te da un enlace al momento.
