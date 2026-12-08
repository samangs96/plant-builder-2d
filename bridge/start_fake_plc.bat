@echo off
rem Fake S7-1500 with a PlantIO DB (OPC UA on port 4840), for testing without TIA Portal
cd /d "%~dp0"
if not exist .venv (
  py -3 -m venv .venv 2>nul || python -m venv .venv
)
call .venv\Scripts\activate.bat
python -m pip install -q -r requirements.txt
python fake_plc.py %*
pause
