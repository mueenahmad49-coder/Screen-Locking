from django.db import migrations, models
import django.db.models.deletion
from django.conf import settings

class Migration(migrations.Migration):
    dependencies = [('accounts', '0001_initial')]
    operations = [migrations.CreateModel(name='ExamHandoff', fields=[
        ('id', models.BigAutoField(primary_key=True, serialize=False)),
        ('digest', models.CharField(max_length=64, unique=True)),
        ('contest_id', models.PositiveIntegerField()),
        ('expires_at', models.DateTimeField(db_index=True)),
        ('used', models.BooleanField(default=False)),
        ('participant', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, to=settings.AUTH_USER_MODEL)),
    ])]
