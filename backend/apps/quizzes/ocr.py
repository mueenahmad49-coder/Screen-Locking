"""Local OCR, invoked only for pages without extracted text."""
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

def scan_pdf_pages(data, indices):
    import pypdfium2 as pdfium
    exe = os.environ.get('TESSERACT_CMD') or shutil.which('tesseract')
    if not exe:
        candidate = Path(os.environ.get('ProgramFiles', 'C:/Program Files')) / 'Tesseract-OCR/tesseract.exe'
        if candidate.is_file(): exe = str(candidate)
    if not exe: raise ValueError('Install Tesseract OCR on the backend computer.')
    doc = pdfium.PdfDocument(data)
    result = {}
    try:
        with tempfile.TemporaryDirectory() as tmp:
            for i in indices:
                page = doc[i]
                try:
                    w, h = page.get_size()
                    scale = min(2.5, 2400 / max(w, h))
                    bitmap = page.render(scale=scale)
                    try:
                        path = Path(tmp) / 'page.png'
                        bitmap.to_pil().save(path)
                        proc = subprocess.run([exe, str(path), 'stdout', '-l', 'eng'], capture_output=True, timeout=30)
                        if proc.returncode: raise ValueError('OCR failed. Check Tesseract English language data.')
                        result[i] = proc.stdout.decode('utf-8', errors='replace')
                    finally: bitmap.close()
                finally: page.close()
    finally: doc.close()
    return result
