"""Offline WebRTC signalling / WebSocket / Responses integration. Use the dedicated fake-provider profile."""
import base64
import hashlib
import json
import os
import struct
import threading
import time
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from uuid import uuid4

port = int(os.getenv('PORT', '18092'))
received = threading.Event()
disconnected = threading.Event()
evaluated = threading.Event()
done = threading.Event()
categories = ['Problem solving','Communication','Code quality','Complexity analysis','Testing']

def frame(data):
    msg = json.dumps(data).encode()
    size = bytes([len(msg)]) if len(msg) < 126 else b'\x7e' + struct.pack('!H',len(msg))
    return b'\x81' + size + msg

class Provider(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def log_message(self, *args):
        pass

    def respond(self, data):
        self.send_response(200)
        self.send_header('Location','/v1/realtime/calls/test-' + str(uuid4()))
        self.send_header('Content-Length',str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        body = self.rfile.read(int(self.headers['Content-Length']))
        if self.path == '/v1/realtime/calls':
            assert b'v=0' in body and b'"create_response":false' in body
            self.respond(b'v=0')
        elif self.path == '/v1/responses':
            request = json.loads(body)
            evidence = json.loads(request['input'])
            assert not request['store'] and 'cases' not in evidence and 'hints' not in evidence['problem']
            assert len(evidence['verdicts']) == 3
            text = json.dumps({'ratings':[{'category':c,'score':8,'feedback':'Check another boundary.'} for c in categories]})
            self.respond(json.dumps({'id': str(uuid4()),'output':[{'type':'message','content':[{'text':text}]}],
                                      'usage':{'input_tokens':100,'output_tokens':200}}).encode())
            evaluated.set()
        else:
            assert self.path.endswith('/hangup')
            self.respond(b'{}')

    def do_GET(self):
        assert self.path.startswith('/v1/realtime?call_id=')
        key = self.headers['Sec-WebSocket-Key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
        self.send_response(101)
        self.send_header('Upgrade','websocket')
        self.send_header('Connection','Upgrade')
        self.send_header('Sec-WebSocket-Accept',base64.b64encode(hashlib.sha1(key.encode()).digest()).decode())
        self.end_headers()
        self.close_connection = True
        self.connection.settimeout(12)
        a = self.rfile.read(2)
        length = a[1] & 127
        if length == 126:
            length = struct.unpack('!H',self.rfile.read(2))[0]
        mask = self.rfile.read(4)
        msg = bytes(c ^ mask[i%4] for i,c in enumerate(self.rfile.read(length)))
        assert json.loads(msg)['type']=='response.create'
        event = {'type':'response.done','response':{'id':str(uuid4()),'usage':{'input_tokens':100,'output_tokens':30}}}
        self.wfile.write(frame(event) + frame(event))
        if not disconnected.is_set():
            disconnected.set()
            return
        received.set()
        done.wait(30)

def run():
    cookie,csrf = '', ''
    def api(path, payload=None, method='POST', status=200):
        nonlocal cookie,csrf
        headers = {'Cookie':cookie,'X-CSRF-TOKEN':csrf,'Content-Type':'application/json'}
        client = HTTPConnection('127.0.0.1', port,timeout=15)
        client.request(method if payload is not None else 'GET','/api/v1/'+path,
                       json.dumps(payload) if payload is not None else None, headers)
        response = client.getresponse()
        assert response.status == status,(path,response.status)
        data = json.loads(response.read())
        if not cookie:
            cookie = response.getheader('Set-Cookie').split(';')[0]
            csrf = data['csrf']
        client.close()
        return data
    config=api('config')
    assert config['local'] and config['voice']
    options = {'minutes':45,'language':'python'}
    root = 'interviews/' + api('interviews',options)['id']
    tab = api(root+'/control',{})
    offer = {**tab,'sdp':'v=0'}
    api(root+'/voice',offer)
    session = api(root+'/start',{**options,**tab})
    assert disconnected.wait(8)
    draft = {**tab,'revision':0,'source':"print('draft')"}
    assert api(root+'/draft',draft,'PUT')['revision'] == 1
    time.sleep(2.2)
    current = api(root+'/voice',offer)
    assert api(root+'/presence',{**tab,'connection':current['connection'],'ready':True})['connected']
    assert received.wait(8)
    assert api(root)['deadline'] == session['deadline']
    newtab = api(root+'/control',{})
    api(root+'/voice',offer,status=409)
    api(root+'/draft',{**draft,'revision':1},'PUT',409)
    assert api(root+'/start',{**newtab,**options})['revision'] == 1
    api(root+'/finish',{**draft,**newtab,'revision':1})
    for _ in range(100):
        saved = api(root+'/report')
        if saved['state']=='complete':
            break
        time.sleep(.4)
    assert evaluated.is_set() and saved['report']['ai']
    assert all(saved['report']['ratings'][i]['score'] is None for i in (1,3,4))
    print('Passed simulated voice, outage, same-tab reconnect, takeover, final report and missing-evidence rule.')

if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1',18093),Provider) as service:
        threading.Thread(target=service.serve_forever,daemon=True).start()
        try:
            run()
        finally:
            done.set()
            service.shutdown()
