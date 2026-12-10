# OBS Ads

[![CI](https://github.com/TU-USUARIO/obs-ads/actions/workflows/ci.yml/badge.svg)](https://github.com/TU-USUARIO/obs-ads/actions/workflows/ci.yml)
![Node](https://img.shields.io/badge/node-%E2%89%A520-339933?logo=node.js&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-blue)

**Control de publicidad en imágenes para OBS Studio.** Sube banners, ubícalos con precisión sobre un lienzo 1920×1080 y haz que salgan al aire en ciclo (o manualmente) con animaciones de entrada y salida. Un panel web los controla; OBS los muestra con una Fuente de Navegador transparente.

## Características

- **Ciclo automático** con tiempo "al aire" y "espera" globales, y duración propia por publicidad.
- **El servidor lleva el reloj**: el ciclo sigue aunque cierres el panel o la pestaña pierda foco.
- **Editor 1:1**: arrastra y redimensiona sobre un lienzo real de 1920×1080 (candado de proporción, Shift para invertirlo), con campos numéricos y alineaciones rápidas.
- **Control en vivo**: PLAY *desde la publicidad elegida*, PAUSA (saca el banner del aire), DETENER y **Al aire** manual por publicidad.
- **5 efectos**: fundido, deslizar desde abajo, expandir desde una línea, cortina y rebote.
- **Organización**: reordenar, activar/desactivar del ciclo y editar sin alterar lo que está al aire.
- **Robusto**: imágenes como archivos (no base64), precarga en el overlay, reconexión automática, guardado atómico con respaldo si `db.json` se daña, aviso si falta un archivo.
- **Seguro por defecto**: panel con clave, overlay de solo lectura, escucha solo en `127.0.0.1`.

## Cómo funciona

```mermaid
flowchart LR
    P["Panel web<br/>(navegador / dock de OBS)"] <-- "WebSocket + REST<br/>(con TOKEN)" --> S["Servidor Node.js<br/>ciclo · estado · archivos"]
    S -- "WebSocket (solo lectura)" --> O["Overlay<br/>/?view=overlay"]
    O --> OBS["OBS Studio<br/>Fuente de Navegador 1920×1080"]
    S --> D[("data/<br/>db.json + uploads/")]
```

Más detalle en [`docs/AI_CONTEXT.md`](docs/AI_CONTEXT.md) (arquitectura, protocolo y decisiones de diseño).

## Inicio rápido

Requisitos: [Node.js](https://nodejs.org) 20 o superior.

**Windows (lo más fácil):** descarga el repositorio y haz doble clic en `iniciar.bat`. La primera vez te pide una clave, crea el `.env`, instala, compila e inicia.

**Cualquier sistema:**

```bash
npm ci
cp .env.example .env     # edita TOKEN
npm run build
npm start
```

Abre `http://localhost:3000`, ingresa tu clave y sube tu primera publicidad.

## Usarlo en OBS

1. En la escena: **+ → Navegador**.
2. URL `http://localhost:3000/?view=overlay` · Ancho `1920` · Alto `1080`. Colócala sobre las demás fuentes.
3. *(Opcional)* Panel dentro de OBS: **Docks → Docks de navegador personalizados** con la URL `http://localhost:3000`.

> Si el overlay no se actualiza tras una actualización del programa: clic derecho en la fuente → *Actualizar caché del navegador*.

## Configuración (`.env`)

| Variable | Por defecto | Descripción |
|---|---|---|
| `TOKEN` | *(obligatoria)* | Clave para entrar al panel y usar la API |
| `PORT` | `3000` | Puerto del servidor |
| `HOST` | `127.0.0.1` | Interfaz de escucha. `0.0.0.0` solo si no usas proxy y entiendes el riesgo |
| `DATA_DIR` | `./data` | Carpeta de datos (`db.json` y `uploads/`) |

Lo que definas en la terminal (`$env:TOKEN="..."`) tiene prioridad sobre el `.env`.

## Uso del panel

| Acción | Cómo |
|---|---|
| Subir | Nombre + imagen (PNG, JPG, WebP, GIF; máx. 25 MB). Las imágenes enormes se reducen solas |
| Editar | Clic en una publicidad de la lista; arrastra o escribe X/Y/Ancho/Alto. No cambia lo que está al aire |
| Partir desde una | Selecciónala y pulsa **PLAY DESDE #n**; la selección se suelta y la secuencia sigue su línea |
| Pausar y seguir | **PAUSA** saca el banner; **CONTINUAR (SIGUIENTE)** sigue con la próxima |
| Probar un efecto | Botón **Al aire** / **Ocultar** de cada publicidad |
| Tiempos y efecto | Bloque superior: *Al aire (s)*, *Espera (s)*, *Efecto de entrada* |

## Desarrollo

```bash
npm start        # servidor
npm run dev      # panel con recarga en caliente (Vite, proxy al servidor)
npm run typecheck
npm test         # pruebas de integración del servidor
```

Estructura:

```
server.js              Servidor: ciclo, WebSocket, API, persistencia
src/App.tsx            Panel, editor 1:1 y overlay (una sola app React)
test/server.test.mjs   Pruebas de integración
docs/                  AI_CONTEXT.md (diseño) y DEPLOYMENT.md (VPS)
iniciar.bat            Arranque en Windows
ecosystem.config.cjs   pm2 (producción)
Caddyfile.example      HTTPS con Caddy
```

Consulta [CONTRIBUTING.md](CONTRIBUTING.md) para colaborar.

## Despliegue en un VPS

Guía paso a paso (Ubuntu, pm2, Caddy con HTTPS automático) en [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## Seguridad

Resumen y modelo de amenazas en [SECURITY.md](SECURITY.md). Nunca subas tu `.env` ni la carpeta `data/` (ya están en `.gitignore`).

## Roadmap

- Control por HTTP para Stream Deck / Companion / vMix (con clave aparte).
- Límite de intentos de clave y comparación en tiempo constante.
- Efecto por publicidad, importar/exportar la lista.

## Licencia

[MIT](LICENSE)
