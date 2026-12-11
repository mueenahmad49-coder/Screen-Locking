from django.db import transaction
from django.db.models import Max
from .models import QuizQuestion

KINDS = {"MCQ": 0, "TRUE_FALSE": 1, "SHORT": 2, "LONG": 3}

def next_order(contest):
    return (QuizQuestion.objects.filter(contest=contest).aggregate(n=Max("order"))["n"] or 0) + 1

@transaction.atomic
def arrange(contest):
    if contest.status != "DRAFT" or contest.quiz_sessions.exists() or contest.quiz_submissions.exists():
        return
    rows = list(QuizQuestion.objects.filter(contest=contest).order_by("order", "pk"))
    rows.sort(key=lambda q: KINDS[q.question_type])
    if all(q.order == i for i, q in enumerate(rows, 1)):
        return
    offset = max((q.order for q in rows), default=0) + len(rows)
    for i, q in enumerate(rows, 1):
        QuizQuestion.objects.filter(pk=q.pk).update(order=offset+i)
    for i, q in enumerate(rows, 1):
        QuizQuestion.objects.filter(pk=q.pk).update(order=i)
