@echo off
rem Windows: starts the game on http://localhost:8000/ and opens the browser. Needs Python 3 (python.org or the Microsoft Store).
cd /d "%~dp0"
where py >nul 2>nul && (py -3 serve.py %*) || (python serve.py %*)
if errorlevel 1 (echo. & echo Python 3 is needed: install it from https://www.python.org/downloads/ and run this again. & pause)
