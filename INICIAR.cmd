@echo off
setlocal
cd /d "%~dp0"
title AltAmino Web
where node >nul 2>nul
if errorlevel 1 (
  echo Instale Node.js 22.12 ou superior antes de iniciar.
  pause
  exit /b 1
)
if not exist node_modules (
  call npm ci
  if errorlevel 1 goto erro
)
if not exist dist\index.html (
  call npm run build
  if errorlevel 1 goto erro
)
echo.
echo Abra http://127.0.0.1:4317 no navegador quando o servidor iniciar.
echo Para encerrar, pressione Ctrl+C nesta janela.
echo.
node --env-file-if-exists=.env server\index.js
if errorlevel 1 goto erro
exit /b 0
:erro
echo.
echo Nao foi possivel iniciar. Confira a mensagem acima.
echo A porta 4317 pode ja estar em uso por outra instancia.
pause
exit /b 1
