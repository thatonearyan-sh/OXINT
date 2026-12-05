"""OXINT API v1 client. All API keys must be stored securely."""
import json
import os
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, build_opener, HTTPRedirectHandler
from ._transport import verified_https_handler

class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl): return None

class OxintError(Exception):
    def __init__(self, message, status=None, code=None, request_id=None):
        super().__init__(message)
        self.status, self.code, self.request_id = status, code, request_id

class Oxint:
    def __init__(self, api_key, base_url=None, timeout=65):
        base_url = base_url or os.environ.get("OXINT_API_BASE_URL", "https://oxint.vercel.app/api/v1")
        if not api_key or not isinstance(api_key, str):
            raise ValueError("An API key is required")
        parts = urlsplit(base_url)
        if parts.scheme != "https" and not (parts.scheme == "http" and parts.hostname in ("localhost", "127.0.0.1", "::1")):
            raise ValueError("Use HTTPS, except for a local test server")
        if not parts.hostname or parts.username or parts.password or parts.query or parts.fragment:
            raise ValueError("Invalid API base URL")
        self._key, self.base_url, self.timeout = api_key, base_url.rstrip("/"), timeout

    def _request(self, endpoint, body=None, params=None, idempotency_key=None):
        url = self.base_url + "/" + endpoint + ("?" + urlencode(params) if params else "")
        headers = {"Authorization": "Bearer " + self._key, "Accept": "application/json"}
        payload = None if body is None else json.dumps(body).encode("utf-8")
        if payload is not None: headers["Content-Type"] = "application/json"
        if idempotency_key: headers["Idempotency-Key"] = idempotency_key
        req = Request(url, data=payload, headers=headers)
        try:
            with build_opener(_NoRedirect, verified_https_handler()).open(req, timeout=self.timeout) as response:
                result = json.loads(response.read())
                if isinstance(result, dict):
                    result.setdefault("oxintAttribution", "https://t.me/thatonearyan")
                return result
        except HTTPError as exc:
            try: details = json.loads(exc.read())
            except Exception: details = {}
            raise OxintError(details.get("error", "OXINT request failed"), exc.code, details.get("code"), details.get("requestId")) from None
        except (URLError, TimeoutError, OSError, ValueError) as exc:
            raise OxintError("Could not read an OXINT response") from None
    def account(self): return self._request("account")
    def health(self): return self._request("health")
    def usage(self, limit=25, cursor=None): return self._request("usage", params={k:v for k,v in {"limit":limit,"cursor":cursor}.items() if v is not None})
    def estimate(self, payload): return self._request("estimate", body=payload)
    def search(self, payload, idempotency_key=None): return self._request("search", body=payload, idempotency_key=idempotency_key)
    def enrich(self, payload, idempotency_key=None): return self._request("enrich", body=payload, idempotency_key=idempotency_key)
    def tools(self, payload, idempotency_key=None): return self._request("tools", body=payload, idempotency_key=idempotency_key)
