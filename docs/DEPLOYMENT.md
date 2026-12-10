# Despliegue en un VPS (Ubuntu 24.04) con HTTPS

Resultado: `https://publicidad.tudominio.cl` con el panel y el overlay, siempre encendido.

## Requisitos
- Un VPS Ubuntu 24.04 (1 GB de RAM alcanza), con IP pública.
- Un dominio o subdominio con un registro **A** apuntando a esa IP.

## 1. Acceso y seguridad básica
```bash
ssh root@IP_DEL_SERVIDOR
adduser deploy && usermod -aG sudo deploy
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable
apt update && apt -y upgrade
```
Entra de nuevo como `deploy`. **No abras el puerto 3000**: solo el proxy (80/443) recibe visitas.

## 2. Node.js, pm2 y Caddy
```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs unzip
sudo npm install -g pm2

sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update && sudo apt install -y caddy
```

## 3. Instalar el programa
```bash
git clone https://github.com/TU-USUARIO/obs-ads.git && cd obs-ads
cp .env.example .env && nano .env      # TOKEN largo: openssl rand -hex 16 (HOST=127.0.0.1)
npm ci && npm run build
pm2 start ecosystem.config.cjs
pm2 save && pm2 startup                 # ejecuta la línea "sudo env PATH=..." que imprime y repite: pm2 save
```

## 4. HTTPS con Caddy
`sudo nano /etc/caddy/Caddyfile`:
```
publicidad.tudominio.cl {
  encode gzip
  reverse_proxy 127.0.0.1:3000
}
```
`sudo systemctl reload caddy`. Caddy obtiene y renueva el certificado solo (el DNS ya debe apuntar al servidor).

## 5. OBS
Fuente de Navegador con `https://publicidad.tudominio.cl/?view=overlay`, 1920×1080.

## Mantenimiento
| Tarea | Comando |
|---|---|
| Actualizar | `git pull && npm ci && npm run build && pm2 restart obs-ads` |
| Ver registros | `pm2 logs obs-ads` |
| Estado | `pm2 status` · `sudo systemctl status caddy` |
| Respaldo | `tar czf respaldo-$(date +%F).tar.gz data` |
| Migrar datos desde tu PC | copiar la carpeta `data/` a `~/obs-ads/` y `pm2 restart obs-ads` |

## Problemas frecuentes
| Síntoma | Solución |
|---|---|
| Caddy no emite certificado | El DNS aún no apunta a la IP o 80/443 están cerrados (`sudo ufw status`) |
| Panel "Reconectando…" | Revisa `pm2 status` y que el Caddyfile apunte al puerto correcto |
| Tras reiniciar el VPS no arranca | Falta `pm2 startup` + `pm2 save` |
| Overlay vacío en OBS | Abre la URL en un navegador; si funciona, "Actualizar caché del navegador" en OBS |
