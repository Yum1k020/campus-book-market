"""Run only on a disposable *_test database; seeds 10k listings / 50k orders.
HTTP benchmark requires a separate API instance pointed at the same database.
Usage: TEST_DATABASE_URL=... JWT_SECRET=... python benchmark.py --seconds 300 --url http://127.0.0.1:5001

Each of the 200 simulated users keeps one persistent HTTP connection (as a browser does).
Opening a fresh TCP connection per request exhausts the client's ephemeral ports at
~1,000 req/s; those client-side socket errors are not server responses and are reported
separately as transport_errors, never counted as HTTP 5xx.
"""
import argparse
import http.client
import json
import os
import random
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone, timedelta
from pathlib import Path
from urllib.parse import urlsplit
import bcrypt
import jwt
import psycopg

parser = argparse.ArgumentParser()
parser.add_argument('--seconds', type=int, default=300)
parser.add_argument('--url', default='http://127.0.0.1:5001')
parser.add_argument('--output', default='docs/benchmark-result.json')
args = parser.parse_args()
url = os.environ['TEST_DATABASE_URL']
if not url.split('?')[0].endswith('_test'):
    raise RuntimeError('Benchmark database must end in _test')
with psycopg.connect(url) as db:
    db.execute((Path(__file__).resolve().parent.parent / 'database/schema.sql').read_text())
    db.execute('TRUNCATE orders,listings,users RESTART IDENTITY CASCADE')
    hashed = bcrypt.hashpw(b'benchmark-only-password', bcrypt.gensalt(rounds=4)).decode()
    db.execute("INSERT INTO users(name,account,password_hash) SELECT 'Benchmark '||i,'benchmark_'||i,%s FROM generate_series(1,201) i", (hashed,))
    db.execute("INSERT INTO listings(seller_id,name,author,price,condition,status) SELECT 1,'Database Systems '||i,'Campus Author',300,'GOOD',CASE WHEN i<=5000 THEN 'WAITING' ELSE 'AVAILABLE' END FROM generate_series(1,10000) i")
    db.execute("INSERT INTO orders(buyer_id,listing_id,contact_email,status,activated_at,expires_at) SELECT j+1,l,'benchmark@example.com',CASE WHEN j=1 THEN 'ACTIVE' ELSE 'QUEUED' END,CASE WHEN j=1 THEN now() END,CASE WHEN j=1 THEN now()+interval '24 hours' END FROM generate_series(1,5000) l CROSS JOIN generate_series(1,10) j")

target = urlsplit(args.url)
Connection = http.client.HTTPSConnection if target.scheme == 'https' else http.client.HTTPConnection
stop = time.monotonic() + args.seconds
started = time.monotonic()
READS = ['/api/listings?page=1', '/api/listings?q=Database&status=WAITING&page=2', '/api/me/orders', '/api/me/listings', '/api/listings?q=systems%201&page=1']


def visitor(i):
    observations = []
    uid = i + 2
    t = datetime.now(timezone.utc)
    token = jwt.encode({'sub': str(uid), 'iat': t, 'exp': t + timedelta(hours=2), 'iss': 'campus-book-market'}, os.environ['JWT_SECRET'], algorithm='HS256')
    headers = {'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'}
    conn = Connection(target.hostname, target.port, timeout=30)
    rng = random.Random(i)

    def call(method, path, payload=None, kind='read'):
        nonlocal conn
        begin = time.monotonic()
        try:
            conn.request(method, path, body=json.dumps(payload) if payload is not None else None, headers=headers)
            response = conn.getresponse()
            data = response.read()
            code = response.status
        except Exception as error:  # client transport failure, not a server response
            conn.close()
            conn = Connection(target.hostname, target.port, timeout=30)
            observations.append((kind, time.monotonic() - begin, 'transport', type(error).__name__))
            return None, None
        observations.append((kind, time.monotonic() - begin, code, None))
        return code, data

    n = 0
    while time.monotonic() < stop:
        if n % 10 == 9:
            # Write mix: queue on a random listing, then cancel (exercises row locks and promotion).
            lid = rng.randint(1, 10000)
            code, data = call('POST', f'/api/listings/{lid}/orders', {'contact_email': f'bench{uid}@example.com'}, 'write')
            if code == 201:
                call('POST', f"/api/orders/{json.loads(data)['order_id']}/cancel", {}, 'write')
        else:
            call('GET', READS[n % len(READS)])
        n += 1
        time.sleep(.2)
    conn.close()
    return observations


with ThreadPoolExecutor(max_workers=200) as executor:
    rows = [r for batch in executor.map(visitor, range(200)) for r in batch]
responses = [r for r in rows if r[2] != 'transport']
reads = sorted(r[1] for r in responses if r[0] == 'read')
writes = sorted(r[1] for r in responses if r[0] == 'write')


def p95(values):
    return round(values[max(0, int(len(values) * .95) - 1)] * 1000, 2) if values else None


result = {
    'seconds': round(time.monotonic() - started, 2),
    'concurrent_clients': 200,
    'initial_listings': 10000,
    'initial_orders': 50000,
    'requests': len(rows),
    'read_p95_ms': p95(reads),
    'write_p95_ms': p95(writes),
    'http_5xx': sum(isinstance(r[2], int) and r[2] >= 500 for r in responses),
    'http_5xx_ratio': sum(isinstance(r[2], int) and r[2] >= 500 for r in responses) / max(1, len(rows)),
    'status_codes': dict(Counter(str(r[2]) for r in responses)),
    'transport_errors': dict(Counter(r[3] for r in rows if r[2] == 'transport')),
    'hardware': 'Local macOS; not the specified 4 vCPU / 8 GB certification environment',
    'scope': '90% public/personal queries, 10% apply+cancel writes; 409 on write means the random listing was already applied to by this user',
}
Path(args.output).write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
print(json.dumps(result, ensure_ascii=False))
