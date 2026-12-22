# V2.9 AI camera detection

The browser detector uses COCO-SSD (not YOLO), downloaded when first needed.
The optional separate cloud service uses YOLOv8n. Both detect generic people,
cell phones and books; absence means no person detected in the camera image,
not proof that the student has left. Loose pages and handwritten notes are
not a reliably supported model class. Test real webcams and lighting before
using any warnings in graded exams.

## Install and test

1. From the project root, run the V2.9 installer's --check, then run it without
   --check. If a source mismatch is reported, send the named files or fresh
   source ZIP instead of forcing an overwrite.
2. In backend: run development migrate, check, and tests:
   `manage.py test apps.quizzes.test_ai_observations apps.contests.tests.test_schedule_lock apps.contests.tests.test_timezone_mobile --settings=config.settings.development`.
3. In frontend: `npm ci`, `npx tsc --noEmit`, `npm run build`.
4. Create a new draft contest. Enable AI observation logs, choose Browser AI,
   check the relevant categories; leave automatic AI warnings off. For mobile
   choose Normal security and opt in to mobile browser exams.
5. Register a test participant and start a short exam. Verify camera permission,
   model download, eye-level framing, three/four repeated sample confirmation,
   Admin > Monitoring > AI Observations, warning counts, submission and camera
   shutdown. Test a disconnected camera/network and model failure.
6. On a mock desktop contest only, opt in to automatic warnings and verify the
   configured warning limit and appeals workflow. Existing settings are not
   backfilled: older contests remain camera-only unless explicitly configured.

## Optional cloud service

The root directory of the separate service is ai_proctoring. Use Dockerfile.ai
as its Dockerfile. The Docker build downloads official YOLOv8n weights.
Cloud deployment is not included in the installer; choose an instance with
enough memory/CPU and validate model download, startup, and inference latency.
Review the chosen model/software licenses before distribution.

Local Docker smoke build (requires working Docker, internet and disk space):
    docker build -f ai_proctoring/Dockerfile.ai -t proctor-ai:v29 ai_proctoring

Generate a random secret locally, never paste it in chat, frontend JS or Git.
Set AI_CLOUD_TOKEN as a secret environment variable on both services. Start
the separate AI service with its secret and an HTTPS endpoint; its GET /health
returns readiness. The POST /detect route is token-authenticated and accepts
small JPEGs; concurrency is intentionally one inference at a time (busy = 429).
Set AI_CLOUD_URL to the AI service's HTTPS base URL (without /detect) and
AI_CLOUD_TOKEN to the same secret on the existing Django backend. Redeploy
the backend to load the environment. The admin detector drop-down will show
Cloud YOLO as configured. Configuration status is not a live health check.

No separate frontend AI URL/secret is needed. Django authenticates the active
quiz participant/session and proxies sampled frames to the configured detector.
The application does not store video, photos or audio; observation metadata
(student, contest, category, source and time) is stored in the database.
External hosting and network operators may have their own logging policies.
Inform students of camera processing and review rules beforehand.

Do not assume free hosting can handle 100 simultaneous inference users.
Use browser AI by default, and load-test the backend and cloud model separately.
Browser detections are client-generated signals, not tamper-proof evidence.
Cloud signals are signed by Django but cannot establish camera authenticity.
Failed model/service samples reset confirmation and never generate an AI warning.

## Release

Only after mock tests pass and no exam is running, take a new protected
production PostgreSQL backup. Apply quizzes migration 0010, then deploy
backend and frontend together. Stage backend/apps/contests, backend/apps/quizzes,
frontend/src, frontend/package.json, frontend/package-lock.json, and the four
new files in ai_proctoring. Inspect the diff; never commit environment files,
secrets, backup files or downloaded model weights unintentionally. No native
Guard/extension rebuild is needed for this version.

Source rollback is provided by installer --rollback; it does not reverse a
database migration. Do not drop observation tables or restore production
backups without a deliberate recovery plan.
