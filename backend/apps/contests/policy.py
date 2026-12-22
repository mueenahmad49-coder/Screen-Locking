DEFAULT_POLICY = {'clipboard_restrict': True, 'screenshot_shortcuts': True, 'advanced': False, 'strict': False, 'submit_on_leave': False, 'ai_enforce': False, 'mobile': True, 'book': False, 'multiple': False, 'absence': False, 'shuffle': False, 'MCQ': True, 'options': True, 'TRUE_FALSE': True, 'SHORT': False, 'LONG': False, 'allowed_apps': 'calculatorapp.exe,calc.exe', 'max_warnings': 5}

DEFAULT_POLICY.update({"ai_review": False, "ai_source": "browser", "ai_mobile_enforce": False})

def default_policy():
    return DEFAULT_POLICY.copy()

