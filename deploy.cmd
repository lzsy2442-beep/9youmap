@echo off
rem 9youmap deploy helper (ASCII only: cmd.exe reads .cmd as GBK)
rem Usage:
rem   deploy.cmd login    log in to Cloudflare (opens browser)
rem   deploy.cmd build    rebuild worker data + dist/
rem   deploy.cmd dry      bundle only, no upload (self check)
rem   deploy.cmd deploy   deploy for real
rem
rem node is not on PATH on this machine, so the path is pinned below.
rem On another machine, change NODE to your own node.exe.

setlocal
set NODE=C:\Users\luzhao\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe
set WRANGLER=%~dp0node_modules\wrangler\bin\wrangler.js

if not exist "%NODE%" (
  echo [x] node not found: %NODE%
  echo     edit the NODE variable in deploy.cmd
  exit /b 1
)

if /I "%~1"=="login"  goto login
if /I "%~1"=="build"  goto build
if /I "%~1"=="dry"    goto dry
if /I "%~1"=="deploy" goto deploy
goto usage

:login
"%NODE%" "%WRANGLER%" login
goto end

:build
"%NODE%" "%~dp0scripts\build-worker-assets.mjs"
"%NODE%" "%~dp0scripts\prep-deploy.mjs"
goto end

:dry
"%NODE%" "%WRANGLER%" deploy --dry-run --outdir out\worker-bundle
goto end

:deploy
"%NODE%" "%WRANGLER%" deploy
goto end

:usage
echo.
echo   9youmap deploy
echo   --------------------------------------------------
echo   deploy.cmd login    log in to Cloudflare
echo   deploy.cmd build    build worker assets + dist/
echo   deploy.cmd dry      bundle only (no upload)
echo   deploy.cmd deploy   deploy
echo.
goto end

:end
endlocal
