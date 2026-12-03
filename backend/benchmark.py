"""Run only on a disposable *_test database; seeds 10k listings / 50k orders.
HTTP benchmark requires a separate API instance pointed at the same database.
Usage: TEST_DATABASE_URL=... python benchmark.py --seconds 300 --url http://127.0.0.1:5001
"""
import argparse
import os
import json
import time
import statistics
import urllib.request
import urllib.error
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime,timezone,timedelta
from pathlib import Path
import bcrypt
import jwt
import psycopg

parser=argparse.ArgumentParser()
parser.add_argument('--seconds',type=int,default=300)
parser.add_argument('--url',default='http://127.0.0.1:5001')
parser.add_argument('--output',default='docs/benchmark-result.json')
args=parser.parse_args()
url=os.environ['TEST_DATABASE_URL']
if not url.split('?')[0].endswith('_test'):raise RuntimeError('Benchmark database must end in _test')
with psycopg.connect(url) as db:
    db.execute((Path(__file__).parent.parent/'database/schema.sql').read_text())
    db.execute('TRUNCATE orders,listings,users RESTART IDENTITY CASCADE')
    hashed=bcrypt.hashpw(b'benchmark-only-password',bcrypt.gensalt(rounds=4)).decode()
    db.execute("INSERT INTO users(name,account,password_hash) SELECT 'Benchmark '||i,'benchmark_'||i,%s FROM generate_series(1,201) i",(hashed,))
    db.execute("INSERT INTO listings(seller_id,name,author,price,condition,status) SELECT 1,'Database Systems '||i,'Campus Author',300,'GOOD',CASE WHEN i<=5000 THEN 'WAITING' ELSE 'AVAILABLE' END FROM generate_series(1,10000) i")
    db.execute("INSERT INTO orders(buyer_id,listing_id,contact_email,status,activated_at,expires_at) SELECT j+1,l,'benchmark@example.com',CASE WHEN j=1 THEN 'ACTIVE' ELSE 'QUEUED' END,CASE WHEN j=1 THEN now() END,CASE WHEN j=1 THEN now()+interval '24 hours' END FROM generate_series(1,5000) l CROSS JOIN generate_series(1,10) j")
stop=time.monotonic()+args.seconds
started=time.monotonic()
def visitor(i):
    observations=[]
    t=datetime.now(timezone.utc)
    token=jwt.encode({'sub':str(i+2),'iat':t,'exp':t+timedelta(hours=2),'iss':'campus-book-market'},os.environ['JWT_SECRET'],algorithm='HS256')
    paths=['/api/listings?page=1','/api/listings?q=Database&status=WAITING&page=2','/api/me/orders']
    n=0
    while time.monotonic()<stop:
        begin=time.monotonic()
        req=urllib.request.Request(args.url+paths[n%3],headers={'Authorization':'Bearer '+token})
        try:
            with urllib.request.urlopen(req,timeout=30) as response:
                response.read();code=response.status
        except urllib.error.HTTPError as e:code=e.code
        except Exception:code=599
        observations.append((time.monotonic()-begin,code));n+=1
        time.sleep(.2)
    return observations
with ThreadPoolExecutor(max_workers=200) as executor:
    rows=[r for batch in executor.map(visitor,range(200)) for r in batch]
latencies=sorted(r[0] for r in rows)
result={'seconds':round(time.monotonic()-started,2),'concurrent_clients':200,'initial_listings':10000,'initial_orders':50000,'requests':len(rows),'p95_ms':round(latencies[int(len(rows)*.95)-1]*1000,2),'http_5xx_ratio':sum(code>=500 for _,code in rows)/len(rows),'http_non_200':sum(code!=200 for _,code in rows),'hardware':'Local macOS; not the specified 4 vCPU / 8 GB certification environment','scope':'HTTP query load; transaction concurrency is separately covered by TC-15 and TC-16'}
Path(args.output).write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')
print(json.dumps(result,ensure_ascii=False))
