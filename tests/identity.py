"""Disposable loopback OpenID provider for the account journey. No provider credentials."""
import base64
import json
import subprocess
import tempfile
import threading
import time
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit
from uuid import uuid4

issuer = 'http://127.0.0.1:18095'

def encode(data):
    return base64.urlsafe_b64encode(data).rstrip(b'=')

def segment(value):
    return encode(json.dumps(value).encode())

class Identity(BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass

    def send_json(self, payload):
        body = json.dumps(payload).encode()
        self.send_response(200)
        self.send_header('Content-Type','application/json')
        self.send_header('Content-Length',str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        url = urlsplit(self.path)
        if url.path == '/authorize':
            params = parse_qs(url.query)
            assert params['client_id']==['mock']
            assert params['redirect_uri']==[self.server.callback]
            code = str(uuid4())
            self.server.codes[code] = params['nonce'][0]
            self.send_response(302)
            self.send_header('Location',self.server.callback+'?'+urlencode({'code':code,'state':params['state'][0]}))
            self.end_headers()
        elif url.path == '/keys':
            self.send_json({'keys':[self.server.jwk]})
        elif url.path == '/userinfo':
            self.send_json(self.server.identity)
        else:
            self.send_error(404)

    def do_POST(self):
        assert self.path == '/token'
        params = parse_qs(self.rfile.read(int(self.headers['Content-Length'])).decode())
        nonce = self.server.codes.pop(params['code'][0])
        now = int(time.time())
        payload = dict(self.server.identity,iss=issuer,aud='mock',iat=now,exp=now+90,nonce=nonce)
        body = segment({'alg':'RS256','kid':'ephemeral'}) + b'.' + segment(payload)
        signature = subprocess.check_output(['openssl','dgst','-sha256','-sign',self.server.key],input=body)
        self.send_json({'token_type':'Bearer','access_token':str(uuid4()),'expires_in':90,
                        'id_token':(body+b'.'+encode(signature)).decode()})

@contextmanager
def provider(base):
    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(('127.0.0.1',18095),Identity) as server:
        server.key = str(Path(folder)/'temporary.pem')
        subprocess.run(['openssl','genrsa','-out',server.key,'2048'],stderr=subprocess.DEVNULL,check=True)
        raw = subprocess.check_output(['openssl','rsa','-in',server.key,'-modulus','-noout'],text=True)
        modulus = encode(bytes.fromhex(raw.split('=')[1])).decode()
        server.jwk = dict(kty='RSA',kid='ephemeral',use='sig',alg='RS256',n=modulus,e='AQAB')
        server.codes = {}
        server.callback = base+'/login/oauth2/code/google'
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            yield server
        finally:
            server.shutdown()
