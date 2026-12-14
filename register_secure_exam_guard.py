from pathlib import Path
import json, re, sys, subprocess

def main():
    if sys.platform != 'win32': raise SystemExit('Windows only')
    import winreg
    root=Path.cwd()
    agent=root/'secure_exam_agent'/'main.py'
    if not agent.is_file() or not (root/'secure_exam_extension'/'manifest.json').is_file():
        raise SystemExit('Run from project root after prototype installation')
    extension_id=input('Paste Chrome extension ID: ').strip()
    if not re.fullmatch('[a-p]{32}',extension_id): raise SystemExit('Invalid extension ID')
    # Native messaging requires an executable on Windows; build the diagnostic host.
    subprocess.run([sys.executable,'-m','pip','install','pyinstaller'],check=True)
    folder=agent.parent/'native_build'
    folder.mkdir(exist_ok=True)
    subprocess.run([sys.executable,'-m','PyInstaller','--noconfirm','--clean','--onefile','--console','--name','SecureExamGuardHost','--distpath',str(folder/'dist'),'--workpath',str(folder/'work'),'--specpath',str(folder),str(agent)],check=True)
    exe=folder/'dist'/'SecureExamGuardHost.exe'
    result=subprocess.run([str(exe),'--status'],capture_output=True,text=True,check=True)
    print(result.stdout)
    manifest=folder/'com.secureexam.guard.json'
    manifest.write_text(json.dumps({'name':'com.secureexam.guard','description':'Secure Exam Guard diagnostic host','path':str(exe.resolve()),'type':'stdio','allowed_origins':['chrome-extension://'+extension_id+'/']},indent=2),encoding='utf-8')
    key=r'Software\Google\Chrome\NativeMessagingHosts\com.secureexam.guard'
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER,key) as k:
        winreg.SetValueEx(k,'',0,winreg.REG_SZ,str(manifest.resolve()))
    print('Chrome diagnostic host registered for current user. No monitoring enabled.')
    print('Open extension popup and click Check Windows Agent.')
if __name__=='__main__': main()
