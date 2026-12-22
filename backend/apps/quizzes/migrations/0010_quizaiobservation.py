from django.db import migrations, models
import django.db.models.deletion

class Migration(migrations.Migration):
    dependencies = [("quizzes", "0009_quizreattempt"), ("contests", "0003_schedule_timezone_mobile")]
    operations = [
        migrations.CreateModel(
            name="QuizAIObservation",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("event_id", models.UUIDField(unique=True)),
                ("kind", models.CharField(max_length=32)),
                ("source", models.CharField(max_length=12)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("session", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="ai_observations", to="quizzes.quizsession")),
            ],
            options={"indexes": [models.Index(fields=["session", "kind", "created_at"], name="quiz_ai_session_kind_idx")]},
        ),
    ]
