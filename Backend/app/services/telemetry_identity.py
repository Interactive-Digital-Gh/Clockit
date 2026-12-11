"""Server-verified, keyed account pseudonyms; no raw identity enters telemetry."""
import hashlib
import hmac
from ..config import get_settings


def attach_identity(request, account, account_type):
    settings = get_settings()
    if not settings.telemetry_enabled:
        return
    email = (account.email or '').strip().casefold()
    # Web Profile and mobile Employee rows share a work email, but not an ID.
    identity = 'email:' + email if email else account_type + ':' + str(account.id)
    key = hmac.new(settings.jwt_secret.encode(), ('clockit-telemetry-v1:' + identity).encode(), hashlib.sha256).hexdigest()
    role = 'employee' if account_type == 'employee' else account.role
    if role not in ('employee','it','hr','super_admin','front_desk'):
        role = None
    request.state.telemetry_user = (key, role)
