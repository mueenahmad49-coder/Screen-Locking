import sys, winreg
from pathlib import Path
if sys.platform != "win32": raise SystemExit("Windows only")
if input("Register Secure Exam Chrome launcher for this Windows user? [y/N] ").lower() != "y": raise SystemExit("Cancelled")
p=Path(__file__).resolve().with_name("launch_chrome.py")
with winreg.CreateKey(winreg.HKEY_CURRENT_USER,r"Software\Classes\secureexam") as k:
    winreg.SetValueEx(k,"",0,winreg.REG_SZ,"URL:Secure Exam launcher")
    winreg.SetValueEx(k,"URL Protocol",0,winreg.REG_SZ,"")
with winreg.CreateKey(winreg.HKEY_CURRENT_USER,r"Software\Classes\secureexam\shell\open\command") as k:
    winreg.SetValueEx(k,"",0,winreg.REG_SZ,f'"{sys.executable}" "{p}" "%1"')
print("Launcher registered. Chrome will open the requested contest entry; sign in as the participant.")
