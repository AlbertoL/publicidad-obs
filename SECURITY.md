# Política de seguridad

## Reportar una vulnerabilidad

No abras un issue público. Usa **Security → Report a vulnerability** (avisos privados de GitHub) en este repositorio, con una descripción y los pasos para reproducirla.

## Modelo de seguridad (qué protege y qué no)

- El **panel y la API** exigen la clave `TOKEN` (cabecera `x-token` / parámetro del WebSocket).
- El **overlay** es público y de solo lectura: no puede enviar comandos.
- Las **imágenes** son legibles por URL (`/uploads/<uuid>.<ext>`); los nombres son UUID no adivinables, pero no son privadas. No subas material confidencial.
- El servidor **no incluye HTTPS**. En Internet debe ir detrás de un proxy con TLS (ver `docs/DEPLOYMENT.md`).
- Por defecto escucha solo en `127.0.0.1`.
- Una sola clave compartida; sin cuentas de usuario ni límite de intentos (ver Roadmap).

## Buenas prácticas

Usa un `TOKEN` largo y único (`openssl rand -hex 16`), no abras el puerto de la aplicación al exterior, mantén dependencias al día (Dependabot está configurado) y respalda la carpeta `data/`.
