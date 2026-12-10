@echo off
setlocal
title OBS Ads
cd /d "%~dp0"
if exist .env goto con_env
echo No existe el archivo .env. Vamos a crearlo.
set /p "TOKEN=Clave de acceso para el panel [Enter = generar una]: "
if not defined TOKEN set "TOKEN=ads%RANDOM%%RANDOM%%RANDOM%"
> .env echo TOKEN=%TOKEN%
>> .env echo PORT=3000
>> .env echo HOST=127.0.0.1
echo Archivo .env creado. Tu clave de acceso es: %TOKEN%
echo (guardala; tambien queda escrita en el archivo .env)
:con_env
if not exist node_modules call npm install
call npm run build
if errorlevel 1 goto fallo
echo.
echo Servidor iniciando. No cierres esta ventana mientras uses OBS Ads.
node server.js
echo.
echo El servidor se detuvo.
goto fin
:fallo
echo.
echo La compilacion fallo. Revisa el mensaje de arriba.
:fin
pause
