# Contribuir

¡Gracias por querer mejorar OBS Ads!

## Entorno de desarrollo

```bash
npm ci
cp .env.example .env        # y cambia TOKEN
npm run build
npm start                    # servidor en http://127.0.0.1:3000
```

Con recarga en caliente del panel: en una terminal `npm start` y en otra `npm run dev` (Vite en http://localhost:5173 con proxy al servidor).

## Antes de abrir un Pull Request

```bash
npm run typecheck   # TypeScript estricto
npm run build
npm test            # pruebas de integración del servidor
```

## Convenciones

- Código del servidor en `server.js` (ESM); interfaz en `src/App.tsx`. Comentarios en español.
- **Si cambias el protocolo WebSocket**, sube `VER` en **ambos** archivos (`server.js` y `src/App.tsx`): el panel avisa cuando no coinciden.
- Toda funcionalidad del servidor debe tener una prueba en `test/server.test.mjs`.
- Actualiza `CHANGELOG.md` y, si cambia el comportamiento, `docs/AI_CONTEXT.md`.
- Commits claros y en imperativo (`Agrega efecto "zoom"`, `Corrige reconexión del overlay`).

## Agregar un efecto de animación

1. En `server.js`, agrega su clave a `EFFECTS`.
2. En `src/App.tsx`, agrega la entrada en la tabla `FX` (`label`, `hide`, `show`, `enter`, `exit`).
3. Probarlo con el botón **Al aire** de una publicidad.
