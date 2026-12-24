@echo off
title Mouadox DICOM App
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js est introuvable. Installe-le depuis nodejs.org & pause & exit /b 1)
if not exist dist\index.html (echo Le dossier dist manque. Lance: npm install puis npm run build & pause & exit /b 1)
node serveur.mjs --ouvrir
if errorlevel 1 pause
