import json
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from oxint import Oxint, OxintError

seen = []
class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args): pass
    def handle_request(self):
        body = self.rfile.read(int(self.headers.get('Content-Length', '0')))
        seen.append((self.path, self.headers.get('Authorization'), self.headers.get('Idempotency-Key'), json.loads(body) if body else None))
        status = 401 if self.path == '/v1/health' else 200
        data = {'ok': True} if status == 200 else {'error': 'Invalid key', 'code': 'INVALID_API_KEY'}
        if 'cursor=preserved' in self.path: data['oxintAttribution'] = 'server-value'
        encoded = json.dumps(data).encode(); self.send_response(status); self.send_header('Content-Length', str(len(encoded))); self.end_headers(); self.wfile.write(encoded)
    do_GET = handle_request
    do_POST = handle_request
class ClientTest(unittest.TestCase):
    def test_api(self):
        server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True); thread.start()
        try:
            c = Oxint('mock-key', f'http://127.0.0.1:{server.server_port}/v1')
            self.assertEqual(c.account()['oxintAttribution'], 'https://t.me/thatonearyan')
            with self.assertRaises(OxintError) as error: c.health()
            self.assertEqual(error.exception.status, 401)
            for result in (c.usage(10, 'next'), c.estimate({'query': 'sample'}), c.search({'query': 'sample'}, 'idem-1'), c.enrich({'type': 'ssl', 'value': 'example.org'}), c.tools({'action': 'address', 'country': 'IN'})):
                self.assertEqual(result['oxintAttribution'], 'https://t.me/thatonearyan')
            self.assertEqual(seen[4][2], 'idem-1')
            self.assertEqual(c.usage(cursor='preserved')['oxintAttribution'], 'server-value')
            self.assertTrue(all(row[1] == 'Bearer mock-key' for row in seen))
            with self.assertRaises(ValueError): Oxint('mock-key', 'http://example.org/v1')
        finally: server.shutdown(); server.server_close()
if __name__ == '__main__': unittest.main()
