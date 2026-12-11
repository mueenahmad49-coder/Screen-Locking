from django.db import transaction, IntegrityError
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.views import APIView
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.exceptions import ValidationError
from apps.contests.permissions import IsAdminRole
from apps.registrations.permissions import IsParticipant
from .models import QuizReviewAppeal, QuizSubmission, QuizQuestion
from .participant_views import result_rows, result_summary
from .semantic_views import SemanticGradeView

class RequestReview(serializers.Serializer):
    submission = serializers.IntegerField(min_value=1)
    question = serializers.IntegerField(min_value=1, required=False, allow_null=True)
    reason = serializers.CharField(min_length=5,max_length=3000)

class Revision(serializers.Serializer):
    question = serializers.IntegerField(min_value=1)
    marks = serializers.IntegerField(min_value=0)
    feedback = serializers.CharField(max_length=10000,allow_blank=True)

class Decision(serializers.Serializer):
    status = serializers.ChoiceField(choices=["APPROVED","REJECTED"])
    reason = serializers.CharField(min_length=5,max_length=3000)
    revisions = Revision(many=True,required=False)

def row(a):
    return dict(id=a.pk,is_valid=a.is_valid,submission=a.submission_id,title=a.submission.contest.title,contest_id=a.submission.contest_id,student_name=(a.submission.participant.first_name+" "+a.submission.participant.last_name).strip(),student=a.submission.participant.email,question=a.question_id,reason=a.reason,status=a.status,decision=a.decision,created_at=a.created_at,decided_at=a.decided_at,audit=a.audit,score=a.submission.score,reviewer_email=a.reviewer.email if a.reviewer else None)

class ParticipantAppeals(APIView):
    permission_classes=[IsAuthenticated,IsParticipant]
    def get(self,request):
        return Response([row(a) for a in QuizReviewAppeal.objects.filter(submission__participant=request.user).order_by('-pk')],headers={'Cache-Control':'no-store'})
    def post(self,request):
        p=RequestReview(data=request.data); p.is_valid(raise_exception=True); d=p.validated_data
        try:
            with transaction.atomic():
                s=get_object_or_404(QuizSubmission.objects.select_for_update(),pk=d['submission'],participant=request.user)
                if s.grading_status!='GRADED' or timezone.now()<s.contest.end_time: raise ValidationError('Review is available after final result and contest end.')
                if QuizReviewAppeal.objects.filter(submission=s).exists():
                    raise ValidationError("Only one review is allowed per submission.")
                q=None
                if d.get('question'): q=get_object_or_404(QuizQuestion,pk=d['question'],contest=s.contest)
                a=QuizReviewAppeal.objects.create(submission=s,question=q,reason=d['reason'])
        except IntegrityError:
            raise ValidationError('Only one review is allowed per submission.')
        return Response(row(a),status=201)

class AdminAppeals(APIView):
    permission_classes=[IsAuthenticated,IsAdminRole]
    def get(self,request):
        return Response([row(a) for a in QuizReviewAppeal.objects.all().order_by('-pk')],headers={'Cache-Control':'no-store'})

class AdminAppealDetail(APIView):
    permission_classes=[IsAuthenticated,IsAdminRole]
    def get(self,request,pk):
        a=get_object_or_404(QuizReviewAppeal,pk=pk)
        rows=result_rows(a.submission)
        if a.question_id: rows=[r for r in rows if r['question']==a.question_id]
        questions={q.pk:q for q in QuizQuestion.objects.filter(contest=a.submission.contest).prefetch_related('options')}
        answers={x.question_id:x for x in a.submission.answers.all()}
        for r in rows:
            q=questions[r['question']]
            r.update(answer_id=answers[q.pk].pk if q.pk in answers else None,correct_options=[o.option_text for o in q.options.all() if o.is_correct],model_answer=q.model_answer,marking_guidelines=q.marking_guidelines)
        return Response(dict(appeal=row(a),answers=rows,summary=result_summary(a.submission)),headers={'Cache-Control':'no-store'})
    @transaction.atomic
    def post(self,request,pk):
        p=Decision(data=request.data);p.is_valid(raise_exception=True);d=p.validated_data
        a=get_object_or_404(QuizReviewAppeal.objects.select_for_update(),pk=pk)
        if not a.is_valid or a.status!='PENDING': raise ValidationError('Already decided.')
        s=QuizSubmission.objects.select_for_update().get(pk=a.submission_id)
        if s.grading_status!='GRADED': raise ValidationError('Result is not finalized.')
        revisions=d.get('revisions',[])
        if d['status']=='REJECTED' and revisions: raise ValidationError('Rejected appeals cannot change marks.')
        before=s.score; history=[]; seen=set()
        for r in revisions:
            q=r['question']
            if q in seen or (a.question_id and q!=a.question_id): raise ValidationError('Invalid question scope.')
            seen.add(q)
            ans=s.answers.select_related('question').filter(question_id=q,question__question_type__in=['SHORT','LONG']).first()
            if not ans or r['marks']>ans.question.marks: raise ValidationError('Only attempted written answers can be revised within maximum marks.')
            if r['marks'] != ans.awarded_marks and (not r['feedback'].strip() or r['feedback'].strip()==ans.feedback.strip()): raise ValidationError("Provide revised feedback when changing marks.")
            history.append(dict(question=q,old_marks=ans.awarded_marks,new_marks=r['marks'],old_feedback=ans.feedback,new_feedback=r['feedback']))
            ans.awarded_marks=r['marks'];ans.feedback=r['feedback'];ans.save(update_fields=['awarded_marks','feedback'])
        if revisions:
            s.score=sum(r['awarded_marks'] or 0 for r in result_rows(s));s.save(update_fields=['score'])
        a.status=d['status'];a.decision=d['reason'];a.reviewer=request.user;a.decided_at=timezone.now();a.audit=dict(old_score=before,new_score=s.score,revisions=history);a.save()
        return Response(row(a))

class AppealSemanticView(SemanticGradeView):
    def post(self, request, pk, question):
        a=get_object_or_404(QuizReviewAppeal,pk=pk,status="PENDING",is_valid=True)
        if a.question_id and a.question_id != question:
            raise ValidationError("Question outside appeal scope.")
        answer=get_object_or_404(a.submission.answers,question_id=question)
        return self.evaluate(answer, "GRADED")
