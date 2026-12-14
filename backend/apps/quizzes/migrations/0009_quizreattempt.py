from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion as deletion
class Migration(migrations.Migration):
    dependencies = [('quizzes','0008_one_review'),('contests','0002_exam_policy'),migrations.swappable_dependency(settings.AUTH_USER_MODEL)]
    operations = [migrations.CreateModel(name='QuizReattempt',fields=[('id',models.BigAutoField(primary_key=True,serialize=False,auto_created=True,verbose_name='ID')),('reason',models.TextField()),('status',models.CharField(max_length=12,default='PENDING')),('decision',models.TextField(blank=True,default='')),('created_at',models.DateTimeField(auto_now_add=True)),('decided_at',models.DateTimeField(null=True)),('original',models.OneToOneField(on_delete=deletion.PROTECT,related_name='reattempt_request',to='quizzes.quizsubmission')),('new_contest',models.OneToOneField(null=True,blank=True,on_delete=deletion.PROTECT,related_name='reattempt_assignment',to='contests.contest')),('reviewer',models.ForeignKey(null=True,on_delete=deletion.PROTECT,related_name='reattempt_decisions',to=settings.AUTH_USER_MODEL))])]
