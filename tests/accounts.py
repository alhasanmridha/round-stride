"""Loopback account journey. Use the accounts profile with the disposable SMTP port only."""
import email
import json
import os
import re
import socketserver
import threading
import urllib.request
from http.cookiejar import CookieJar
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from uuid import uuid4
from identity import issuer, provider

base = 'http://127.0.0.1:' + os.getenv('PORT','18090')
user = 'tester@example.invalid'
inbox = []

class Mailbox(socketserver.StreamRequestHandler):
    def handle(self):
        self.wfile.write(b'220 localhost ready\r\n')
        for line in self.rfile:
            if line.startswith(b'DATA'):
                self.wfile.write(b'354 Continue\r\n')
                payload = b''.join(iter(self.rfile.readline, b'.\r\n'))
                inbox.append(email.message_from_bytes(payload).get_payload(decode=True).decode())
            if line.startswith(b'QUIT'):
                self.wfile.write(b'221 Bye\r\n')
                break
            self.wfile.write(b'250 OK\r\n')

class MailServer(socketserver.TCPServer):
    allow_reuse_address = True

class LocalRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        assert newurl.startswith((base+'/',issuer+'/'))
        return super().redirect_request(req, fp, code, msg, headers, newurl)

def browser():
    return urllib.request.build_opener(urllib.request.ProxyHandler({}),LocalRedirect(),
                                       urllib.request.HTTPCookieProcessor(CookieJar()))

def perform(client, path, data=None, csrf='', status=200, form=False):
    headers = {'X-CSRF-TOKEN':csrf}
    if form:
        data = urlencode(data).encode()
    elif data is not None:
        headers['Content-Type'] = 'application/json'
        data = json.dumps(data).encode()
    try:
        r = client.open(urllib.request.Request(base+path, data, headers),timeout=15)
    except HTTPError as error:
        r = error
    assert r.status == status, (path, r.status, status)
    if status != 200:
        return
    if form:
        assert 'error' not in urlsplit(r.geturl()).query, 'Sign in failed'
        return
    return json.load(r)

def google(client, server, address, success, verified=True):
    server.identity = dict(sub='test-user',email=address,email_verified=verified)
    result = client.open(base+'/oauth2/authorization/google',timeout=12)
    assert ('error' not in urlsplit(result.geturl()).query)==success, 'Unexpected Google callback'
    config = perform(client, '/api/v1/config')
    assert config['email']==(address if success else None), 'Invalid identity'

def run(server):
    client = browser()
    config = perform(client, '/api/v1/config')
    assert not config['local'] and not config['voice']
    csrf = config['csrf']
    perform(client, '/api/v1/me', status=401)
    perform(client, '/api/v1/account/email', {}, status=403)
    perform(client, '/api/v1/account/email', {'email':'unapproved@example.invalid','purpose':'register'}, csrf)
    assert not inbox
    google(browser(),server,'unapproved@example.invalid',False)
    google(browser(),server,user,False,verified=False)
    for purpose in ('register', 'reset'):
        perform(client, '/api/v1/account/email', {'email':user,'purpose':purpose}, csrf)
        assert len(inbox) == 1, 'Use a new test DB with tester@example.invalid allowlisted'
        token = re.search(r'#password=([a-zA-Z0-9_-]+)',inbox.pop())[1]
        new = {'token':token,'password':str(uuid4())}
        perform(client, '/api/v1/account/password', new, csrf)
        perform(client, '/api/v1/account/password', new, csrf,422)
        client = browser()
        csrf = perform(client,'/api/v1/config')['csrf']
        perform(client, '/login', {'username':user,'password':new['password'],'_csrf':csrf},csrf,form=True)
        config = perform(client, '/api/v1/config')
        assert config['email'] == user, 'Authorization callback did not establish a session'
        assert perform(client, '/api/v1/me')['eligible']
        if purpose=='reset':
            google(browser(),server,user,False)  # Cannot auto-link based on email alone.
            perform(client,'/api/v1/account/google',{},config['csrf'])
            google(client,server,user,True)
            config=perform(client,'/api/v1/config')
        perform(client, '/logout', {'_csrf':config['csrf']},config['csrf'],form=True)
        perform(client, '/api/v1/me', status=401)
        csrf = perform(client,'/api/v1/config')['csrf']
    google(browser(),server,user,True)
    print('Passed simulated Google login, verified email, blocked implicit linking and explicit linking.')
    print('Passed allowlist, CSRF, SMTP verification, authorization code login, single-use reset and logout.')

if __name__ == '__main__':
    with MailServer(('127.0.0.1',int(os.getenv('SMTP_PORT','18091'))),Mailbox) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            with provider(base) as identity:
                run(identity)
        finally:
            server.shutdown()
