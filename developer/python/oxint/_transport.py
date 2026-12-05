"""Verified TLS for Python builds with incomplete system CA bundles."""
import ssl
import certifi
from urllib.request import HTTPSHandler


def verified_https_handler():
    # Keep certificate and hostname verification enabled. Add the bundled roots
    # to system roots rather than replacing them, for managed/network CAs.
    context = ssl.create_default_context()
    context.load_verify_locations(cafile=certifi.where())
    return HTTPSHandler(context=context)
