"""Bounded, credential-free update checks against the public PyPI project."""
import json
import re
from urllib.request import Request, build_opener, HTTPRedirectHandler
from ._transport import verified_https_handler

REGISTRY_URL = 'https://pypi.org/pypi/oxint/json'
MAX_RESPONSE = 2 * 1024 * 1024

class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl): return None

def version_tuple(value):
    if not isinstance(value, str) or not re.fullmatch(r'[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}', value):
        raise ValueError('Unsupported version')
    return tuple(int(part) for part in value.split('.'))

def latest_release():
    request = Request(REGISTRY_URL, headers={'Accept':'application/json', 'User-Agent':'OXINT-CLI-update-check'})
    with build_opener(_NoRedirect, verified_https_handler()).open(request, timeout=3) as response:
        body=response.read(MAX_RESPONSE+1)
    if len(body)>MAX_RESPONSE: raise ValueError('Registry response too large')
    data=json.loads(body)
    version=data['info']['version']
    version_tuple(version)
    return version

def is_newer(current, candidate):
    return version_tuple(candidate) > version_tuple(current)
