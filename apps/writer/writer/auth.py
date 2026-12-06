import hmac

from fastapi import Header, HTTPException, Request


def require_internal_key(
    request: Request,
    x_internal_key: str | None = Header(default=None),
    x_user_email: str | None = Header(default=None),
) -> str:
    """Only the Nest API calls this service; it proves it with the shared API key."""
    expected = request.app.state.settings.api_key
    if not x_internal_key or not hmac.compare_digest(x_internal_key.encode(), expected.encode()):
        raise HTTPException(status_code=401, detail="Invalid internal key")
    return x_user_email or "local@seo-tool"
