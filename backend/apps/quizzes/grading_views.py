from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.views import APIView
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.exceptions import ValidationError
from apps.contests.permissions import IsAdminRole
from .models import QuizSubmission

class Grade(serializers.Serializer):
    id = serializers.IntegerField(min_value=1)
    awarded_marks = serializers.IntegerField(min_value=0)
    feedback = serializers.CharField(allow_blank=True, max_length=10000, required=False)

class GradingView(APIView):
    permission_classes = [IsAuthenticated, IsAdminRole]

    def get(self, request, pk):
        s = get_object_or_404(QuizSubmission, pk=pk)
        rows = s.answers.filter(question__question_type__in=["SHORT", "LONG"]).select_related("question").order_by("question__order")
        return Response({"grading_status": s.grading_status, "answers": [dict(id=a.pk, question_text=a.question.question_text, question_type=a.question.question_type, written_answer=a.written_answer, marks=a.question.marks, awarded_marks=a.awarded_marks, feedback=a.feedback, model_answer=a.question.model_answer, marking_guidelines=a.question.marking_guidelines) for a in rows]}, headers={"Cache-Control":"no-store"})

    @transaction.atomic
    def post(self, request, pk):
        s = get_object_or_404(QuizSubmission.objects.select_for_update(), pk=pk)
        if s.grading_status != "PENDING":
            raise ValidationError("Result already finalized.")
        action = request.data.get("action")
        rows = {a.pk:a for a in s.answers.filter(question__question_type__in=["SHORT","LONG"]).select_related("question")}
        if action == "save":
            payload = Grade(data=request.data.get("grades"), many=True, allow_empty=False)
            payload.is_valid(raise_exception=True)
            seen = set()
            for g in payload.validated_data:
                a = rows.get(g["id"])
                if a is None or a.pk in seen or g["awarded_marks"] > a.question.marks:
                    raise ValidationError("Invalid answer or marks.")
                seen.add(a.pk)
                a.awarded_marks = g["awarded_marks"]
                a.feedback = g.get("feedback", "")
                a.save(update_fields=["awarded_marks","feedback"])
        elif action == "publish":
            if timezone.now() < s.contest.end_time:
                raise ValidationError("Publish after the contest ends.")
            if any(a.awarded_marks is None for a in rows.values()):
                raise ValidationError("Grade all written answers first.")
            objective = sum(a.question.marks if a.selected_option and a.selected_option.is_correct else 0 for a in s.answers.filter(question__question_type__in=["MCQ","TRUE_FALSE"]).select_related("question","selected_option"))
            s.score = objective + sum(a.awarded_marks for a in rows.values())
            s.grading_status = "GRADED"
            s.save(update_fields=["score","grading_status"])
        else:
            raise ValidationError("Unknown action.")
        return Response({"grading_status":s.grading_status,"score":s.score})
