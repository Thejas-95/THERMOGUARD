@echo off
rem Double-click to run THERMOGUARD locally (API + dashboard). Bypasses the PowerShell script policy for this script only.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0run-local.ps1" %*
