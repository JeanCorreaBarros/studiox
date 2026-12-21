@echo off
chcp 65001 >nul
title StudioX
cd /d "%~dp0"
echo ======================================================
echo   StudioX - revisando componentes (la primera vez tarda)
echo ======================================================
py -m pip install -q -U "yt-dlp[default]" edge-tts faster-whisper numpy
if not exist "motor\node_modules\hyperframes" (
  echo Instalando el motor de animacion HyperFrames...
  pushd motor
  call npm install --no-fund --no-audit
  popd
)
where ffmpeg >nul 2>nul
if errorlevel 1 if not exist "%LOCALAPPDATA%\Microsoft\WinGet\Packages\Gyan.FFmpeg*" (
  echo.
  echo  Falta FFmpeg. Instalalo con:  winget install Gyan.FFmpeg
  echo.
)
py server.py
pause
