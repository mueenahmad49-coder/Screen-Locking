from datetime import timedelta
from unittest.mock import patch
import uuid
from django.core import signing
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient
from apps.accounts.models import User
from apps.contests.models import Contest
from apps.contests.policy import default_policy
from apps.contests.ai_policy import ai_policy_error
from apps.registrations.models import Registration
from .models import QuizAIObservation, QuizViolation, QuizSession
from .ai_views import SALT, cloud_proofs_valid

class AIObservationTests(TestCase):
    def setUp(self):
        self.admin=User.objects.create_user(email="ai-admin@example.test",password="TestPassword123!",first_name="Test",last_name="Admin",role="ADMIN")
        self.student=User.objects.create_user(email="ai-student@example.test",password="TestPassword123!",first_name="Test",last_name="Student",role="PARTICIPANT")
        now=timezone.now()
        self.contest=Contest.objects.create(title="AI test",description="test",created_by=self.admin,start_time=now-timedelta(minutes=1),end_time=now+timedelta(minutes=10),registration_deadline=now-timedelta(minutes=2),status="PUBLISHED",exam_policy={**default_policy(),"ai_review":True,"mobile":True,"max_warnings":5})
        Registration.objects.create(contest=self.contest,participant=self.student)
        self.client=APIClient()
        self.client.force_authenticate(self.student)
        self.prefix=f"/api/v1/quizzes/contests/{self.contest.pk}"
        res=self.client.post(self.prefix+"/session/start/",{"participant_id":self.student.pk},format="json")
        self.assertEqual(res.status_code,201,res.data)
        self.session=QuizSession.objects.get(contest=self.contest,participant=self.student)
        self.event=str(uuid.uuid4())
    def observe(self,event=None,kind="MOBILE_PHONE",proofs=None):
        return self.client.post(self.prefix+"/ai/observe/",{"event_id":event or self.event,"kind":kind,"proofs":proofs or []},format="json",HTTP_X_QUIZ_SESSION=str(self.session.session_token))
    def warning(self,event=None):
        return self.client.post(self.prefix+"/session/violation/",{"session_token":str(self.session.session_token),"event_id":event or self.event,"reason":"AI: MOBILE_PHONE","answers":[]},format="json")
    def policy(self,**changes):
        Contest.objects.filter(pk=self.contest.pk).update(exam_policy={**self.contest.exam_policy,**changes})
    def test_review_and_idempotency(self):
        a=self.observe()
        self.assertEqual(a.status_code,201,a.data)
        self.assertFalse(a.data["automatic"])
        self.assertEqual(self.observe().status_code,200)
        self.assertTrue(self.observe(str(uuid.uuid4())).data["cooldown"])
        self.assertEqual(QuizAIObservation.objects.count(),1)
        self.assertEqual(QuizViolation.objects.count(),0)
        self.assertEqual(self.warning().status_code,403)
        self.assertEqual(self.client.get("/api/v1/quizzes/admin/ai-observations/").status_code,403)
        self.client.force_authenticate(self.admin)
        res=self.client.get("/api/v1/quizzes/admin/ai-observations/")
        self.assertEqual(res.status_code,200,res.data)
        self.assertEqual(res.data[0]["kind"],"MOBILE_PHONE")
        self.assertFalse(res.data[0]["warning"])
    def test_automatic_requires_matching_event(self):
        self.policy(ai_enforce=True)
        self.assertEqual(self.warning().status_code,403)
        self.assertTrue(self.observe().data["automatic"])
        res=self.warning()
        self.assertEqual(res.status_code,200,res.data)
        self.assertEqual(res.data["violation_count"],1)
        self.assertEqual(self.warning().data["violation_count"],1)
    def test_disabled_category_and_expired_session(self):
        self.assertEqual(self.observe(kind="BOOK_DETECTED").status_code,403)
        QuizSession.objects.filter(pk=self.session.pk).update(is_active=False)
        self.assertEqual(self.observe().status_code,403)
    def test_cloud_requires_fresh_proofs(self):
        self.policy(ai_source="cloud")
        self.assertEqual(self.observe().status_code,400)
        now=timezone.now().timestamp()
        proofs=[signing.dumps({"session":self.session.pk,"alerts":["MOBILE_PHONE"],"at":now-i*4,"id":str(uuid.uuid4())},salt=SALT) for i in (2,1,0)]
        self.assertTrue(cloud_proofs_valid(self.session,"MOBILE_PHONE",proofs))
        self.assertFalse(cloud_proofs_valid(self.session,"NO_PERSON",proofs))
        self.assertEqual(self.observe(proofs=proofs).status_code,201)
        self.assertEqual(self.observe(event=str(uuid.uuid4()),proofs=proofs).status_code,400)
    def test_policy(self):
        self.assertIsNotNone(ai_policy_error({"ai_enforce":True}))
        self.assertIsNone(ai_policy_error({"ai_review":True,"mobile":True,"ai_source":"browser"}))
        with patch.dict("os.environ",{"AI_CLOUD_URL":"","AI_CLOUD_TOKEN":""}):
            self.assertIsNotNone(ai_policy_error({"ai_review":True,"mobile":True,"ai_source":"cloud"}))
