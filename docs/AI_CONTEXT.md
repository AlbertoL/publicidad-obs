# OBS Ads — Documento de contexto para IA

> Este documento describe **qué hace el programa, cómo está diseñado y por qué**, paso a paso, para que otra IA (o una persona) pueda entenderlo, modificarlo o extenderlo sin leer todo el código primero. Describe la versión **1.0.0 (protocolo `VER = 3`)**.

**Cómo usarlo con otra IA:** pégalo completo al inicio de la conversación junto con `server.js` y `src/App.tsx`, y pide el cambio concreto. Respeta la sección 15 (invariantes) y, si cambias el protocolo, sube `VER` en ambos archivos.

---

## 1. Qué es

OBS Ads automatiza la **publicidad en imágenes** (banners) dentro de **OBS Studio**. Tiene tres piezas:

1. **Servidor** (Node.js): guarda las imágenes y la configuración, y **ejecuta el ciclo** de publicidades con su propio reloj.
2. **Panel de control** (web, React): sirve para subir banners, posicionarlos sobre un lienzo 1920×1080, elegir tiempos y efecto, y controlar la emisión (PLAY/PAUSA/DETENER, "Al aire").
3. **Overlay** (la misma app, en `/?view=overlay`): una página 1920×1080 transparente que OBS carga como *Fuente de Navegador* y que **solo muestra** el banner que el servidor indique, con animación.

Caso de uso típico: una transmisión (podcast, evento deportivo, municipalidad) que rota banners de auspiciadores en la parte inferior de la pantalla.

## 2. Stack

| Capa | Tecnología |
|---|---|
| Servidor | Node.js ≥ 20, Express 4, `ws` 8 (ESM, un solo archivo `server.js`) |
| Cliente | React 18 + TypeScript estricto, Tailwind CSS 4, Vite 6, `lucide-react` (iconos) |
| Persistencia | Archivos: `data/db.json` + `data/uploads/` (sin base de datos) |
| Pruebas | `node:test` (integración, levantan el servidor real) |

## 3. Estructura del repositorio

| Ruta | Contenido |
|---|---|
| `server.js` | Todo el backend: estado, reloj, WebSocket, API HTTP, persistencia |
| `src/App.tsx` | Todo el frontend: `useSocket`, `Overlay`, `Editor`, `Panel`, `optimize`, tabla de efectos `FX` |
| `src/main.tsx`, `src/index.css` | Arranque de React; Tailwind + estilo `.editor-box` |
| `test/server.test.mjs` | 11 pruebas de integración |
| `iniciar.bat` | Arranque en Windows (crea `.env`, compila, inicia) |
| `ecosystem.config.cjs`, `Caddyfile.example`, `docs/DEPLOYMENT.md` | Producción en VPS |

## 4. Arquitectura

```
 Panel (admin, con TOKEN) ──WebSocket+REST──►  SERVIDOR  ──WebSocket (solo lectura)──► Overlay ──► OBS
                                                 │
                                          data/db.json + data/uploads/
```

- Hay **una sola fuente de verdad: el servidor**. Panel y overlay son vistas del mismo estado.
- Cada conexión WebSocket tiene un **rol**: con `?token=` correcto = *admin* (recibe `state`, puede enviar comandos); sin token = *overlay* (solo recibe `overlay`); con token incorrecto recibe `{type:'denied'}` y se cierra.
- El servidor **retransmite (`broadcast`) tras cada cambio**: a los admin les envía el estado completo; a los overlay solo lo mínimo para dibujar.

## 5. Modelo de datos

**Publicidad (`Ad`)**

| Campo | Tipo | Descripción |
|---|---|---|
| `id` | string (UUID) | Identificador |
| `title` | string ≤ 80 | Nombre |
| `file` | string | Archivo en `data/uploads/` (`<uuid>.png/jpg/webp/gif`) |
| `nw`, `nh` | number | Tamaño original en píxeles |
| `x`, `y`, `width`, `height` | number | Posición y tamaño en el lienzo 1920×1080 (ancho/alto mín. 30; siempre dentro del lienzo) |
| `enabled` | boolean | `false` = se omite del ciclo (por defecto `true`) |
| `duration` | number (0–600) | Segundos al aire propios; `0` = usa el tiempo global |
| `missing` | boolean | **Solo en el estado enviado**: el archivo no existe en disco |

**Configuración (`cfg`)**: `onAir` (s al aire, ≥1, def. 15), `wait` (s de espera entre banners, ≥0, def. 5), `effect` (`fade|slide|expand|wipe|pop`, def. `fade`).

**Ejecución (`run`)**: `status` (`STOPPED|PLAYING|PAUSED|MANUAL`), `phase` (`SHOWING|WAITING`), `idx` (índice de la publicidad actual), `endsAt` (ms epoch en que termina la fase), `remaining` (ms restantes cuando está en pausa). `run` **no se persiste**: tras reiniciar el servidor queda `STOPPED`.

`db.json` guarda `{ ads, cfg }`.

## 6. Máquina de estados del ciclo

**Qué se ve en el overlay:** hay banner solo si `status` es `PLAYING` o `MANUAL` **y** `phase` es `SHOWING`. En `PAUSED`, `STOPPED` o fase `WAITING` no se muestra nada.

**Reloj (en el servidor):** `arm(ms)` programa un `setTimeout` y fija `endsAt`. Al vencer, `tick()`:
1. Si estaba `SHOWING` → pasa a `WAITING` y espera `cfg.wait` s.
2. Si estaba `WAITING` → busca la **siguiente publicidad activa** (`nextOn`), pasa a `SHOWING` y espera `ad.duration || cfg.onAir` s. Si no hay ninguna activa, vuelve a `STOPPED`.

**Acciones (mensajes del admin):**

| Acción | Efecto |
|---|---|
| `play {id?}` | Si ya está `PLAYING`, ignora. Si `id` existe y (está `STOPPED` o es distinta de la actual) → **parte desde esa** (si está desactivada, desde la siguiente activa). Si no: desde `PAUSED` continúa con la **siguiente** activa; desde `STOPPED` empieza por la primera activa; desde `MANUAL` continúa con la que está al aire. Pasa a `PLAYING/SHOWING` con tiempo completo |
| `pause` | Solo desde `PLAYING`: guarda `remaining`, cancela el reloj, `PAUSED`. **El banner sale del aire** |
| `stop` | Cancela el reloj y vuelve a `STOPPED` (`idx=0`). También **oculta** un banner `MANUAL` |
| `show {id}` | `MANUAL`: muestra esa publicidad sin ciclo ni temporizador, hasta `stop` o `play` |
| `cfg {onAir,wait,effect}` | Actualiza y persiste (valores validados; efecto fuera de la lista se ignora) |
| `layout {id,x,y,width,height,commit?}` | Actualiza posición/tamaño (se redondea y **limita al lienzo**; valores no numéricos se ignoran). Persiste solo si `commit` |
| `move {id,dir}` | Intercambia con la vecina (−1 arriba, +1 abajo); `run.idx` sigue a la publicidad actual |
| `toggle {id}` | Activa/desactiva en el ciclo |
| `duration {id,seconds}` | Duración propia (0 = global) |

## 7. Protocolo WebSocket (`/ws?token=…`)

**Servidor → admin:** `{type:'state', ver, ads:[Ad+missing], cfg, run, now}` (`now` = hora del servidor, para sincronizar la cuenta regresiva).
**Servidor → overlay:** `{type:'overlay', ad: Ad|null, effect, files:[archivo,…]}` (`files` sirve para precargar todas las imágenes).
**Servidor → cualquiera:** `{type:'denied'}` (token incorrecto, luego cierra).
**Admin → servidor:** los mensajes de la tabla anterior (`play`, `pause`, `stop`, `show`, `cfg`, `layout`, `move`, `toggle`, `duration`).
**Salud:** el servidor envía `ping` cada 30 s y termina las conexiones que no responden.
**Versión:** `ver` debe coincidir con `VER` del cliente; si no, el panel muestra una barra roja pidiendo recompilar y reiniciar.

## 8. API HTTP

| Método y ruta | Auth | Descripción |
|---|---|---|
| `POST /api/ads?title=&nw=&nh=` | `x-token` | Cuerpo = bytes de la imagen; `Content-Type` ∈ `image/png|jpeg|webp|gif` (máx. 25 MB). Crea la publicidad **centrada y ajustada** a 1920×1080 sin ampliar. Devuelve el `Ad`. `401` sin clave, `400` formato no soportado |
| `DELETE /api/ads/:id` | `x-token` | Borra registro y archivo (`204`/`404`). Reajusta `run`: si era la que estaba al aire, `STOPPED` |
| `GET /uploads/<archivo>` | pública | Imágenes (caché 30 días, inmutables) |
| `GET /` | pública | Panel/overlay compilados (`dist/`); `index.html` sin caché |

## 9. El overlay, paso a paso

1. Se abre `/?view=overlay` → `App` renderiza `Overlay`, sin interfaz.
2. Inyecta un `<style>` con `!important`: fondo transparente, `margin/padding 0`, `overflow hidden`, tamaño fijo 1920×1080 (evita bordes negros en OBS).
3. Se conecta por WebSocket **sin token** (solo lectura) y reconecta solo.
4. Con cada mensaje `overlay`: **precarga** todas las imágenes de `files` (reintenta 3 veces, 1,5 s; un fallo se "recuerda" 30 s).
5. Si `ad` es `null` → oculta (animación de salida).
6. Si es la **misma** publicidad que ya estaba → solo actualiza posición/tamaño (sin repetir animación; permite ajustar en vivo).
7. Si es **otra** → fija el efecto (el que venga en ese mensaje, queda fijo hasta que salga), monta la imagen en estado oculto y **solo cuando la imagen terminó de cargar** dispara la animación de entrada (doble `requestAnimationFrame`). Nunca se ve un recuadro vacío ni una imagen rota.

**Efectos** (tabla `FX`: estado `hide`, estado `show`, transición de entrada y de salida):

| Clave | Etiqueta | Mecanismo |
|---|---|---|
| `fade` | Fundido (por defecto) | `opacity` + leve `scale(.97→1)` |
| `slide` | Deslizar desde abajo | `translateY` hasta fuera del lienzo (`1080 − y + 20`) |
| `expand` | Expandir desde una línea | `clip-path: inset(48% 0 48% 0 → 0)` + opacidad |
| `wipe` | Cortina | `clip-path: inset(0 100% 0 0 → 0)` |
| `pop` | Rebote | `scale(.6→1)` con curva elástica `cubic-bezier(.34,1.56,.64,1)` |

La salida suele ser más corta que la entrada (≈0,3–0,6 s vs 0,4–0,8 s).

## 10. El panel, paso a paso

1. **Acceso:** pide la clave (se guarda en `localStorage` bajo `obs-ads-token`); si el servidor responde `denied`, la borra.
2. **Encabezado:** estado de conexión, etiqueta `v3 · fecha de compilación` (permite saber si se ve una versión vieja) y URL del overlay con botón *Copiar*.
3. **Registrar publicidad:** nombre + archivo. Antes de subir, `optimize()` reduce **solo** imágenes > 1920×1080 o > 3 MB, conservando formato y transparencia (no toca GIF; descarta el resultado si no pesa menos). Muestra avisos flotantes (éxito/error).
4. **Tiempos y efecto:** *Al aire*, *Espera* y selector de efecto (se aplica al **siguiente** banner).
5. **Lista de publicidades:** por cada una → miniatura, nombre, tamaño/posición, insignia **AL AIRE** (si es la que se emite) y **ARCHIVO NO ENCONTRADO**; botones: subir/bajar en el orden, ojo (activar/desactivar), campo "Seg." (duración propia), **Al aire/Ocultar** (manual), **Eliminar** (doble clic de confirmación).
6. **Selección:** un clic en una publicidad solo la **selecciona para editar** (`editId`, estado local del navegador); **no** cambia lo que está al aire. Si no hay selección, el editor sigue a la publicidad que está al aire.
7. **Editor 1:1:** ver sección 11.
8. **Transporte:** estado (`AL AIRE: "…"`, `EN ESPERA…`, `EN PAUSA EN #n`, `MANUAL: "…"`, `DETENIDO`), cuenta regresiva (usa la diferencia de reloj servidor–cliente), barra de progreso y botones **PLAY / PAUSA / DETENER**.
9. **Etiqueta del PLAY:** `PLAY` (parte desde la #1 o continúa), **`PLAY DESDE #n`** (hay una selección distinta del punto actual) o **`CONTINUAR (SIGUIENTE)`** (en pausa y sin otra selección). Al pulsar PLAY se envía `play {id: seleccionada}` y **la selección se suelta** (`editId = null`), de modo que el panel vuelve a seguir la secuencia.
10. **Resiliencia:** reconexión 1 s → 2 s → 4 s → 5 s (máx.) con jitter, y reconexión inmediata al volver internet; avisos "Conexión perdida/restablecida".

## 11. Editor 1:1

- Contenedor base **real de 1920×1080 px**, reducido visualmente con `transform: scale(k)`, donde `k = anchoContenedor / 1920` (se recalcula con `ResizeObserver`). Así las coordenadas que se arrastran son **exactamente** las del overlay.
- En pantallas ≥ 1024 px el contenedor se limita a `min(100%, (100vh − 480px)·16/9)` (clase `.editor-box`) para que los controles inferiores siempre queden visibles.
- Interacción con **Pointer Events** + `setPointerCapture`: mover (arrastrar el banner) y redimensionar (4 esquinas). Mínimo 30 px; todo se limita al lienzo.
- **Candado de proporción** (activo por defecto) en las esquinas; **Shift** lo invierte durante el arrastre.
- Campos X, Y, Ancho, Alto; botones *Centrar H*, *Centrar V*, *Banner abajo*, *Tamaño original*.
- Envía `layout` como máximo cada 40 ms mientras se arrastra (el overlay se mueve en vivo) y un envío final con `commit:true` al soltar (persiste).

## 12. Persistencia y robustez

- `data/uploads/`: una imagen por archivo (nada de base64).
- `data/db.json`: se escribe **de forma atómica** (archivo temporal + renombrar), con un retardo de 300 ms para agrupar cambios, y **al recibir `SIGINT`/`SIGTERM`**.
- Si `db.json` existe pero no se puede leer → se guarda una copia `db.json.corrupto-<timestamp>` y se arranca vacío **sin sobrescribir la copia**.
- El servidor revisa al inicio y cada 30 s que existan los archivos de imagen (`missing`).
- Cargas viejas sin `enabled`/`duration` siguen funcionando (valores por defecto).

## 13. Seguridad

Clave única `TOKEN` para panel y API; el overlay es de solo lectura; las imágenes son públicas por URL con nombre UUID; escucha en `127.0.0.1` por defecto; sin HTTPS propio (usar proxy con TLS). Detalles y límites en `SECURITY.md`.

## 14. Configuración

Variables (`.env` o entorno; el entorno tiene prioridad): `TOKEN` (obligatoria), `PORT` (3000), `HOST` (127.0.0.1), `DATA_DIR` (./data). Para desarrollo: `npm start` + `npm run dev` (Vite con proxy a `/api`, `/uploads`, `/ws`).

## 15. Decisiones de diseño e invariantes (no romper)

| Decisión | Motivo |
|---|---|
| El **reloj vive en el servidor** | Una pestaña en segundo plano ralentiza los temporizadores; además panel y overlay pueden estar en navegadores distintos (OBS usa su propio perfil: `BroadcastChannel`/`IndexedDB` no se comparten) |
| Imágenes como **archivos**, no base64 | Evita saturar `localStorage`/WebSocket y permite caché del navegador |
| El overlay **solo muestra lo que el servidor dice** y es de solo lectura | Seguridad y simplicidad; cualquiera puede usar la URL en OBS |
| **Seleccionar ≠ poner al aire** | Editar la siguiente publicidad no debe alterar la emisión en vivo |
| **PAUSA oculta** el banner | Pausar debe sacar la publicidad del aire |
| Animar **solo con la imagen cargada** | Evita recuadros vacíos y saltos visuales en la primera aparición |
| Mismo `id` ⇒ **no reanimar** | Permite ajustar posición en vivo sin parpadeos |
| `layout` validado y limitado en el servidor | El cliente no es de confianza |
| `VER` en servidor **y** cliente | Detecta panel/servidor desincronizados |

Invariantes: el estado `run` se modifica **solo** en `act()`/`tick()`/borrado; `visible()` es la única función que decide qué ve el overlay; todo cambio termina en `broadcast()`.

## 16. Limitaciones conocidas

Una sola clave compartida; sin límite de intentos; sin cuentas ni roles; sin HTTPS integrado; el ciclo no se reanuda solo tras reiniciar el servidor (queda detenido); el efecto es global, no por publicidad; sin importar/exportar la lista.

## 17. Cómo extender

| Quiero… | Pasos |
|---|---|
| Un efecto nuevo | Agregar su clave a `EFFECTS` (`server.js`) y una entrada en `FX` (`src/App.tsx`) |
| Un comando nuevo | `case` en `act()` (servidor) + `send({type:…})` (panel) + prueba en `test/` ; si cambia el protocolo, subir `VER` |
| Control externo (Stream Deck, etc.) | Agregar endpoints HTTP que llamen a `act({type:'play'})`, etc., con una clave aparte |
| Reanudar el ciclo al reiniciar | Persistir `run.status` e `idx` y llamar a `act({type:'play'})` al arrancar |

## 18. Pruebas

`npm test` levanta `server.js` real (puerto libre, datos temporales) y verifica: autenticación, subida y validación de formato, centrado en el lienzo, PLAY/PAUSA/DETENER, PLAY desde una elegida, "Al aire" manual, límites de `layout`, reordenar/desactivar/duración (el ciclo salta las desactivadas), borrado, persistencia tras reiniciar y recuperación de un `db.json` dañado. CI (GitHub Actions) ejecuta además `typecheck` y `build` en Node 20 y 22.
