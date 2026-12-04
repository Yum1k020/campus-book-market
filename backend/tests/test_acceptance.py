from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from datetime import timedelta
import jwt
import psycopg
import pytest
from app import expire_batch
from conftest import SECRET


def test_tc01_duplicate_registration(env):
    r=env.request('POST','/auth/register',data={'name':'A','account':'BUYER_A','password':'password123','role':'ADMIN'})
    assert r.status_code==409
    r=env.request('POST','/auth/register',data={'name':'D','account':'BUYER_D','password':'password123','role':'ADMIN'})
    assert r.status_code==201 and r.json['role']=='USER' and r.json['account']=='buyer_d'


def test_tc02_login(env):
    assert env.request('POST','/auth/login',data={'account':'buyer_a','password':'wrong'}).status_code==401
    r=env.request('POST','/auth/login',data={'account':'BUYER_A','password':'password123'})
    claims=jwt.decode(r.json['token'],SECRET,algorithms=['HS256'])
    assert r.status_code==200 and claims['exp']-claims['iat']==7200


def test_tc03_listing(env):
    lid=env.listing(seller_id=2)
    row=env.sql('SELECT * FROM listings WHERE listing_id=%s',(lid,))[0]
    assert row['seller_id']==1 and row['status']=='AVAILABLE'


def test_tc04_no_auth(env):
    assert env.request('GET','/me/orders').status_code==401


def test_tc05_queue(env):
    lid=env.listing()
    for uid in (2,3,4):env.apply(lid,uid)
    rows=env.sql('SELECT * FROM orders ORDER BY created_at,order_id')
    assert [r['status'] for r in rows]==['ACTIVE','QUEUED','QUEUED']
    assert rows[0]['expires_at']-rows[0]['activated_at']==timedelta(hours=24)
    assert rows[1]['activated_at'] is None and rows[1]['expires_at'] is None
    assert env.request('GET','/me/orders',4).json['items'][0]['position']==3


def test_tc06_cancellation(env):
    lid=env.listing();a=env.apply(lid);b=env.apply(lid,3);c=env.apply(lid,4)
    assert env.request('POST',f'/orders/{a}/cancel',2).status_code==200
    before=env.sql('SELECT * FROM orders WHERE order_id=%s',(b,))[0]
    assert before['status']=='ACTIVE' and before['expires_at']-before['activated_at']==timedelta(hours=24)
    assert env.request('POST',f'/orders/{c}/cancel',4).status_code==200
    assert env.sql('SELECT expires_at FROM orders WHERE order_id=%s',(b,))[0]['expires_at']==before['expires_at']


def test_tc07_expiry_idempotency(env):
    lid=env.listing();a=env.apply(lid);b=env.apply(lid,3);env.expire(a)
    assert expire_batch(env.pool)==1
    before=env.sql('SELECT * FROM orders WHERE order_id=%s',(b,))[0]
    assert expire_batch(env.pool)==0
    assert env.sql('SELECT * FROM orders WHERE order_id=%s',(b,))[0]==before
    assert env.sql('SELECT status FROM orders WHERE order_id=%s',(a,))[0]['status']=='EXPIRED'


def test_tc08_complete(env):
    lid=env.listing();a=env.apply(lid);env.apply(lid,3)
    assert env.request('POST',f'/listings/{lid}/complete',1,{'order_id':a}).status_code==200
    assert [x['status'] for x in env.sql('SELECT status FROM orders ORDER BY order_id')]==['COMPLETED','CANCELLED']
    assert all(x['closed_at'] for x in env.sql('SELECT closed_at FROM orders'))
    assert env.request('POST',f'/listings/{lid}/orders',4,{'contact_email':'c@example.com'}).status_code==409
    assert env.request('POST',f'/listings/{lid}/cancel',1).status_code==409


@pytest.mark.parametrize('expiry',[False,True])
def test_tc09_available_again(env,expiry):
    lid=env.listing();a=env.apply(lid)
    if expiry:env.expire(a);expire_batch(env.pool)
    else:env.request('POST',f'/orders/{a}/cancel',2)
    assert env.sql('SELECT status FROM listings')[0]['status']=='AVAILABLE'


def test_tc10_duplicate_self(env):
    lid=env.listing()
    assert env.request('POST',f'/listings/{lid}/orders',1,{'contact_email':'a@example.com'}).status_code==403
    env.apply(lid)
    assert env.request('POST',f'/listings/{lid}/orders',2,{'contact_email':'a@example.com'}).status_code==409
    assert len(env.sql('SELECT * FROM orders'))==1


def test_tc11_edit(env):
    lid=env.listing()
    assert env.request('PATCH',f'/listings/{lid}',1,{'price':400}).status_code==200
    assert env.request('PATCH',f'/listings/{lid}',2,{'price':500}).status_code==403
    env.apply(lid)
    assert env.request('PATCH',f'/listings/{lid}',1,{'price':600}).status_code==409
    assert env.sql('SELECT price FROM listings')[0]['price']==400


def test_tc12_cancel_remove(env):
    for route,uid,status in [('cancel',1,'CANCELLED'),('remove',5,'REMOVED')]:
        lid=env.listing();env.apply(lid);env.apply(lid,3)
        path=f'/listings/{lid}/{route}' if uid==1 else f'/admin/listings/{lid}/remove'
        assert env.request('POST',path,uid).status_code==200
        assert env.sql('SELECT status FROM listings WHERE listing_id=%s',(lid,))[0]['status']==status
        assert all(o['status']=='CANCELLED' for o in env.sql('SELECT status FROM orders WHERE listing_id=%s',(lid,)))


def test_tc13_suspend(env):
    own=env.listing(2);env.apply(own,3)
    other=env.listing();env.apply(other,2);env.apply(other,4)
    history=env.listing();done=env.apply(history,2);env.request('POST',f'/listings/{history}/complete',1,{'order_id':done})
    assert env.request('POST','/admin/users/2/suspend',5).status_code==200
    assert env.request('GET','/me/orders',2).status_code==403
    assert env.sql('SELECT status FROM listings WHERE listing_id=%s',(own,))[0]['status']=='REMOVED'
    assert env.sql("SELECT buyer_id FROM orders WHERE listing_id=%s AND status='ACTIVE'",(other,))[0]['buyer_id']==4
    assert env.sql('SELECT status FROM orders WHERE order_id=%s',(done,))[0]['status']=='COMPLETED'
    assert env.request('POST','/admin/users/5/suspend',5).status_code==403


def test_tc14_permissions_search(env):
    lid=env.listing();env.apply(lid)
    hidden=env.listing();env.request('POST',f'/listings/{hidden}/cancel',1)
    assert env.request('GET','/listings?q=DATABASE').json['total_count']==1
    assert env.request('GET','/me/orders',3).json['items']==[]
    assert env.request('GET','/admin/orders',2).status_code==403
    response=env.request('GET','/admin/users',5)
    assert response.status_code==200 and 'password_hash' not in response.get_data(as_text=True)
    assert env.request('POST','/orders/1/cancel',3).status_code==403
    assert env.request('GET','/admin/orders?user_id=abc',5).status_code==400


def test_tc15_two_hundred_simultaneous(env):
    lid=env.listing()
    env.sql("INSERT INTO users(name,account,password_hash) SELECT 'Load '||i,'load_'||i,(SELECT password_hash FROM users LIMIT 1) FROM generate_series(1,200) i")
    uids=[r['user_id'] for r in env.sql("SELECT user_id FROM users WHERE account LIKE 'load_%'")]
    barrier=Barrier(200)
    def buy(uid):
        barrier.wait()
        return env.request('POST',f'/listings/{lid}/orders',uid,{'contact_email':f'load{uid}@example.com'}).status_code
    with ThreadPoolExecutor(max_workers=200) as executor:
        codes=list(executor.map(buy,uids))
    assert codes==[201]*200
    assert {r['status']:r['n'] for r in env.sql('SELECT status,count(*) n FROM orders GROUP BY status')}=={'ACTIVE':1,'QUEUED':199}
    assert env.sql('SELECT status FROM listings')[0]['status']=='WAITING'


def test_tc16_expiry_vs_completion(env):
    lid=env.listing();a=env.apply(lid);b=env.apply(lid,3);env.expire(a)
    barrier=Barrier(2)
    def expire():barrier.wait();return expire_batch(env.pool)
    def complete():barrier.wait();return env.request('POST',f'/listings/{lid}/complete',1,{'order_id':a}).status_code
    with ThreadPoolExecutor(2) as executor:
        f=executor.submit(expire);g=executor.submit(complete)
        assert g.result()==409;f.result()
    expire_batch(env.pool)
    assert env.sql('SELECT status FROM orders WHERE order_id=%s',(b,))[0]['status']=='ACTIVE'
    assert env.request('POST',f'/listings/{lid}/complete',1,{'order_id':a}).status_code==409


def test_tc17_soft_delete(env):
    env.sql('UPDATE users SET deleted_at=now() WHERE user_id=2')
    env.sql("UPDATE users SET status='SUSPENDED' WHERE user_id=3")
    r=env.request('POST','/auth/register',data={'name':'new','account':'buyer_a','password':'password123'})
    assert r.status_code==201 and r.json['user_id']!=2
    assert env.request('GET','/me/orders',2).status_code==401
    assert env.request('POST','/auth/register',data={'name':'new','account':'buyer_b','password':'password123'}).status_code==409


def test_tc18_same_timestamp(env):
    lid=env.listing();a=env.apply(lid)
    env.sql("INSERT INTO orders(buyer_id,listing_id,contact_email,created_at) VALUES (3,%s,'b@example.com','2026-01-01'),(4,%s,'c@example.com','2026-01-01')",(lid,lid))
    env.request('POST',f'/orders/{a}/cancel',2)
    assert env.sql("SELECT buyer_id FROM orders WHERE status='ACTIVE'")[0]['buyer_id']==3


def test_tc19_scheduler_locks(env):
    l1=env.listing();a=env.apply(l1);env.apply(l1,3);env.expire(a)
    l2=env.listing();b=env.apply(l2);env.apply(l2,3);env.expire(b)
    with env.pool.connection() as db, db.transaction():
        db.execute('SELECT 1 FROM listings WHERE listing_id=%s FOR UPDATE',(l1,))
        assert expire_batch(env.pool)==1
        assert expire_batch(env.pool)==0
    assert expire_batch(env.pool)==1
    with env.pool.connection() as db,db.transaction():
        db.execute('SELECT pg_advisory_xact_lock(9009)')
        assert expire_batch(env.pool)==0
    assert len(env.sql("SELECT * FROM orders WHERE status='ACTIVE'"))==2


def test_tc20_email_visibility(env):
    lid=env.listing();a=env.apply(lid);env.apply(lid,3)
    response=env.request('GET','/me/listings',1)
    orders=response.json['items'][0]['orders']
    assert orders[0]['contact_email']=='buyer2@example.com' and 'contact_email' not in orders[1]
    assert response.headers['Cache-Control']=='no-store'
    for route,uid in [('/listings',None),('/me/orders',2),('/me/orders',3),('/admin/orders',5)]:
        assert 'contact_email' not in env.request('GET',route,uid).get_data(as_text=True)
    env.request('POST',f'/orders/{a}/cancel',2)
    orders=env.request('GET','/me/listings',1).json['items'][0]['orders']
    assert 'contact_email' not in orders[0] and orders[1]['contact_email']=='buyer3@example.com'
    env.expire(orders[1]['order_id'])
    assert all('contact_email' not in o for o in env.request('GET','/me/listings',1).json['items'][0]['orders'])


def test_tc21_pagination(env):
    for i in range(21):env.listing(name=f'Matching {i}')
    r=env.request('GET','/listings?q=matching&page=2').json
    assert r['total_count']==21 and r['total_pages']==2 and len(r['items'])==1
    r=env.request('GET','/listings?q=matching&page=3').json
    assert r['items']==[] and r['page']==3 and r['total_count']==21
    for query in ['per_page=101','per_page=0','page=-1','page=abc','page=1.2']:
        assert env.request('GET','/listings?'+query).status_code==400
    assert env.request('GET','/listings?q=nonexistent').json['total_pages']==0


@pytest.mark.parametrize('data',[{'price':0},{'price':1.5},{'price':True},{'name':' '},{'author':''},{'condition':'BAD'}])
def test_invalid_listing_rolls_back(env,data):
    r=env.request('POST','/listings',1,{'name':'Book','author':'A','price':1,'condition':'GOOD',**data})
    assert r.status_code==400 and not env.sql('SELECT * FROM listings')


def test_invalid_email_and_database_guards(env):
    lid=env.listing()
    assert env.request('POST',f'/listings/{lid}/orders',2,{'contact_email':'not-an-email'}).status_code==400
    with pytest.raises(psycopg.errors.CheckViolation):env.sql("UPDATE listings SET status='WAITING' WHERE listing_id=%s",(lid,))
    with pytest.raises(psycopg.errors.CheckViolation):env.sql('DELETE FROM listings WHERE listing_id=%s',(lid,))
    assert env.sql('SELECT status FROM listings')[0]['status']=='AVAILABLE'


def test_conflict_messages_are_specific(env):
    r=env.request('POST','/auth/register',data={'name':'A','account':'Seller','password':'password123'})
    assert r.status_code==409 and r.json['error_code']=='ACCOUNT_TAKEN' and r.json['message']
    lid=env.listing();env.apply(lid)
    r=env.request('POST',f'/listings/{lid}/orders',2,{'contact_email':'a@example.com'})
    assert r.status_code==409 and r.json['error_code']=='DUPLICATE_ORDER'


def test_admin_filters(env):
    lid=env.listing();env.apply(lid,3)
    for path in ['/admin/users?status=BOGUS','/admin/listings?status=ACTIVE','/admin/orders?status=SOLD']:
        r=env.request('GET',path,5)
        assert r.status_code==400 and r.json['error_code']=='INVALID_INPUT'
    # user_id on orders traces both the buyer (3) and the seller (1) of the listing.
    assert env.request('GET','/admin/orders?user_id=3',5).json['total_count']==1
    assert env.request('GET','/admin/orders?user_id=1',5).json['total_count']==1
    assert env.request('GET','/admin/orders?user_id=2',5).json['total_count']==0
    assert env.request('GET','/admin/users?status=SUSPENDED',5).json['total_count']==0


def test_overdue_first_place_does_not_block_reapply(env):
    # The scheduler has not run yet; applying closes the overdue ACTIVE order in the same transaction.
    lid=env.listing();a=env.apply(lid);env.expire(a)
    r=env.request('POST',f'/listings/{lid}/orders',2,{'contact_email':'again@example.com'})
    assert r.status_code==201 and r.json['status']=='ACTIVE'
    assert env.sql('SELECT status FROM orders WHERE order_id=%s',(a,))[0]['status']=='EXPIRED'
    assert env.request('POST',f'/listings/{lid}/complete',1,{'order_id':a}).status_code==409


def test_failed_request_leaves_no_partial_update(env):
    # B re-applies while A's first place is overdue: the expiry promotes B, then the
    # duplicate check fails with 409, so the whole transaction (expiry included) rolls back.
    lid=env.listing();a=env.apply(lid);b=env.apply(lid,3);env.expire(a)
    assert env.request('POST',f'/listings/{lid}/orders',3,{'contact_email':'b@example.com'}).status_code==409
    assert [r['status'] for r in env.sql('SELECT status FROM orders ORDER BY order_id')]==['ACTIVE','QUEUED']
    assert env.sql('SELECT status FROM listings')[0]['status']=='WAITING'
