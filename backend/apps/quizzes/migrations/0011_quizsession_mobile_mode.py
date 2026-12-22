from django.db import migrations, models

class Migration(migrations.Migration):
    dependencies = [("quizzes", "0010_quizaiobservation")]
    operations = [
        migrations.AddField(
            model_name="quizsession",
            name="mobile_mode",
            field=models.BooleanField(null=True, default=None),
        ),
    ]
