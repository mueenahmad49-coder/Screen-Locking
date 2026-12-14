from django.db import migrations, models
from apps.contests.policy import default_policy

class Migration(migrations.Migration):
    dependencies = [("contests", "0001_initial")]
    operations = [migrations.AddField(model_name="contest", name="exam_policy", field=models.JSONField(default=default_policy))]
