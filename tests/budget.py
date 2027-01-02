"""A simulated budget allows a single 30 minute reservation. No OpenAI requests are sent."""
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection
from json import loads,dumps
import os
import subprocess

container = os.environ['ROUNDSTRIDE_TEST_CONTAINER']
assert container.startswith('roundstride-kotlin-check-')
port = int(os.environ['PORT'])

def call(path,headers=None,body=None):
    con=HTTPConnection('127.0.0.1',port,timeout=12)
    con.request('POST' if body is not None else 'GET','/api/v1/'+path,dumps(body) if body is not None else None,headers or {})
    response=con.getresponse()
    result=response.status,loads(response.read()),response.getheader('Set-Cookie')
    con.close()
    return result

def session():
    status,cfg,cookie=call('config')
    assert status==200 and cfg['local'] and cfg['voice']
    return {'Cookie':cookie.split(';')[0],'Content-Type':'application/json','X-CSRF-TOKEN':cfg['csrf']}

def prepare(headers):
    return call('interviews',headers,dict(minutes=30,language='java'))[0]

people=[session() for _ in range(3)]
with ThreadPoolExecutor(3) as pool:
    status=list(pool.map(prepare,people))
assert sorted(status)==[200,503,503],status
for person in people:
    assert call('me',person)[1]['eligible']
assert prepare(people[status.index(200)])==200
print('Passed atomic monthly budget reservation, duplicate setup and unchanged weekly allowance.')

def sql(query):
    subprocess.run(['docker','exec',container,'psql','-XAt','-v','ON_ERROR_STOP=1','-U','prep',
                    '-d','budget','-c',query],stdout=subprocess.DEVNULL,check=True)

winner = people[status.index(200)]
next_user = people[status.index(503)]
path = 'interviews/' + call('interviews',winner,dict(minutes=30,language='java'))[1]['id']
tab = call(path+'/control',winner,{})[1]
assert call(path+'/abandon',winner,tab)[1]['released']
sql("""insert into provider_usage(event_id,interview_id,model,units,cost)
       values('sample',gen_random_uuid(),'simulation','{}',1.60)""")
assert prepare(next_user)==503
sql("update provider_usage set charged_at=date_trunc('month',now())-interval '1 hour'")
with open(os.environ['PAUSE_FILE'],'x'):
    assert prepare(next_user)==503
os.rename(os.environ['PAUSE_FILE'],os.environ['PAUSE_FILE']+'.lifted')
assert prepare(next_user)==200
assert call('me',next_user)[1]['eligible']
print('Passed current and previous UTC month charges and pausing admissions without restarting.')
