from pathlib import Path
from zipfile import ZipFile
from .pdf_parser import parse_pdf_report, parse_text

def extract_document_text(file):
    ext = Path(file.name).suffix.lower()
    if ext == '.pdf':
        if file.read(5) != b'%PDF-':
            raise ValueError('Invalid PDF file.')
        file.seek(0)
        from pypdf import PdfReader
        reader = PdfReader(file)
        if reader.is_encrypted or len(reader.pages) > 30:
            raise ValueError('Use an unencrypted PDF with at most 30 pages.')
        texts = [page.extract_text(extraction_mode='layout') or '' for page in reader.pages]
        missing = [i for i, text in enumerate(texts) if not text.strip()]
        if missing:
            if len(missing) > 10:
                raise ValueError('Split scanned PDFs into at most 10 scanned pages per upload.')
            from .ocr import scan_pdf_pages
            file.seek(0)
            for i, text in scan_pdf_pages(file.read(), missing).items():
                texts[i] = text
        return '\n'.join(texts)
    if ext == '.txt':
        raw = file.read()
        try:
            text = raw.decode('utf-16' if raw.startswith((b'\xff\xfe', b'\xfe\xff')) else 'utf-8-sig')
        except UnicodeError:
            raise ValueError('Save TXT as UTF-8 or UTF-16.')
        if '\x00' in text:
            raise ValueError('Invalid text file.')
        return text
    if ext not in ('.docx', '.pptx'):
        raise ValueError('Supported formats: PDF, DOCX, PPTX, TXT.')
    with ZipFile(file) as archive:
        entries = archive.infolist()
        if len(entries) > 3000 or sum(e.file_size for e in entries) > 80 * 1024 * 1024:
            raise ValueError('Office document is too large after decompression.')
        required = 'word/document.xml' if ext == '.docx' else 'ppt/presentation.xml'
        if required not in archive.namelist():
            raise ValueError('Invalid Office document.')
    file.seek(0)
    lines = []
    if ext == '.docx':
        from docx import Document
        from docx.table import Table
        from docx.text.paragraph import Paragraph
        doc = Document(file)
        for block in doc.iter_inner_content():
            if isinstance(block, Paragraph):
                lines.append(block.text)
            elif isinstance(block, Table):
                for row in block.rows:
                    lines.extend(cell.text for cell in row.cells)
    else:
        from pptx import Presentation
        deck = Presentation(file)
        if len(deck.slides) > 100:
            raise ValueError('Maximum 100 slides.')
        def extract(shapes):
            for shape in shapes:
                if shape.has_text_frame:
                    lines.append(shape.text)
                if shape.has_table:
                    for row in shape.table.rows:
                        lines.extend(cell.text for cell in row.cells)
                if hasattr(shape, 'shapes'):
                    extract(shape.shapes)
        for slide in deck.slides:
            extract(slide.shapes)
    return '\n'.join(lines)


def parse_document(file):
    return parse_text(extract_document_text(file))
