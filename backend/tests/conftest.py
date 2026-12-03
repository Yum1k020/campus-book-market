import os
import sys
from pathlib import Path
import bcrypt
import jwt
import psycopg
import pytest
from datetime import datetime,timedelta,timezone
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from app import create_app

URL=os.environ.get('TEST_DATABASE_URL','postgresql://localhost:55432/campus_book_test')
SECRET='test-only-signing-secret-at-least-32-characters'

@pytest.fixture(scope='session')
def application():
    # Safety: tests only run against a database whose name ends in _test.
    if not URL.split('?')[0].endswith('_test'):
        raise RuntimeError('Use a dedicated database ending in _test')
    with psycopg.connect(URL) as db:
        db.execute((Path(__file__).resolve().parents[2]/'database/schema.sql').read_text())
    app=create_app({'TESTING':True,'DATABASE_URL':URL,'JWT_SECRET':SECRET})
    yield app
    app.extensions['db_pool'].close()

@pytest.fixture
def env(application):
    pool=application.extensions['db_pool']
    with pool.connection() as db:
        db.execute('TRUNCATE orders,listings,users RESTART IDENTITY CASCADE')
        hashed=bcrypt.hashpw(b'password123',bcrypt.gensalt(rounds=4)).decode()
        for account,role in [('seller','USER'),('buyer_a','USER'),('buyer_b','USER'),('buyer_c','USER'),('admin','ADMIN')]:
            db.execute('INSERT INTO users(name,account,password_hash,role) VALUES (%s,%s,%s,%s)',(account,account,hashed,role))
    class Environment:
        app=application
        def token(self,uid):
            t=datetime.now(timezone.utc)
            return jwt.encode({'sub':str(uid),'iat':t,'exp':t+timedelta(hours=2),'iss':'campus-book-market'},SECRET,algorithm='HS256')
        def request(self,method,path,uid=None,data=None):
            with application.test_client() as client:
                return client.open('/api'+path,method=method,json=data,headers={'Authorization':'Bearer '+self.token(uid)} if uid else {})
        def listing(self,seller=1,**extra):
            response=self.request('POST','/listings',seller,{'name':'Database Systems','author':'A. Lin','price':300,'condition':'GOOD',**extra})
            assert response.status_code==201,response.json
            return response.json['listing_id']
        def apply(self,lid,uid=2):
            response=self.request('POST',f'/listings/{lid}/orders',uid,{'contact_email':f'buyer{uid}@example.com'})
            assert response.status_code==201,response.json
            return response.json['order_id']
        def sql(self,query,params=()):
            with pool.connection() as db:
                cur=db.execute(query,params or None)
                return cur.fetchall() if cur.description else None
        def expire(self,oid):
            self.sql("UPDATE orders SET activated_at=now()-interval '25 hours',expires_at=now()-interval '1 hour' WHERE order_id=%s",(oid,))
    obj=Environment()
    obj.pool=pool
    yield obj
