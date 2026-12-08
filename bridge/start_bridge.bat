@echo off
rem Plant Builder 2D - local bridge (page on http://localhost:8765)
cd /d "%~dp0"
if not exist .venv (
  py -3 -m venv .venv 2>nul || python -m venv .venv
)
call .venv\Scripts\activate.bat
python -m pip install -q -r requirements.txt
python bridge.py %*
pause
