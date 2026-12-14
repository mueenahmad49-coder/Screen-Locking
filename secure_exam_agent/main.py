import threading, time
import json, struct, sys, platform, subprocess, csv, io, ctypes

def status():
    return {"agent":"Secure Exam Guard","version":"0.5.0","platform":platform.system(),"mode":"diagnostic","restrictions_active":False}

def scan():
    if platform.system() != "Windows": return {"error":"Windows required"}
    names={"whatsapp.exe","telegram.exe","discord.exe","zoom.exe","teams.exe","ms-teams.exe","anydesk.exe","teamviewer.exe","outlook.exe","thunderbird.exe","obs64.exe","snippingtool.exe","firefox.exe","msedge.exe","opera.exe","brave.exe","winword.exe","powerpnt.exe","excel.exe","notepad.exe","notepad++.exe","acrord32.exe","acrobat.exe","wps.exe","wpp.exe","et.exe","soffice.bin","soffice.exe","sumatrapdf.exe","foxitpdfreader.exe","mstsc.exe","msrdc.exe","rustdesk.exe","remoting_host.exe","parsec.exe","screenconnect.clientservice.exe","obs32.exe","sharex.exe","greenshot.exe","vivaldi.exe","waterfox.exe"}
    result=subprocess.run(["tasklist","/FO","CSV","/NH"],capture_output=True,text=True,errors="replace",timeout=15,creationflags=0x08000000)
    if result.returncode: return {"error":"Process scan failed"}
    found=sorted({row[0].lower() for row in csv.reader(io.StringIO(result.stdout)) if row and row[0].lower() in names})
    # Only foreground process is used for application violations.
    from ctypes import wintypes
    pid=wintypes.DWORD()
    ctypes.windll.user32.GetForegroundWindow.restype=wintypes.HWND
    hwnd=ctypes.windll.user32.GetForegroundWindow()
    ctypes.windll.user32.GetWindowThreadProcessId(hwnd,ctypes.byref(pid))
    foreground=next((row[0].lower() for row in csv.reader(io.StringIO(result.stdout)) if len(row)>1 and row[1]==str(pid.value)),None)
    return {**status(),"foreground_application":foreground,"flagged_applications":found,"monitor_count":ctypes.windll.user32.GetSystemMetrics(80),"note":"Running apps are indicators, not proof of cheating."}


# A persistent native port owns a short cursor lease. No global keyboard hook.
class CursorLease:
    def __init__(self):
        self.lock=threading.Lock(); self.until=0; self.hwnd=None; self.clipped=False; self.emergency=False
        self.closed=False
        self.thread=threading.Thread(target=self.watch,daemon=True); self.thread.start()
    def release(self):
        if self.clipped:
            ctypes.windll.user32.ClipCursor(None); self.clipped=False
    def watch(self):
        if platform.system() != "Windows": return
        u=ctypes.windll.user32
        from ctypes import wintypes
        u.GetForegroundWindow.restype=wintypes.HWND
        u.GetWindowRect.argtypes=[wintypes.HWND,ctypes.POINTER(wintypes.RECT)]
        u.ClipCursor.argtypes=[ctypes.POINTER(wintypes.RECT)]
        while not self.closed:
            with self.lock:
                try:
                    if all(u.GetAsyncKeyState(k)&0x8000 for k in (0x11,0x10,0x7B)):
                        self.emergency=True; self.until=0
                    if self.emergency or time.monotonic()>=self.until or u.GetForegroundWindow()!=self.hwnd or u.GetSystemMetrics(80)!=1:
                        self.release()
                    else:
                        r=wintypes.RECT()
                        # Only a foreground fullscreen window covering the single display.
                        if u.GetWindowRect(self.hwnd,ctypes.byref(r)) and r.left<=0 and r.top<=0 and r.right>=u.GetSystemMetrics(0) and r.bottom>=u.GetSystemMetrics(1):
                            r.left=0; r.top=0; r.right=u.GetSystemMetrics(0); r.bottom=u.GetSystemMetrics(1)
                            self.clipped=bool(u.ClipCursor(ctypes.byref(r))) or self.clipped
                        else: self.release()
                except Exception: self.release(); self.until=0
            time.sleep(.1)
    def renew(self):
        if platform.system()!='Windows': return {'error':'Windows required'}
        from ctypes import wintypes
        u=ctypes.windll.user32; u.GetForegroundWindow.restype=wintypes.HWND
        hwnd=u.GetForegroundWindow()
        # Verify foreground executable without trusting a supplied window handle.
        pid=wintypes.DWORD(); u.GetWindowThreadProcessId(hwnd,ctypes.byref(pid))
        k=ctypes.windll.kernel32; k.OpenProcess.restype=wintypes.HANDLE
        k.QueryFullProcessImageNameW.argtypes=[wintypes.HANDLE,wintypes.DWORD,wintypes.LPWSTR,ctypes.POINTER(wintypes.DWORD)]
        k.CloseHandle.argtypes=[wintypes.HANDLE]
        h=k.OpenProcess(0x1000,False,pid.value)
        if not h: return {'error':'Foreground verification failed'}
        try:
            buf=ctypes.create_unicode_buffer(32768); n=wintypes.DWORD(len(buf))
            ok=k.QueryFullProcessImageNameW(h,0,buf,ctypes.byref(n))
            if not ok or buf.value.rsplit(chr(92),1)[-1].lower()!='chrome.exe': return {'error':'Chrome not foreground'}
        finally: k.CloseHandle(h)
        with self.lock:
            if not self.emergency: self.hwnd=hwnd; self.until=time.monotonic()+3
            return {'emergency':self.emergency,'cursor_active':self.clipped}
    def stop(self):
        with self.lock: self.until=0; self.release()
    def close(self):
        self.closed=True; self.stop(); self.thread.join(timeout=1)

def main():
    if "--status" in sys.argv or "--scan" in sys.argv:
        print(json.dumps(scan() if "--scan" in sys.argv else status(),indent=2)); return
    cursor=CursorLease()
    try:
        native_loop(cursor)
    finally:
        cursor.close()

def native_loop(cursor):
    while True:
        header=sys.stdin.buffer.read(4)
        if len(header)!=4: return
        size=struct.unpack("<I",header)[0]
        if size>65536: return
        payload=sys.stdin.buffer.read(size)
        if len(payload)!=size: return
        try:
            cmd=json.loads(payload).get("command")
            result=cursor.renew() if cmd=="cursorRenew" else (cursor.stop() or {"released":True}) if cmd=="cursorStop" else status() if cmd=="status" else scan() if cmd=="scan" else {"error":"Unsupported command"}
        except Exception: result={"error":"Request failed"}
        data=json.dumps(result).encode("utf-8")
        sys.stdout.buffer.write(struct.pack("<I",len(data))+data); sys.stdout.buffer.flush()
if __name__=="__main__": main()
