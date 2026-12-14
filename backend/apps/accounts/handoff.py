import hashlib, secrets, re
from datetime import timedelta
from django.db import transaction
from django.utils import timezone
from rest_framework.views import APIView
from rest_framework.permissions import IsAuthenticated, AllowAny
from rest_framework.response import Response
from rest_framework_simplejwt.tokens import RefreshToken
from .authentication import enforce_csrf
from .models import ExamHandoff
from .views import set_auth_cookies
from apps.registrations.models import Registration
from apps.quizzes.models import QuizSubmission

def eligible(user, contest):
    return user.is_active and user.role == 'PARTICIPANT' and Registration.objects.filter(participant=user, contest_id=contest, contest__status='PUBLISHED', contest__end_time__gt=timezone.now()).exists() and not QuizSubmission.objects.filter(participant=user, contest_id=contest).exists()

def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()

class IssueHandoff(APIView):
    permission_classes = [IsAuthenticated]
    def post(self, request):
        contest = request.data.get('contest')
        if type(contest) is not int or not eligible(request.user, contest):
            return Response({'detail':'Exam access denied.'}, status=403)
        token = secrets.token_urlsafe(32)
        ExamHandoff.objects.filter(expires_at__lte=timezone.now()).delete()
        ExamHandoff.objects.create(digest=digest(token), participant=request.user, contest_id=contest, expires_at=timezone.now()+timedelta(seconds=60))
        return Response({'ticket':token}, headers={'Cache-Control':'no-store'})

class RedeemHandoff(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    def post(self, request):
        enforce_csrf(request)
        token = request.data.get('ticket')
        contest = request.data.get('contest')
        if not isinstance(token,str) or not re.fullmatch(r'[A-Za-z0-9_-]{43}',token) or type(contest) is not int:
            return Response({'detail':'Invalid ticket.'},status=400)
        with transaction.atomic():
            row = ExamHandoff.objects.select_related('participant').filter(digest=digest(token), contest_id=contest, used=False, expires_at__gt=timezone.now()).first()
            if not row or not eligible(row.participant,contest):
                return Response({'detail':'Ticket expired or exam unavailable.'},status=403)
            if not ExamHandoff.objects.filter(pk=row.pk,used=False,expires_at__gt=timezone.now()).update(used=True):
                return Response({'detail':'Ticket already used.'},status=409)
            refresh=RefreshToken.for_user(row.participant)
            response=Response({'message':'Participant session transferred.'},headers={'Cache-Control':'no-store'})
            set_auth_cookies(response,str(refresh.access_token),str(refresh))
            return response
