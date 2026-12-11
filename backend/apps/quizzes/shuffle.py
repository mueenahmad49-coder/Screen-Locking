import hashlib
import random
import re
from django.conf import settings

def shuffled_questions(rows, student, contest):
    def rng(label):
        seed = hashlib.sha256(f'{settings.SECRET_KEY}:{student}:{contest}:{label}'.encode()).digest()
        return random.Random(seed)
    result = []
    for kind in ('MCQ','TRUE_FALSE','SHORT','LONG'):
        group = [dict(q) for q in rows if q['question_type'] == kind]
        if kind in ('MCQ','TRUE_FALSE') or getattr(settings, 'QUIZ_SHUFFLE_'+kind, False):
            rng(kind).shuffle(group)
        for q in group:
            options = [dict(o) for o in q['options']]
            text = ' '.join([q['question_text']] + [o['option_text'] for o in options])
            if kind == 'MCQ' and not re.search(r'\b(above|below|preceding|following|both|neither|option[s]?\s+[a-h]|[a-h]\s+and\s+[a-h])\b', text, re.I):
                rng(str(q['id'])).shuffle(options)
            for i,o in enumerate(options,1): o['order'] = i
            q['options'] = options
            result.append(q)
    for i,q in enumerate(result,1): q['order'] = i
    return result
