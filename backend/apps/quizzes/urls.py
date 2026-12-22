from django.urls import path

from .views import (
    ContestTimingView,
    AdminQuizQuestionListCreateView,
    AdminQuizQuestionDetailView,
    BulkDeleteQuestionsView,
    ParticipantQuizQuestionListView,
    ParticipantQuizSubmissionCreateView,
    ParticipantQuizSubmissionResultView,
    ParticipantQuizAnswerResultView,
    AdminQuizSubmissionListView,
)

from .session_views import (
    QuizSessionStartView,
    QuizSessionHeartbeatView,
    QuizSessionEndView,
    QuizViolationView,
)


from .monitoring_views import AdminMonitoringView
from .ai_views import AIObservationView, AICloudDetectionView, AdminAIObservationsView, AIStatusView

from .participant_views import ParticipantDashboardView, OwnSubmissionAnswersView

from .import_views import PdfPreviewView, BulkQuestionImportView

from .grading_views import GradingView
from .rubric_views import RubricView
from .semantic_views import SemanticGradeView

from .generation_views import GenerateView

from .appeal_views import ParticipantAppeals, AdminAppeals, AdminAppealDetail, AppealSemanticView

from .reattempt_views import ParticipantReattempts, AdminReattempts, AdminReattemptDecision

urlpatterns = [
    path("ai/status/", AIStatusView.as_view()),
    path("admin/ai-observations/", AdminAIObservationsView.as_view()),
    path("contests/<int:contest_id>/ai/observe/", AIObservationView.as_view()),
    path("contests/<int:contest_id>/ai/detect/", AICloudDetectionView.as_view()),

    path("participant/reattempts/", ParticipantReattempts.as_view()),
    path("admin/reattempts/", AdminReattempts.as_view()),
    path("admin/reattempts/<int:pk>/", AdminReattemptDecision.as_view()),
    path("admin/appeals/<int:pk>/questions/<int:question>/semantic/", AppealSemanticView.as_view()),
    path("participant/appeals/", ParticipantAppeals.as_view()),
    path("admin/appeals/", AdminAppeals.as_view()),
    path("admin/appeals/<int:pk>/", AdminAppealDetail.as_view()),
    path("admin/contests/<int:contest_id>/questions/delete/", BulkDeleteQuestionsView.as_view()),
    path("admin/contests/<int:contest_id>/questions/generate/", GenerateView.as_view()),
    path("admin/submissions/<int:pk>/grading/", GradingView.as_view()),
    path("admin/rubric/", RubricView.as_view()),
    path("admin/answers/<int:pk>/semantic-grade/", SemanticGradeView.as_view()),
    path("admin/questions/pdf-preview/", PdfPreviewView.as_view(), name="pdf-question-preview"),
    path("admin/contests/<int:contest_id>/questions/import/", BulkQuestionImportView.as_view(), name="bulk-question-import"),
    path("participant/dashboard/", ParticipantDashboardView.as_view(), name="participant-dashboard"),
    path("participant/submissions/<int:pk>/answers/", OwnSubmissionAnswersView.as_view(), name="own-submission-answers"),
    path("admin/monitoring/", AdminMonitoringView.as_view(), name="admin-monitoring"),

    path(
        "contests/<int:contest_id>/timing/",
        ContestTimingView.as_view(),
        name="contest-timing"
    ),

    path(
        "admin/questions/",
        AdminQuizQuestionListCreateView.as_view(),
        name="admin-quiz-question-list-create"
    ),

    path(
        "admin/questions/<int:pk>/",
        AdminQuizQuestionDetailView.as_view(),
        name="admin-quiz-question-detail"
    ),

    path(
        "contests/<int:contest_id>/questions/",
        ParticipantQuizQuestionListView.as_view(),
        name="participant-quiz-question-list"
    ),

    path(
        "contests/<int:contest_id>/submit/",
        ParticipantQuizSubmissionCreateView.as_view(),
        name="participant-quiz-submit"
    ),

    path(
        "submissions/<int:pk>/",
        ParticipantQuizSubmissionResultView.as_view(),
        name="participant-quiz-submission-result"
    ),

    path(
        "submissions/<int:submission_id>/answers/",
        ParticipantQuizAnswerResultView.as_view(),
        name="participant-quiz-answer-results"
    ),

    path(
        "admin/submissions/",
        AdminQuizSubmissionListView.as_view(),
        name="admin-quiz-submission-list"
    ),

    path("contests/<int:contest_id>/session/violation/", QuizViolationView.as_view(), name="quiz-violation"),

    # Screen Locking Session APIs

    path(
        "contests/<int:contest_id>/session/start/",
        QuizSessionStartView.as_view(),
        name="quiz-session-start"
    ),

    path(
        "contests/<int:contest_id>/session/heartbeat/",
        QuizSessionHeartbeatView.as_view(),
        name="quiz-session-heartbeat"
    ),

    path(
        "contests/<int:contest_id>/session/end/",
        QuizSessionEndView.as_view(),
        name="quiz-session-end"
    ),
]
