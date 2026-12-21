from django.urls import path
from .views import ContestListCreateView, ContestDetailView, ServerClockView


urlpatterns = [
    path("clock/", ServerClockView.as_view(), name="contest-server-clock"),
    path(
        "",
        ContestListCreateView.as_view(),
        name="contest-list-create"
    ),

    path(
        "<int:pk>/",
        ContestDetailView.as_view(),
        name="contest-detail"
    ),
]