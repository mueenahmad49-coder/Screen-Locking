import re, sys, os, subprocess
from pathlib import Path
match = re.fullmatch(r"secureexam://(open|cloud)/([0-9]+)(?:/([A-Za-z0-9_-]{43}))?/?", sys.argv[1]) if len(sys.argv)==2 else None
if not match: raise SystemExit("Invalid exam launch URL")
paths=[Path(os.environ.get(k,""))/"Google/Chrome/Application/chrome.exe" for k in ("PROGRAMFILES","PROGRAMFILES(X86)","LOCALAPPDATA")]
chrome=next((p for p in paths if p.is_file()),None)
if chrome is None: raise SystemExit("Google Chrome is not installed")
mode,contest,ticket=match.groups()
base="https://proctor-contest.vercel.app" if mode=="cloud" else "http://localhost:3000"
url=base+"/contests?exam="+contest
if ticket: url=base+"/exam-handoff#"+contest+":"+ticket
subprocess.Popen([str(chrome),"--new-window",url])
