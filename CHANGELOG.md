# Changelog

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y versionado [SemVer](https://semver.org/lang/es/).

## [1.0.0] - 2026-12-10

Primera versión pública.

### Añadido
- Servidor Node.js (Express + WebSocket) que ejecuta el ciclo de publicidades; no depende de que el panel esté abierto.
- Panel de control web y overlay transparente 1920×1080 (`?view=overlay`) para Fuente de Navegador de OBS.
- Editor de posición con lienzo 1:1 escalado, arrastre, redimensión, candado de proporción y botones de alineación.
- Cinco efectos de entrada/salida: fundido, deslizar, expandir, cortina y rebote.
- PLAY desde la publicidad elegida, PAUSA que saca el banner del aire, DETENER, y "Al aire" manual por publicidad.
- Reordenar, activar/desactivar y duración propia por publicidad.
- Subida de imágenes como archivos (sin base64) con optimización condicional en el navegador.
- Persistencia en `data/db.json` con guardado atómico, copia automática si el archivo está dañado y guardado al apagar.
- Precarga de imágenes en el overlay y animación solo cuando la imagen está cargada.
- Reconexión automática (máx. 5 s), avisos flotantes y aviso de versiones distintas entre panel y servidor.
- Acceso al panel con clave (`TOKEN`); overlay de solo lectura.
- Pruebas de integración (`npm test`), CI en GitHub Actions y guía de despliegue en VPS con HTTPS.
