import re
from pypdf import PdfReader


QUESTION = re.compile(
    r'^\s*(?:Q(?:uestion)?\s*)?(\d+)[.):]\s*(.+)$',
    re.I
)

OPTION = re.compile(
    r'(?<!\S)(?:\(([A-H])\)|([A-H])[.)])\s+',
    re.I
)

ANSWER = re.compile(
    r'^\s*(?:correct\s+)?answer\s*[:\-]\s*\(?([A-H])\b',
    re.I
)


def parse_pdf_report(file):

    reader = PdfReader(file)

    if reader.is_encrypted or len(reader.pages) > 30:
        raise ValueError(
            'Use an unencrypted PDF with at most 30 pages.'
        )

    text = '\n'.join(
        p.extract_text(extraction_mode='layout') or ''
        for p in reader.pages
    )

    return parse_text(text)


def parse_text(text):

    if not text.strip():
        raise ValueError(
            'No text found. Scanned PDFs require OCR.'
        )

    if len(text) > 200000:
        raise ValueError('PDF text is too large.')

    questions, key, current, columns = [], {}, None, []

    section, in_key, pending = 'unknown', False, []

    for raw in text.splitlines():

        line = raw.strip()

        if not line or re.search(
            r'\bPage\s+\d+\s+of\s+\d+\s*$',
            line,
            re.I
        ):
            continue

        # Detect answer key section
        if re.match(
            r'^(?:answ\s*er\s*key\b|answers\s*:?$)',
            line,
            re.I
        ):
            in_key = True
            continue

        if in_key:

            # TRUE/FALSE ANSWER KEY FIX
            # Q13 (T/F) becomes Q13

            line = re.sub(
                r'\(\s*T\s*/\s*F\s*\)',
                '',
                line,
                flags=re.I
            )

            # B (False) becomes FALSE
            # A (True) becomes TRUE

            line = re.sub(
                r'\b[A-H]\s*\(\s*(True|False)\s*\)',
                r'\1',
                line,
                flags=re.I
            )

            line = line.strip()

            nums = re.findall(
                r'\bQ\s*(\d+)\b',
                line,
                re.I
            )

            if nums and re.fullmatch(
                r'(?:Q\s*\d+\s*)+',
                line,
                re.I
            ):
                pending = list(map(int, nums))
                continue

            if pending and re.fullmatch(
                r'(?:(?:True|False|[A-H]|T)\s*)+',
                line,
                re.I
            ):

                letters = re.findall(
                    r'TRUE|FALSE|[A-H]|T',
                    line.upper()
                )

                if len(letters) == len(pending):
                    key.update(zip(pending, letters))

                pending = []
                continue

            for n, a in re.findall(
                r'(?:Q\s*)?(\d+)\s*[.):\-]?\s*(True|False|[A-H]|T)\b',
                line,
                re.I
            ):
                key[int(n)] = a.upper()

            continue

        # Detect question sections

        if re.match(
            r'^(?:PART|SECTION)\b',
            line,
            re.I
        ) or re.fullmatch(
            r'(?:true\s*[/–-]\s*false|true or false|short questions|long questions|MCQs|multiple choice questions)\s*:?',
            line,
            re.I
        ):

            if re.search(
                r'true\s*(?:/|or|[-–])\s*false|\bT/F\b',
                line,
                re.I
            ):
                section = 'tf'

            elif re.search(
                r'\b(?:short|long|subjective|essay)\b',
                line,
                re.I
            ):

                if 'short' in line.lower():
                    section = 'short'

                elif 'long' in line.lower():
                    section = 'long'

                else:
                    section = 'subjective'

            elif re.search(
                r'MCQ|multiple.choice|objective',
                line,
                re.I
            ):
                section = 'mcq'

            else:
                section = 'unknown'

            current = None
            columns = []
            continue

        # Detect numbered questions

        q = QUESTION.match(raw)

        if q:

            current = {
                'number': int(q[1]),
                'text': q[2],
                'options': {},
                'answer': None,
                'section': section
            }

            questions.append(current)

            columns = []
            continue

        if current is None:
            continue

        # Short and long questions

        if current['section'] in (
            'short',
            'long',
            'subjective'
        ):

            current['text'] += ' ' + line
            continue

        # True/False questions

        if current['section'] == 'tf':

            a = re.match(
                r'^(?:correct\s+)?answer\s*[:\-]\s*(true|false|T|F|A|B)\b',
                line,
                re.I
            )

            if a:

                current['answer'] = a[1].upper()

            elif not re.fullmatch(
                r'(?:true|false|[AB][.)]\s*(?:true|false))(?:\s+(?:[/|]\s*)?(?:true|false|[AB][.)]\s*(?:true|false)))*',
                line,
                re.I
            ):

                current['text'] += ' ' + line

            continue

        # Detect MCQ inline answer

        a = ANSWER.match(raw)

        if a:

            current['answer'] = a[1].upper()

            columns = []
            continue

        # Extract MCQ options

        matches = list(OPTION.finditer(raw))

        if matches and not raw[:matches[0].start()].strip():

            columns = []

            for i, m in enumerate(matches):

                label = (m[1] or m[2]).upper()

                end = (
                    matches[i + 1].start()
                    if i + 1 < len(matches)
                    else len(raw)
                )

                value = raw[m.end():end].strip()

                current['options'][label] = value

                columns.append((m.start(), label))

        elif columns and not current['answer']:

            # Handle multiline options

            for part in re.finditer(
                r'\S(?:.*?\S)?(?=\s{2,}|$)',
                raw
            ):

                label = min(
                    columns,
                    key=lambda c: abs(c[0] - part.start())
                )[1]

                current['options'][label] += (
                    ' ' + part.group().strip()
                )

        elif not current['options'] and not current['answer']:

            current['text'] += ' ' + line

    # Prepare extracted questions

    result = []

    skipped = {
        'short': 0,
        'long': 0,
        'subjective': 0,
        'unrecognized': 0
    }

    counts = dict.fromkeys(
        ['MCQ', 'TRUE_FALSE', 'SHORT', 'LONG'],
        0
    )

    for q in questions:

        section = q['section']

        answer = q['answer'] or key.get(q['number'])

        opts = q['options']

        # Short and long questions

        if section in ('short', 'long', 'subjective'):

            kind = 'LONG' if section == 'long' else 'SHORT'

            options = []

        # True/False questions

        elif section == 'tf' or (
            len(opts) == 2
            and {
                v.strip().lower()
                for v in opts.values()
            } == {'true', 'false'}
        ):

            kind = 'TRUE_FALSE'

            if answer in opts:
                answer = opts[answer].strip().upper()

            answer = {
                'T': 'TRUE',
                'F': 'FALSE',
                'A': 'TRUE',
                'B': 'FALSE'
            }.get(answer, answer)

            # Automatically generate exactly two options

            options = [
                {
                    'option_text': label,
                    'is_correct': label.upper() == answer,
                    'order': i + 1
                }
                for i, label in enumerate(['True', 'False'])
            ]

        # MCQ questions

        elif len(opts) >= 2:

            kind = 'MCQ'

            options = [
                {
                    'option_text': v.strip(),
                    'is_correct': k == answer,
                    'order': i + 1
                }
                for i, (k, v) in enumerate(opts.items())
            ]

        else:

            skipped['unrecognized'] += 1
            continue

        counts[kind] += 1

        default_marks = {
            'MCQ': 2,
            'TRUE_FALSE': 1,
            'SHORT': 5,
            'LONG': 10
        }

        result.append({
            'question_text': q['text'],
            'question_type': kind,
            'marks': default_marks[kind],
            'options': options,
            'model_answer': '',
            'marking_guidelines': ''
        })

    if not result or len(result) > 100:

        raise ValueError(
            'Expected 1 to 100 recognizable questions.'
        )

    return {
        'questions': result,
        'skipped': skipped,
        'counts': counts,
        'total_detected': len(questions)
    }


def parse_pdf(file):

    return parse_pdf_report(file)['questions']