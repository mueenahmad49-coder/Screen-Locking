
from django.db.models import Q
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from .schedule_lock import schedule_update_errors
from .scheduling import mobile_policy_errors
from rest_framework import generics
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.permissions import IsAuthenticated

from .models import Contest
from .serializers import ContestSerializer
from .permissions import IsAdminRole


class ServerClockView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response({"server_time": timezone.now()}, headers={"Cache-Control": "no-store"})


class ContestListCreateView(generics.ListCreateAPIView):

    serializer_class = ContestSerializer

    def get_queryset(self): #type:ignore
        user = self.request.user

        if user.role == "ADMIN": #type:ignore
            return Contest.objects.all()

        return Contest.objects.filter(
            status=Contest.Status.PUBLISHED
        ).filter(Q(reattempt_assignment__isnull=True) | Q(reattempt_assignment__original__participant=user))

    def get_permissions(self):
        if self.request.method == "POST":
            return [IsAuthenticated(), IsAdminRole()]

        return [IsAuthenticated()]

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)


class ContestDetailView(generics.RetrieveUpdateDestroyAPIView):

    serializer_class = ContestSerializer

    @transaction.atomic
    def update(self, request, *args, **kwargs):
        # Also covers PATCH via DRF's partial_update implementation.
        return super().update(request, *args, **kwargs)

    def perform_update(self, serializer):
        # Recheck the server clock immediately before saving.
        errors = schedule_update_errors(
            serializer.instance, serializer.validated_data, timezone.now()
        )
        if errors:
            raise ValidationError(errors)
        errors = mobile_policy_errors(serializer.instance, serializer.validated_data)
        if errors:
            raise ValidationError(errors)
        serializer.save()


    def get_queryset(self): #type:ignore
        user = self.request.user

        if user.role == "ADMIN": #type:ignore
            queryset = Contest.objects.all()
            if self.request.method in ("PUT", "PATCH"):
                return queryset.select_for_update()
            return queryset

        return Contest.objects.filter(
            status=Contest.Status.PUBLISHED
        ).filter(Q(reattempt_assignment__isnull=True) | Q(reattempt_assignment__original__participant=user))

    def get_permissions(self):
        if self.request.method in ["PUT", "PATCH", "DELETE"]:
            return [IsAuthenticated(), IsAdminRole()]

        return [IsAuthenticated()]
