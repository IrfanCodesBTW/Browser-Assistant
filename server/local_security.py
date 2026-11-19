"""Local browser-request guards and secret-safe error text; no user credentials stored."""
import hmac
import os
import re
from urllib.parse import urlsplit

from starlette.responses import JSONResponse, Response

# Reachable without an access token: the health probe used by hosting platforms
# and the bundled practice fixture page. Everything else stays private.
PUBLIC_PATHS = frozenset({'/health', '/practice', '/favicon.ico'})

CORS_METHODS = 'GET, POST, PUT, DELETE, OPTIONS'
CORS_HEADERS = 'Content-Type, X-Assistant-Token'


def redact(value, secrets=()):
    text = str(value)
    for secret in secrets:
        if secret:
            text = text.replace(secret, '[redacted]')
    return re.sub(r'gsk_[\w-]+|\bsk-[\w-]+|Bearer\s+[^\s,;\"\'}]+', '[redacted]', text, flags=re.I)


def sanitize_data(value, secrets=()):
    if isinstance(value, dict):
        return {key:sanitize_data(item, secrets) for key,item in value.items()}
    if isinstance(value, list):
        return [sanitize_data(item, secrets) for item in value]
    return redact(value, secrets) if isinstance(value, str) else value


def allowed_hosts():
    """Loopback plus any host the deployment declares for itself."""
    hosts = {'localhost', '127.0.0.1', '::1', 'testserver'}
    declared = [os.getenv('SERVER_ALLOWED_HOSTS', ''), os.getenv('RENDER_EXTERNAL_HOSTNAME', ''),
                os.getenv('RENDER_EXTERNAL_URL', '')]
    for value in declared:
        for name in value.split(','):
            name = name.strip().lower()
            if not name:
                continue
            try:
                hosts.add(urlsplit(name).hostname or name)
            except ValueError:
                hosts.add(name)
    return hosts


def install_local_guards(app):
    @app.middleware('http')
    async def local_browser_guard(request, call_next):
        try:
            host = urlsplit('http://' + request.headers.get('host', '')).hostname
        except ValueError:
            return JSONResponse({'detail':'Invalid Host header.'}, status_code=400)
        if not host or host.lower() not in allowed_hosts():
            return JSONResponse({'detail':'Host is not allowed for this local API.'}, status_code=400)
        origin = request.headers.get('origin')
        if origin:
            try:
                parsed = urlsplit(origin)
            except ValueError:
                return JSONResponse({'detail':'Invalid Origin header.'}, status_code=403)
            extension_origin = bool(re.fullmatch(r'chrome-extension://[a-p]{32}', origin))
            local_origin = parsed.scheme in {'http', 'https'} and parsed.hostname in {'localhost','127.0.0.1','::1'}
            if not extension_origin and not local_origin:
                return JSONResponse({'detail':'Cross-site access to the local API is not allowed.'}, status_code=403)
        # A browser can require a CORS preflight for the token header. Answer it
        # here: without this the request never reaches the route and the client
        # only sees a network failure.
        cors = {
            'Access-Control-Allow-Origin': origin or '*',
            'Access-Control-Allow-Methods': CORS_METHODS,
            'Access-Control-Allow-Headers': CORS_HEADERS,
            'Access-Control-Max-Age': '600',
        }
        if request.method == 'OPTIONS':
            return Response(status_code=204, headers=cors)
        token = os.getenv('ASSISTANT_API_TOKEN', '').strip()
        if token and request.url.path not in PUBLIC_PATHS:
            provided = request.headers.get('x-assistant-token', '')
            if not hmac.compare_digest(provided, token):
                return JSONResponse({'detail':'Missing or invalid access token.'}, status_code=401, headers=cors)
        response = await call_next(request)
        for key, value in cors.items():
            response.headers.setdefault(key, value)
        if origin:
            response.headers.setdefault('Vary', 'Origin')
        return response
