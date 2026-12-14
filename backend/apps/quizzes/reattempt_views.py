from django.db import transaction, IntegrityError
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.views import APIView
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.exceptions import ValidationError
from apps.contests.models import Contest
from apps.contests.permissions import IsAdminRole
from apps.registrations.permissions import IsParticipant
from apps.registrations.models import Registration
from .models import QuizReattempt, QuizSubmission, QuizQuestion, QuizViolation

class Request(serializers.Serializer):
    submission = serializers.IntegerField(min_value=1)
    reason = serializers.CharField(min_length=5,max_length=3000)
class Decision(serializers.Serializer):
    status = serializers.ChoiceField(choices=['APPROVED','REJECTED'])
    reason = serializers.CharField(min_length=5,max_length=3000)
    contest = serializers.IntegerField(min_value=1,required=False)

def row(a):
    s=a.original; c=a.new_contest
    n=QuizSubmission.objects.filter(contest=c,participant=s.participant).first() if c else None
    return dict(id=a.pk,submission=s.pk,title=s.contest.title,student=s.participant.email,status=a.status,reason=a.reason,decision=a.decision,original_score=s.score if s.grading_status=='GRADED' else None,new_contest=c.pk if c else None,new_title=c.title if c else None,start=c.start_time if c else None,end=c.end_time if c else None,new_score=n.score if n and n.grading_status=='GRADED' else None,new_submission=n.pk if n else None,original_violations=QuizViolation.objects.filter(session__contest=s.contest,session__participant=s.participant).count(),new_violations=QuizViolation.objects.filter(session__contest=c,session__participant=s.participant).count() if c else None)
class ParticipantReattempts(APIView):
    permission_classes=[IsAuthenticated,IsParticipant]
    def get(self,request):
        return Response([row(a) for a in QuizReattempt.objects.filter(original__participant=request.user).order_by('-pk')])
    def post(self,request):
        p=Request(data=request.data);p.is_valid(raise_exception=True)
        try:
            with transaction.atomic():
                s=get_object_or_404(QuizSubmission.objects.select_for_update(),pk=p.validated_data['submission'],participant=request.user)
                if timezone.now()<s.contest.end_time: raise ValidationError('Wait until the original contest ends.')
                if QuizReattempt.objects.filter(original=s).exists(): raise ValidationError('One request per submission.')
                a=QuizReattempt.objects.create(original=s,reason=p.validated_data['reason'])
        except IntegrityError: raise ValidationError('One request per submission.')
        return Response(row(a),status=201)
class AdminReattempts(APIView):
    permission_classes=[IsAuthenticated,IsAdminRole]
    def get(self,request):
        return Response([row(a) for a in QuizReattempt.objects.all().order_by('-pk')])
class AdminReattemptDecision(APIView):
    permission_classes=[IsAuthenticated,IsAdminRole]
    @transaction.atomic
    def post(self,request,pk):
        p=Decision(data=request.data);p.is_valid(raise_exception=True);d=p.validated_data
        a=get_object_or_404(QuizReattempt.objects.select_for_update(),pk=pk,status='PENDING')
        if d['status']=='APPROVED':
            c=get_object_or_404(Contest.objects.select_for_update(),pk=d.get('contest'),status='DRAFT')
            if c.pk==a.original.contest_id or c.start_time<=timezone.now() or c.end_time<=c.start_time or c.registrations.exists() or c.quiz_sessions.exists() or c.quiz_submissions.exists() or QuizReattempt.objects.filter(new_contest=c).exists(): raise ValidationError('Select an unused future draft contest.')
            old={q.strip().casefold() for q in QuizQuestion.objects.filter(contest=a.original.contest).values_list('question_text',flat=True)}
            new={q.strip().casefold() for q in QuizQuestion.objects.filter(contest=c).values_list('question_text',flat=True)}
            if not new or old & new: raise ValidationError('Create a new paper with different questions before approval.')
            a.new_contest=c
            Registration.objects.create(contest=c,participant=a.original.participant)
            c.status='PUBLISHED';c.save(update_fields=['status'])
        a.status=d['status'];a.decision=d['reason'];a.reviewer=request.user;a.decided_at=timezone.now();a.save()
        return Response(row(a))
