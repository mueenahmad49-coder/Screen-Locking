import re
from pypdf import PdfReader

QUESTION = re.compile(r'^\s*(?:Q(?:uestion)?\s*)?(\d+)[.):]\s*(.+)$', re.I)
OPTION = re.compile(r'(?<!\S)(?:\(([A-H])\)|([A-H])[.)])\s+', re.I)
ANSWER = re.compile(r'^\s*(?:correct\s+)?answer\s*[:\-]\s*\(?([A-H])\b', re.I)

def parse_pdf_report(file):
    reader = PdfReader(file)
    if reader.is_encrypted or len(reader.pages) > 30:
        raise ValueError('Use an unencrypted PDF with at most 30 pages.')
    text = '\n'.join(p.extract_text(extraction_mode='layout') or '' for p in reader.pages)
    return parse_text(text)

def parse_text(text):
    if not text.strip():
        raise ValueError('No text found. Scanned PDFs require OCR.')
    if len(text) > 200000:
        raise ValueError('PDF text is too large.')
    questions, key, current, columns = [], {}, None, []
    section, in_key, pending = 'unknown', False, []
    for raw in text.splitlines():
        line = raw.strip()
        if not line or re.search(r'\bPage\s+\d+\s+of\s+\d+\s*$', line, re.I):
            continue
        if re.match(r'^(?:answ\s*er\s*key\b|answers\s*:?$)', line, re.I):
            in_key = True
            continue
        if in_key:
            nums = re.findall(r'\bQ\s*(\d+)\b', line, re.I)
            if nums and re.fullmatch(r'(?:Q\s*\d+\s*)+', line, re.I):
                pending = list(map(int, nums)); continue
            if pending and re.fullmatch(r'(?:[A-H]\s*)+', line, re.I):
                letters = re.findall(r'[A-H]', line.upper())
                if len(letters) == len(pending):
                    key.update(zip(pending, letters))
                pending = []; continue
            for n,a in re.findall(r'(?:Q\s*)?(\d+)\s*[.):\-]?\s*([A-H])\b', line, re.I):
                key[int(n)] = a.upper()
            continue
        if re.match(r'^(?:PART|SECTION)\b', line, re.I):
            if re.search(r'\b(?:short|long|subjective|essay)\b', line, re.I):
                section = 'short' if 'short' in line.lower() else 'long' if 'long' in line.lower() else 'subjective'
            elif re.search(r'MCQ|multiple.choice|objective', line, re.I):
                section = 'mcq'
            else:
                section = 'unknown'
            current = None; columns = []; continue
        q = QUESTION.match(raw)
        if q:
            current = {'number': int(q[1]), 'text': q[2], 'options': {}, 'answer': None, 'section': section}
            questions.append(current); columns = []; continue
        if current is None or current['section'] in ('short','long','subjective'):
            continue
        a = ANSWER.match(raw)
        if a:
            current['answer'] = a[1].upper(); columns = []; continue
        matches = list(OPTION.finditer(raw))
        if matches and not raw[:matches[0].start()].strip():
            columns = []
            for i,m in enumerate(matches):
                label = (m[1] or m[2]).upper()
                value = raw[m.end():matches[i+1].start() if i+1<len(matches) else len(raw)].strip()
                current['options'][label] = value
                columns.append((m.start(), label))
        elif columns and not current['answer']:
            # Layout mode retains column positions, including wrapped text.
            for part in re.finditer(r'\S(?:.*?\S)?(?=\s{2,}|$)', raw):
                label = min(columns, key=lambda c: abs(c[0]-part.start()))[1]
                current['options'][label] += ' ' + part.group().strip()
        elif not current['options'] and not current['answer']:
            current['text'] += ' ' + line
    result, skipped = [], {'short':0,'long':0,'subjective':0,'unrecognized':0}
    for q in questions:
        if q['section'] in ('short','long','subjective'):
            skipped[q['section']] += 1; continue
        if len(q['options']) < 2:
            skipped['unrecognized'] += 1; continue
        answer = q['answer'] or key.get(q['number'])
        result.append({'question_text':q['text'], 'marks':2, 'options':[{'option_text':v.strip(),'is_correct':k==answer,'order':i+1} for i,(k,v) in enumerate(q['options'].items())]})
    if not result or len(result)>100:
        raise ValueError('Expected 1 to 100 recognizable multiple-choice questions.')
    return {'questions':result,'skipped':skipped,'total_detected':len(questions)}

def parse_pdf(file):
    return parse_pdf_report(file)['questions']
