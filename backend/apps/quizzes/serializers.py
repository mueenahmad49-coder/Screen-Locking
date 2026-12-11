from django.db import transaction
from rest_framework import serializers

from .models import (
    QuizQuestion,
    QuizOption,
    QuizSubmission,
    QuizAnswer,
)


OBJECTIVE_TYPES = ("MCQ", "TRUE_FALSE")
SUBJECTIVE_TYPES = ("SHORT", "LONG")


class QuizOptionSerializer(serializers.ModelSerializer):

    class Meta:
        model = QuizOption
        fields = [
            "id",
            "option_text",
            "is_correct",
            "order",
        ]


class QuizQuestionSerializer(serializers.ModelSerializer):

    options = QuizOptionSerializer(
        many=True,
        required=False
    )

    class Meta:
        model = QuizQuestion
        fields = [
            "id",
            "contest",
            "question_text",
            "question_type",
            "model_answer",
            "marking_guidelines",
            "marks",
            "order",
            "options",
            "created_at",
            "updated_at",
        ]

        read_only_fields = [
            "id",
            "created_at",
            "updated_at",
        ]

    def get_validators(self):
        return [v for v in super().get_validators() if not isinstance(v, serializers.UniqueTogetherValidator) or set(v.fields) != {"contest", "order"}]

    def validate(self, attrs):

        instance = self.instance

        question_type = attrs.get(
            "question_type",
            instance.question_type if instance else "MCQ"
        )

        options = attrs.get("options")

        if options is None:
            if instance:
                options = list(
                    instance.options.values(
                        "option_text",
                        "is_correct",
                        "order"
                    )
                )
            else:
                options = []

        marks = attrs.get(
            "marks",
            instance.marks if instance else 1
        )

        if marks < 1 or marks > 1000:
            raise serializers.ValidationError({
                "marks": "Marks must be between 1 and 1000."
            })

        if question_type == "MCQ":

            if not 2 <= len(options) <= 8:
                raise serializers.ValidationError({
                    "options": "MCQs require 2 to 8 options."
                })

        elif question_type == "TRUE_FALSE":

            if len(options) != 2:
                raise serializers.ValidationError({
                    "options": "True/False requires exactly two options."
                })

            option_names = {
                option["option_text"].strip().lower()
                for option in options
            }

            if option_names != {"true", "false"}:
                raise serializers.ValidationError({
                    "options": "Options must be True and False."
                })

            options = [
                {
                    "option_text": label,
                    "is_correct": next(
                        option["is_correct"]
                        for option in options
                        if option["option_text"].strip().lower()
                        == label.lower()
                    ),
                    "order": index + 1,
                }
                for index, label in enumerate(["True", "False"])
            ]

        elif question_type in SUBJECTIVE_TYPES:

            if options:
                raise serializers.ValidationError({
                    "options": "Written questions cannot have options."
                })

        if question_type in OBJECTIVE_TYPES:

            correct_answers = sum(
                1 for option in options
                if option.get("is_correct")
            )

            if correct_answers != 1:
                raise serializers.ValidationError({
                    "options": "Select exactly one correct answer."
                })

            for index, option in enumerate(options):
                option["order"] = index + 1

        if (
            instance
            and instance.submitted_answers.exists()
        ):
            raise serializers.ValidationError(
                "Questions with submitted answers cannot be modified."
            )

        if (
            not instance
            or "options" in attrs
            or "question_type" in attrs
        ):
            attrs["options"] = options

        return attrs

    @transaction.atomic
    def create(self, validated_data):

        options_data = validated_data.pop("options", [])

        question = QuizQuestion.objects.create(
            **validated_data
        )

        for option_data in options_data:
            QuizOption.objects.create(
                question=question,
                **option_data
            )

        return question

    @transaction.atomic
    def update(self, instance, validated_data):

        options_data = validated_data.pop("options", None)

        for attr, value in validated_data.items():
            setattr(instance, attr, value)

        instance.save()

        if options_data is not None:

            instance.options.all().delete()

            for option_data in options_data:
                QuizOption.objects.create(
                    question=instance,
                    **option_data
                )

        return instance


class ParticipantQuizOptionSerializer(serializers.ModelSerializer):

    class Meta:
        model = QuizOption
        fields = [
            "id",
            "option_text",
            "order",
        ]


class ParticipantQuizQuestionSerializer(serializers.ModelSerializer):

    options = ParticipantQuizOptionSerializer(many=True)

    class Meta:
        model = QuizQuestion
        fields = [
            "id",
            "question_text",
            "question_type",
            "marks",
            "order",
            "options",
        ]


class QuizAnswerInputSerializer(serializers.Serializer):

    question_id = serializers.IntegerField(min_value=1)

    selected_option_id = serializers.IntegerField(
        required=False,
        allow_null=True,
        min_value=1
    )

    written_answer = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=30000
    )


class QuizSubmissionCreateSerializer(serializers.Serializer):

    answers = QuizAnswerInputSerializer(many=True)

    def validate_answers(self, value):

        allow_partial = self.context.get(
            "allow_partial_answers",
            False
        )

        if not value and not allow_partial:
            raise serializers.ValidationError(
                "At least one answer is required."
            )

        question_ids = [
            answer["question_id"]
            for answer in value
        ]

        if len(question_ids) != len(set(question_ids)):
            raise serializers.ValidationError(
                "A question cannot be answered more than once."
            )

        contest = self.context["contest"]

        questions = {
            question.id: question
            for question in QuizQuestion.objects.filter(
                contest=contest
            ).prefetch_related("options")
        }

        if not allow_partial:
            if set(question_ids) != set(questions.keys()):
                raise serializers.ValidationError(
                    "You must answer every question."
                )

        for answer in value:

            question = questions.get(
                answer["question_id"]
            )

            if question is None:
                raise serializers.ValidationError(
                    "Invalid question."
                )

            selected_option_id = answer.get(
                "selected_option_id"
            )

            written_answer = answer.get(
                "written_answer",
                ""
            ).strip()

            if question.question_type in OBJECTIVE_TYPES:

                if not selected_option_id:
                    raise serializers.ValidationError(
                        f"Select an option for question {question.order}."
                    )

                if written_answer:
                    raise serializers.ValidationError(
                        "Written answers are not allowed for objective questions."
                    )

                if not question.options.filter(
                    id=selected_option_id
                ).exists():
                    raise serializers.ValidationError(
                        "Selected option does not belong to the question."
                    )

            elif question.question_type in SUBJECTIVE_TYPES:

                if selected_option_id is not None:
                    raise serializers.ValidationError(
                        "Options are not allowed for written questions."
                    )

                if not written_answer:
                    raise serializers.ValidationError(
                        f"Written answer required for question {question.order}."
                    )

        return value

    @transaction.atomic
    def create(self, validated_data):

        contest = self.context["contest"]

        participant = self.context["request"].user

        answers_data = validated_data["answers"]

        submission = QuizSubmission.objects.create(
            contest=contest,
            participant=participant,
            score=0,
            grading_status="GRADED"
        )

        total_score = 0

        pending_evaluation = False

        for answer_data in answers_data:

            question = QuizQuestion.objects.get(
                id=answer_data["question_id"],
                contest=contest
            )

            if question.question_type in OBJECTIVE_TYPES:

                selected_option = QuizOption.objects.get(
                    id=answer_data["selected_option_id"],
                    question=question
                )

                awarded_marks = (
                    question.marks
                    if selected_option.is_correct
                    else 0
                )

                QuizAnswer.objects.create(
                    submission=submission,
                    question=question,
                    selected_option=selected_option,
                    awarded_marks=awarded_marks
                )

                total_score += awarded_marks

            elif question.question_type in SUBJECTIVE_TYPES:

                QuizAnswer.objects.create(
                    submission=submission,
                    question=question,
                    selected_option=None,
                    written_answer=answer_data["written_answer"],
                    awarded_marks=None
                )

                pending_evaluation = True

        submission.score = total_score

        submission.grading_status = (
            "PENDING"
            if pending_evaluation
            else "GRADED"
        )

        submission.save(
            update_fields=[
                "score",
                "grading_status",
            ]
        )

        return submission


class QuizSubmissionResultSerializer(serializers.ModelSerializer):
    result_status = serializers.SerializerMethodField()
    can_publish = serializers.SerializerMethodField()

    def get_result_status(self, obj):
        if obj.grading_status == "GRADED":
            return "GRADED"
        request = self.context.get("request")
        if not request or getattr(request.user, "role", None) != "ADMIN":
            return "PENDING"
        rows = obj.answers.filter(question__question_type__in=SUBJECTIVE_TYPES)
        return "SAVED" if rows.exists() and not rows.filter(awarded_marks__isnull=True).exists() else "PENDING"

    def get_can_publish(self, obj):
        from django.utils import timezone
        return obj.grading_status == "PENDING" and timezone.now() >= obj.contest.end_time and self.get_result_status(obj) == "SAVED"


    contest_title = serializers.CharField(
        source="contest.title",
        read_only=True
    )

    participant_email = serializers.EmailField(
        source="participant.email",
        read_only=True
    )

    class Meta:
        model = QuizSubmission

        fields = [
            "id",
            "contest",
            "contest_title",
            "participant",
            "participant_email",
            "score",
            "grading_status",
            "result_status",
            "can_publish",
            "submitted_at",
        ]

        read_only_fields = fields


class QuizAnswerResultSerializer(serializers.ModelSerializer):

    question_text = serializers.CharField(
        source="question.question_text",
        read_only=True
    )

    question_type = serializers.CharField(
        source="question.question_type",
        read_only=True
    )

    selected_option_text = serializers.SerializerMethodField()

    is_correct = serializers.SerializerMethodField()

    awarded_marks = serializers.SerializerMethodField()

    marks = serializers.IntegerField(
        source="question.marks",
        read_only=True
    )

    def get_selected_option_text(self, obj):

        if obj.selected_option_id:
            return obj.selected_option.option_text

        return None

    def get_is_correct(self, obj):

        if obj.selected_option_id:
            return obj.selected_option.is_correct

        return None

    def get_awarded_marks(self, obj):

        if obj.question.question_type in SUBJECTIVE_TYPES and obj.submission.grading_status != "GRADED":
            return None
        if obj.awarded_marks is not None:
            return obj.awarded_marks

        # Compatibility with old MCQ submissions.
        if obj.selected_option_id:
            return (
                obj.question.marks
                if obj.selected_option.is_correct
                else 0
            )

        return None

    feedback = serializers.SerializerMethodField()

    def get_feedback(self, obj):
        return obj.feedback if obj.submission.grading_status == "GRADED" else ""

    class Meta:
        model = QuizAnswer

        fields = [
            "question",
            "question_text",
            "question_type",
            "selected_option",
            "selected_option_text",
            "written_answer",
            "is_correct",
            "marks",
            "awarded_marks",
            "feedback",
        ]


class QuizSessionTokenSerializer(serializers.Serializer):

    session_token = serializers.UUIDField()


class QuizViolationSerializer(QuizSessionTokenSerializer):

    event_id = serializers.UUIDField()

    reason = serializers.CharField(max_length=200)

    answers = QuizAnswerInputSerializer(many=True)
