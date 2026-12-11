from django.db import migrations, models

def preserve_duplicates(apps, schema_editor):
    Appeal = apps.get_model('quizzes', 'QuizReviewAppeal')
    seen = set()
    for a in Appeal.objects.using(schema_editor.connection.alias).order_by('created_at','pk').iterator():
        if a.submission_id in seen:
            a.is_valid = False
            a.audit = {**(a.audit or {}), 'duplicate_review': True, 'original_status': a.status}
            if a.status == 'PENDING':
                a.status = 'REJECTED'
                a.decision = 'Duplicate request: only the first review is valid.'
            a.save(update_fields=['is_valid','audit','status','decision'])
        seen.add(a.submission_id)

class Migration(migrations.Migration):
    dependencies = [('quizzes','0007_quizreviewappeal')]
    operations = [
        migrations.AddField(model_name='quizreviewappeal',name='is_valid',field=models.BooleanField(default=True)),
        migrations.RunPython(preserve_duplicates),
        migrations.RemoveConstraint(model_name='quizreviewappeal',name='one_pending_review_per_submission'),
        migrations.AddConstraint(model_name='quizreviewappeal',constraint=models.UniqueConstraint(fields=['submission'],condition=models.Q(is_valid=True),name='one_valid_review_per_submission')),
    ]
