from django.db import migrations, models
from apps.contests.scheduling import validate_schedule_timezone

class Migration(migrations.Migration):
    dependencies = [("contests", "0002_exam_policy")]
    operations = [
        migrations.AddField(
            model_name="contest", name="schedule_timezone",
            field=models.CharField(default="Asia/Karachi", max_length=100, validators=[validate_schedule_timezone]),
        ),
        migrations.AddField(
            model_name="contest", name="allow_mobile_exam",
            field=models.BooleanField(default=False),
        ),
    ]
