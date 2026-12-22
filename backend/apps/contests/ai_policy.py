"""Opt-in AI policy: observation and automatic warnings are distinct."""
import os
from urllib.parse import urlsplit

AI_CODES = {
    "MOBILE_PHONE": "mobile",
    "BOOK_DETECTED": "book",
    "MULTIPLE_PERSONS": "multiple",
    "NO_PERSON": "absence",
}

def cloud_configured():
    try:
        url = urlsplit(os.getenv("AI_CLOUD_URL", "").strip())
    except ValueError:
        return False
    token = os.getenv("AI_CLOUD_TOKEN", "")
    return bool(url.scheme == "https" and url.netloc and not url.username and
                not url.password and not url.query and not url.fragment and len(token) >= 32)

def automatic_ai_warnings(policy, mobile_mode):
    """Separate opt-ins; unknown historical session mode is review-only."""
    if not policy.get("ai_review") or mobile_mode is None:
        return False
    key = "ai_mobile_enforce" if mobile_mode else "ai_enforce"
    return policy.get(key) is True

def ai_policy_error(policy):
    if policy.get("ai_source", "browser") not in ("browser", "cloud"):
        return "Select browser or cloud AI detection."
    if (policy.get("ai_enforce") or policy.get("ai_mobile_enforce")) and not policy.get("ai_review"):
        return "Automatic AI warnings require AI observation logging."
    if policy.get("ai_review"):
        if not any(policy.get(key) for key in AI_CODES.values()):
            return "Enable at least one AI detection category."
        if policy.get("ai_source") == "cloud" and not cloud_configured():
            return "Cloud YOLO is not configured on the backend. Select browser detection or configure the service."
    return None
