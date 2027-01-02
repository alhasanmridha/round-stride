"""Race starts and force an expired session on a disposable development cluster."""
import os
import subprocess
from concurrent.futures import ThreadPoolExecutor
from time import sleep
from journey import api, local_account

container = os.environ["ROUNDSTRIDE_TEST_CONTAINER"]
assert container.startswith("roundstride-kotlin-check-")
def sql(query):
    return subprocess.check_output(['docker','exec',container,'psql','-XAt','-v','ON_ERROR_STOP=1','-U','prep',
                                    '-d','roundstride','-c',query],text=True).strip()

options = dict(minutes=45,language='python')
accounts = [local_account() for _ in range(4)]
def prepare(token):
    try:
        return api('interviews',options,token=token)
    except AssertionError as error:
        assert error.args[0][1] == 503, error
        return None

with ThreadPoolExecutor(4) as pool:
    sessions = list(pool.map(prepare, accounts))
assert sessions.count(None) == 1
waiting = accounts[sessions.index(None)]
assert api('me',token=waiting)['eligible']
active = []
for token, session in zip(accounts,sessions):
    if session:
        path='interviews/'+session['id']
        tab = api(path+'/control',{},token=token)
        start = api(path+'/start',{**tab,**options},token=token)
        assert api(path+'/draft',{**tab,'source':"print('final')",'revision':0},'PUT',token=token)['revision']==1
        active.append((token,path,tab))
assert prepare(waiting) is None
case_id = active[0][1].split('/')[-1]
sql(f"update interviews set deadline=now()-interval '1 second' where id='{case_id}'")
for _ in range(12):
    if api(active[0][1],token=active[0][0])['state'] in ('scoring','complete'):
        break
    sleep(.5)
assert prepare(waiting)
for token,path,tab in active[1:]:
    api(path+'/finish',{**tab,'source':"print('final')",'revision':1},token=token)
for token,path,tab in active:
    for _ in range(180):
        result = api(path+'/report',token=token)
        if result['state']=='complete':
            break
        sleep(.5)
    assert result['state']=='complete' and result['source']=="print('final')"
    assert len(api('interviews',token=token))==1
    api(path+'/report',token=waiting,status=404)
sql("update interviews set created_at=now()-interval '6 minutes' where state='preparing'")
sleep(2)
assert sql("select count(*) from interviews where state='preparing'") == '0'
print('Passed competing starts, three overlapping sessions, timeout, capacity release, scoring and setup expiry.')
