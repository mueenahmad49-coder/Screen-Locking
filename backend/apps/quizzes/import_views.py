from django.db import transaction, IntegrityError
from django.db.models import Max
from django.shortcuts import get_object_or_404
from rest_framework.views import APIView
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.parsers import MultiPartParser
from rest_framework import serializers
from apps.contests.models import Contest
from apps.contests.permissions import IsAdminRole
from .models import QuizQuestion, QuizOption
from .pdf_parser import parse_pdf_report

class ImportOption(serializers.Serializer):
    option_text = serializers.CharField(max_length=500)
    is_correct = serializers.BooleanField()

class ImportQuestion(serializers.Serializer):
    question_text = serializers.CharField(max_length=10000)
    marks = serializers.IntegerField(min_value=1, max_value=1000)
    options = ImportOption(many=True, min_length=2, max_length=8)

    def validate_options(self, value):
        if sum(o['is_correct'] for o in value) != 1:
            raise serializers.ValidationError('Select exactly one correct answer.')
        return value

class PdfPreviewView(APIView):
    permission_classes = [IsAuthenticated, IsAdminRole]
    parser_classes = [MultiPartParser]

    def post(self, request):
        file = request.FILES.get('file')
        if not file or file.size > 5 * 1024 * 1024 or file.read(5) != b'%PDF-':
            return Response({'detail': 'Upload a valid PDF up to 5 MB.'}, status=400)
        file.seek(0)
        try:
            report = parse_pdf_report(file)
        except ValueError as exc:
            return Response({'detail': str(exc)}, status=400)
        except Exception:
            return Response({'detail': 'Unable to read this PDF.'}, status=400)
        return Response(report)

class BulkQuestionImportView(APIView):
    permission_classes = [IsAuthenticated, IsAdminRole]

    def post(self, request, contest_id):
        serializer = ImportQuestion(data=request.data.get('questions'), many=True, min_length=1, max_length=100)
        serializer.is_valid(raise_exception=True)
        try:
            with transaction.atomic():
                contest = get_object_or_404(Contest.objects.select_for_update(), pk=contest_id)
                if contest.status != Contest.Status.DRAFT or contest.quiz_sessions.exists() or contest.quiz_submissions.exists():
                    return Response({'detail': 'Only unused draft contests can be imported into.'}, status=400)
                order = QuizQuestion.objects.filter(contest=contest).aggregate(n=Max('order'))['n'] or 0
                for item in serializer.validated_data:
                    order += 1
                    question = QuizQuestion.objects.create(contest=contest, question_text=item['question_text'], marks=item['marks'], order=order)
                    QuizOption.objects.bulk_create([QuizOption(question=question, order=i+1, **option) for i, option in enumerate(item['options'])])
        except IntegrityError:
            return Response({'detail': 'Import conflict. Refresh and retry.'}, status=409)
        return Response({'count': len(serializer.validated_data)}, status=201)
