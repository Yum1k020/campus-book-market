import os
import re
import logging
from datetime import datetime, timedelta, timezone
from functools import wraps
from pathlib import Path

import bcrypt
import click
import jwt
import psycopg
from psycopg.rows import dict_row
import psycopg_pool
from psycopg_pool import ConnectionPool
from email_validator import validate_email, EmailNotValidError
from flask import Flask, jsonify, request, g
from flask_cors import CORS
from werkzeug.exceptions import HTTPException

PUBLIC = ('AVAILABLE', 'WAITING')
VALID = ('ACTIVE', 'QUEUED')
ORDER_COLS = 'o.order_id,o.buyer_id,o.listing_id,o.status,o.created_at,o.activated_at,o.expires_at,o.closed_at'


class APIError(Exception):
    def __init__(self, status, code, message):
        self.status, self.code, self.message = status, code, message


def fail(status, code, message):
    raise APIError(status, code, message)


def clean(value):
    if isinstance(value, datetime):
        return value.astimezone(timezone.utc).isoformat()
    if isinstance(value, dict):
        return {k: clean(v) for k, v in value.items()}
    if isinstance(value, list):
        return [clean(v) for v in value]
    return value


def body():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        fail(400, 'INVALID_INPUT', '請提供 JSON 物件。')
    return data


def string(data, key, minimum, maximum):
    value = data.get(key)
    if not isinstance(value, str) or not minimum <= len(value.strip()) <= maximum:
        fail(400, 'INVALID_INPUT', f'{key} 長度須為 {minimum}–{maximum} 字。')
    return value.strip()


def credentials(data, registration=False):
    account = string(data, 'account', 3, 100).lower()
    password = data.get('password')
    if not re.fullmatch(r'[a-z0-9_]{3,100}', account):
        fail(400, 'INVALID_INPUT', '帳號只能包含英文字母、數字與底線。')
    if not isinstance(password, str) or len(password.encode('utf-8')) > 72 or (registration and len(password) < 10):
        fail(400, 'INVALID_INPUT', '密碼至少 10 字，UTF-8 編碼不可超過 72 bytes。')
    return account, password


def listing_data(data):
    name, author = string(data, 'name', 1, 150), string(data, 'author', 1, 100)
    price, condition = data.get('price'), data.get('condition')
    if type(price) is not int or not 0 < price <= 2147483647:
        fail(400, 'INVALID_INPUT', '售價須為正整數新臺幣。')
    if condition not in ('LIKE_NEW', 'GOOD', 'ACCEPTABLE'):
        fail(400, 'INVALID_INPUT', '請選擇有效書況。')
    return name, author, price, condition


def pagination():
    def number(key, default):
        raw = request.args.get(key, str(default))
        if not re.fullmatch('[0-9]+', raw) or len(raw) > 9 or int(raw) < 1:
            fail(400, 'INVALID_PAGINATION', '頁碼及每頁筆數必須為正整數。')
        return int(raw)
    page, size = number('page', 1), number('per_page', 20)
    if size > 100:
        fail(400, 'INVALID_PAGINATION', '每頁最多 100 筆。')
    return page, size


def now(db):
    return db.execute('SELECT clock_timestamp() AS t').fetchone()['t']


def get_listing(db, lid):
    row = db.execute('SELECT * FROM listings WHERE listing_id=%s FOR UPDATE', (lid,)).fetchone()
    if not row:
        fail(404, 'NOT_FOUND', '找不到商品。')
    db.execute('SELECT order_id FROM orders WHERE listing_id=%s ORDER BY order_id FOR UPDATE', (lid,)).fetchall()
    return row


def close_valid(db, lid, timestamp):
    db.execute("UPDATE orders SET status='CANCELLED',closed_at=%s WHERE listing_id=%s AND status IN ('ACTIVE','QUEUED')", (timestamp, lid))


def promote(db, lid, timestamp):
    # All related order rows and listing are already locked. Suspension locks its
    # user before these rows, so an in-flight suspension will cancel any promotion.
    db.execute("UPDATE orders o SET status='CANCELLED',closed_at=%s FROM users u WHERE o.listing_id=%s AND o.buyer_id=u.user_id AND o.status='QUEUED' AND (u.status<>'ACTIVE' OR u.deleted_at IS NOT NULL)", (timestamp, lid))
    candidate = db.execute("SELECT order_id FROM orders WHERE listing_id=%s AND status='QUEUED' ORDER BY created_at,order_id LIMIT 1", (lid,)).fetchone()
    if candidate:
        db.execute("UPDATE orders SET status='ACTIVE',activated_at=%s,expires_at=%s + interval '24 hours' WHERE order_id=%s", (timestamp, timestamp, candidate['order_id']))
    db.execute('UPDATE listings SET status=%s WHERE listing_id=%s', ('WAITING' if candidate else 'AVAILABLE', lid))


def expire_locked(db, lid):
    timestamp = now(db)
    active = db.execute("SELECT * FROM orders WHERE listing_id=%s AND status='ACTIVE'", (lid,)).fetchone()
    if active and timestamp >= active['expires_at']:
        db.execute("UPDATE orders SET status='EXPIRED',closed_at=%s WHERE order_id=%s", (timestamp, active['order_id']))
        promote(db, lid, timestamp)
        return True
    return False


def expire_batch(pool, limit=500):
    with pool.connection() as db, db.transaction():
        if not db.execute('SELECT pg_try_advisory_xact_lock(9009) AS acquired').fetchone()['acquired']:
            return 0
        rows = db.execute("SELECT l.listing_id FROM listings l WHERE l.status='WAITING' AND EXISTS (SELECT 1 FROM orders o WHERE o.listing_id=l.listing_id AND o.status='ACTIVE' AND o.expires_at<=clock_timestamp()) ORDER BY l.listing_id LIMIT %s FOR UPDATE OF l SKIP LOCKED", (limit,)).fetchall()
        count = 0
        for row in rows:
            db.execute('SELECT order_id FROM orders WHERE listing_id=%s ORDER BY order_id FOR UPDATE', (row['listing_id'],)).fetchall()
            count += expire_locked(db, row['listing_id'])
        return count


def create_app(config=None):
    app = Flask(__name__)
    app.config.update(DATABASE_URL=os.environ.get('DATABASE_URL'), JWT_SECRET=os.environ.get('JWT_SECRET'), MAX_CONTENT_LENGTH=16384)
    if config:
        app.config.update(config)
    if not app.config['DATABASE_URL'] or not app.config['JWT_SECRET'] or len(app.config['JWT_SECRET']) < 32:
        raise RuntimeError('DATABASE_URL and a JWT_SECRET of at least 32 characters are required')
    pool = ConnectionPool(app.config['DATABASE_URL'], min_size=2, max_size=32, timeout=20, open=True, kwargs={'row_factory': dict_row, 'options': '-c timezone=UTC -c statement_timeout=15000 -c idle_in_transaction_session_timeout=30000'})
    app.extensions['db_pool'] = pool
    origins = os.environ.get('FRONTEND_ORIGINS', 'http://127.0.0.1:5173').split(',')
    CORS(app, resources={r'/api/*': {'origins': origins}}, allow_headers=['Authorization', 'Content-Type'])

    @app.errorhandler(APIError)
    def api_error(error):
        return jsonify(error_code=error.code, message=error.message), error.status

    @app.errorhandler(psycopg.errors.UniqueViolation)
    def unique_error(error):
        constraint = getattr(error.diag, 'constraint_name', '') or ''
        if constraint == 'idx_unique_live_account':
            return jsonify(error_code='ACCOUNT_TAKEN', message='此帳號已被使用，請換一個帳號。'), 409
        if constraint == 'idx_unique_user_active_queued':
            return jsonify(error_code='DUPLICATE_ORDER', message='你已申請此商品。'), 409
        return jsonify(error_code='CONFLICT', message='資料狀態已改變，請重新整理後再試。'), 409

    @app.errorhandler(psycopg_pool.PoolTimeout)
    def busy_error(error):
        return jsonify(error_code='SERVICE_BUSY', message='系統忙碌中，請稍後再試。'), 503

    @app.errorhandler(HTTPException)
    def http_error(error):
        return jsonify(error_code=f'HTTP_{error.code}', message={404:'找不到資源。',405:'不支援此操作。',413:'資料大小超過限制。'}.get(error.code,'請求無法處理。')), error.code

    @app.errorhandler(Exception)
    def unexpected(error):
        app.logger.exception('Request failed')
        return jsonify(error_code='INTERNAL_ERROR', message='系統暫時無法完成操作，請稍後再試。'), 500

    @app.after_request
    def headers(response):
        response.headers['X-Content-Type-Options'] = 'nosniff'
        response.headers['Referrer-Policy'] = 'strict-origin-when-cross-origin'
        if request.headers.get('Authorization') or request.path.startswith('/api/auth'):
            response.headers['Cache-Control'] = 'no-store'
        return response

    def auth(admin=False, mutate=False, target_user=False):
        def decorate(fn):
            @wraps(fn)
            def wrapped(*args, **kwargs):
                header = request.headers.get('Authorization', '')
                try:
                    if not header.startswith('Bearer '):
                        raise jwt.InvalidTokenError()
                    claims = jwt.decode(header[7:], app.config['JWT_SECRET'], algorithms=['HS256'], options={'require': ['exp', 'iat', 'sub']}, issuer='campus-book-market')
                    uid = int(claims['sub'])
                except (jwt.InvalidTokenError, ValueError, TypeError):
                    fail(401, 'UNAUTHORIZED', '請先登入，或重新登入以更新憑證。')
                with pool.connection() as db, db.transaction():
                    if mutate:
                        ids = sorted(set([uid] + ([kwargs['uid']] if target_user else [])))
                        db.execute('SELECT user_id FROM users WHERE user_id=ANY(%s) ORDER BY user_id FOR UPDATE', (ids,)).fetchall()
                    user = db.execute('SELECT user_id,name,account,role,status,deleted_at FROM users WHERE user_id=%s', (uid,)).fetchone()
                    if not user or user['deleted_at'] is not None:
                        fail(401, 'UNAUTHORIZED', '帳號不存在或已刪除。')
                    if user['status'] != 'ACTIVE':
                        fail(403, 'SUSPENDED', '帳號已停權。')
                    if admin and user['role'] != 'ADMIN':
                        fail(403, 'FORBIDDEN', '需要管理員權限。')
                    g.user, g.db = user, db
                    return fn(*args, **kwargs)
            return wrapped
        return decorate

    def result(data, status=200):
        return jsonify(clean(data)), status

    def page_query(db, select, source, where, params, sort):
        page, size = pagination()
        total = db.execute('SELECT count(*) AS n FROM ' + source + ' WHERE ' + where, params).fetchone()['n']
        items = db.execute('SELECT ' + select + ' FROM ' + source + ' WHERE ' + where + ' ORDER BY ' + sort + ' LIMIT %s OFFSET %s', params + [size, (page - 1) * size]).fetchall()
        return dict(items=items, total_count=total, page=page, per_page=size, total_pages=(total + size - 1)//size)

    @app.get('/api/health')
    def health():
        with pool.connection() as db:
            db.execute('SELECT 1').fetchone()
        return {'status': 'ok'}

    @app.post('/api/auth/register')
    def register():
        data = body()
        name = string(data, 'name', 1, 50)
        account, password = credentials(data, True)
        hashed = bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()
        with pool.connection() as db, db.transaction():
            user = db.execute('INSERT INTO users(name,account,password_hash) VALUES (%s,%s,%s) RETURNING user_id,name,account,role,status', (name, account, hashed)).fetchone()
        return result(user, 201)

    @app.post('/api/auth/login')
    def login():
        account, password = credentials(body())
        with pool.connection() as db:
            user = db.execute('SELECT * FROM users WHERE account=%s AND deleted_at IS NULL', (account,)).fetchone()
        if not user or not bcrypt.checkpw(password.encode(), user['password_hash'].encode()):
            fail(401, 'INVALID_CREDENTIALS', '帳號或密碼錯誤。')
        if user['status'] != 'ACTIVE':
            fail(403, 'SUSPENDED', '帳號已停權。')
        timestamp = datetime.now(timezone.utc)
        token = jwt.encode({'sub': str(user['user_id']), 'iat': timestamp, 'exp': timestamp + timedelta(hours=2), 'iss': 'campus-book-market'}, app.config['JWT_SECRET'], algorithm='HS256')
        return result({'token': token, 'expires_in': 7200, 'user': {k:user[k] for k in ('user_id','name','account','role','status')}})

    @app.get('/api/me')
    @auth()
    def me():
        return result({k:v for k,v in g.user.items() if k != 'deleted_at'})

    @app.get('/api/listings')
    def browse():
        state = request.args.get('status')
        if state and state not in PUBLIC:
            fail(400, 'INVALID_INPUT', '公開清單僅提供販售中或等待交易的商品。')
        clauses, params = ["l.status IN ('AVAILABLE','WAITING')"], []
        if state:
            clauses.append('l.status=%s'); params.append(state)
        keyword = request.args.get('q', '').strip()
        if keyword:
            pattern = '%' + keyword.replace('\\','\\\\').replace('%', '\\%').replace('_', '\\_') + '%'
            clauses.append('(l.name ILIKE %s OR l.author ILIKE %s)'); params.extend([pattern, pattern])
        with pool.connection() as db, db.transaction():
            db.execute('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY')
            data = page_query(db, 'l.*,u.name AS seller_name,(SELECT count(*) FROM orders o WHERE o.listing_id=l.listing_id AND o.status IN (\'ACTIVE\',\'QUEUED\')) AS queue_count', 'listings l JOIN users u ON u.user_id=l.seller_id', ' AND '.join(clauses), params, 'l.created_at DESC,l.listing_id DESC')
        return result(data)

    @app.post('/api/listings')
    @auth(mutate=True)
    def create_listing():
        values = listing_data(body())
        row = g.db.execute('INSERT INTO listings(seller_id,name,author,price,condition) VALUES (%s,%s,%s,%s,%s) RETURNING *', (g.user['user_id'],) + values).fetchone()
        return result(row, 201)

    def own_listing(lid):
        row = get_listing(g.db, lid)
        if row['seller_id'] != g.user['user_id']:
            fail(403, 'FORBIDDEN', '只能操作自己的商品。')
        return row

    @app.patch('/api/listings/<int:lid>')
    @auth(mutate=True)
    def edit_listing(lid):
        row = own_listing(lid)
        if row['status'] != 'AVAILABLE' or g.db.execute("SELECT 1 FROM orders WHERE listing_id=%s AND status IN ('ACTIVE','QUEUED')", (lid,)).fetchone():
            fail(409, 'LISTING_FROZEN', '已有申請或商品已結案，無法修改。')
        data = body()
        values = listing_data({**row, **data})
        return result(g.db.execute('UPDATE listings SET name=%s,author=%s,price=%s,condition=%s WHERE listing_id=%s RETURNING *', values + (lid,)).fetchone())

    @app.post('/api/listings/<int:lid>/cancel')
    @auth(mutate=True)
    def cancel_listing(lid):
        row = own_listing(lid)
        if row['status'] not in PUBLIC:
            fail(409, 'TERMINAL_LISTING', '商品已結案，不能取消。')
        close_valid(g.db, lid, now(g.db))
        return result(g.db.execute("UPDATE listings SET status='CANCELLED' WHERE listing_id=%s RETURNING *", (lid,)).fetchone())

    @app.post('/api/listings/<int:lid>/orders')
    @auth(mutate=True)
    def apply(lid):
        data = body()
        email = string(data, 'contact_email', 3, 254)
        try:
            email = validate_email(email, check_deliverability=False).normalized
        except EmailNotValidError:
            fail(400, 'INVALID_EMAIL', '請填寫有效的聯絡信箱。')
        if len(email) > 254:
            fail(400, 'INVALID_EMAIL', '聯絡信箱不可超過 254 字。')
        row = get_listing(g.db, lid)
        if row['seller_id'] == g.user['user_id']:
            fail(403, 'SELF_PURCHASE', '不能購買自己的商品。')
        if row['status'] not in PUBLIC:
            fail(409, 'TERMINAL_LISTING', '商品已結案，無法申請。')
        # An overdue first place is closed first, so the scheduler lag never blocks a new applicant.
        expire_locked(g.db, lid)
        if g.db.execute("SELECT 1 FROM orders WHERE listing_id=%s AND buyer_id=%s AND status IN ('ACTIVE','QUEUED')", (lid,g.user['user_id'])).fetchone():
            fail(409, 'DUPLICATE_ORDER', '你已申請此商品。')
        state = g.db.execute('SELECT status FROM listings WHERE listing_id=%s', (lid,)).fetchone()['status']
        timestamp = now(g.db)
        active = state == 'AVAILABLE'
        row = g.db.execute('INSERT INTO orders(buyer_id,listing_id,contact_email,status,created_at,activated_at,expires_at) VALUES (%s,%s,%s,%s,%s,%s,%s) RETURNING order_id,buyer_id,listing_id,status,created_at,activated_at,expires_at,closed_at', (g.user['user_id'],lid,email,'ACTIVE' if active else 'QUEUED',timestamp,timestamp if active else None,timestamp+timedelta(hours=24) if active else None)).fetchone()
        if active:
            g.db.execute("UPDATE listings SET status='WAITING' WHERE listing_id=%s", (lid,))
        return result(row, 201)

    @app.post('/api/orders/<int:oid>/cancel')
    @auth(mutate=True)
    def cancel_order(oid):
        order = g.db.execute('SELECT * FROM orders WHERE order_id=%s', (oid,)).fetchone()
        if not order:
            fail(404, 'NOT_FOUND', '找不到申請。')
        if order['buyer_id'] != g.user['user_id']:
            fail(403, 'FORBIDDEN', '只能取消自己的申請。')
        get_listing(g.db, order['listing_id'])
        order = g.db.execute('SELECT * FROM orders WHERE order_id=%s', (oid,)).fetchone()
        if order['status'] not in VALID:
            fail(409, 'TERMINAL_ORDER', '申請已結案。')
        timestamp = now(g.db)
        g.db.execute("UPDATE orders SET status='CANCELLED',closed_at=%s WHERE order_id=%s", (timestamp,oid))
        if order['status'] == 'ACTIVE':
            promote(g.db, order['listing_id'], timestamp)
        return result({'order_id':oid,'status':'CANCELLED'})

    @app.post('/api/listings/<int:lid>/complete')
    @auth(mutate=True)
    def complete(lid):
        row = own_listing(lid)
        oid = body().get('order_id')
        if type(oid) is not int:
            fail(400, 'INVALID_INPUT', '請提供當前申請編號。')
        order = g.db.execute('SELECT * FROM orders WHERE order_id=%s AND listing_id=%s', (oid,lid)).fetchone()
        timestamp = now(g.db)
        if row['status'] != 'WAITING' or not order or order['status'] != 'ACTIVE' or timestamp >= order['expires_at']:
            fail(409, 'STALE_ORDER', '第一順位已改變、到期或結案，請重新整理。')
        g.db.execute("UPDATE orders SET status='COMPLETED',closed_at=%s WHERE order_id=%s", (timestamp,oid))
        close_valid(g.db, lid, timestamp)
        g.db.execute("UPDATE listings SET status='SOLD' WHERE listing_id=%s", (lid,))
        return result({'listing_id':lid,'order_id':oid,'status':'SOLD'})

    @app.get('/api/me/orders')
    @auth()
    def my_orders():
        # A single snapshot gives consistent ranks even while other buyers cancel.
        data = page_query(g.db, ORDER_COLS + ',l.name,l.author,l.price,l.status AS listing_status,u.name AS seller_name,CASE WHEN o.status IN (\'ACTIVE\',\'QUEUED\') THEN (SELECT count(*) FROM orders q WHERE q.listing_id=o.listing_id AND q.status IN (\'ACTIVE\',\'QUEUED\') AND (q.created_at,q.order_id)<=(o.created_at,o.order_id)) END AS position', 'orders o JOIN listings l ON l.listing_id=o.listing_id JOIN users u ON u.user_id=l.seller_id', 'o.buyer_id=%s', [g.user['user_id']], 'o.created_at DESC,o.order_id DESC')
        return result(data)

    @app.get('/api/me/listings')
    @auth()
    def my_listings():
        data = page_query(g.db, 'l.*', 'listings l', 'l.seller_id=%s', [g.user['user_id']], 'l.created_at DESC,l.listing_id DESC')
        for row in data['items']:
            orders = g.db.execute('SELECT ' + ORDER_COLS + ",u.name AS buyer_name,CASE WHEN o.status='ACTIVE' AND o.expires_at>clock_timestamp() THEN o.contact_email END AS contact_email,CASE WHEN o.status IN ('ACTIVE','QUEUED') THEN (SELECT count(*) FROM orders q WHERE q.listing_id=o.listing_id AND q.status IN ('ACTIVE','QUEUED') AND (q.created_at,q.order_id)<=(o.created_at,o.order_id)) END AS position FROM orders o JOIN users u ON u.user_id=o.buyer_id WHERE o.listing_id=%s ORDER BY o.created_at,o.order_id", (row['listing_id'],)).fetchall()
            for order in orders:
                if order['contact_email'] is None:
                    del order['contact_email']
            row['orders'] = orders
        response, status = result(data)
        response.headers['Cache-Control'] = 'no-store'
        return response, status

    @app.get('/api/admin/<resource>')
    @auth(admin=True)
    def admin_query(resource):
        definitions = {
            'users': ('user_id,name,account,role,status,created_at,deleted_at','users','user_id',{'user_id':['user_id'],'status':['status']},('ACTIVE','SUSPENDED')),
            'listings': ('l.*,u.name AS seller_name','listings l JOIN users u ON u.user_id=l.seller_id','l.listing_id',{'user_id':['l.seller_id'],'listing_id':['l.listing_id'],'status':['l.status']},('AVAILABLE','WAITING','SOLD','CANCELLED','REMOVED')),
            'orders': (ORDER_COLS+',l.seller_id,l.name AS listing_name,b.name AS buyer_name,s.name AS seller_name','orders o JOIN listings l ON l.listing_id=o.listing_id JOIN users b ON b.user_id=o.buyer_id JOIN users s ON s.user_id=l.seller_id','o.order_id',{'user_id':['o.buyer_id','l.seller_id'],'listing_id':['o.listing_id'],'status':['o.status']},('ACTIVE','QUEUED','COMPLETED','CANCELLED','EXPIRED'))}
        if resource not in definitions:
            fail(404, 'NOT_FOUND', '找不到資源。')
        columns, source, sort, filters, states = definitions[resource]
        clauses, params = ['TRUE'], []
        for key, targets in filters.items():
            value = request.args.get(key)
            if value:
                if key.endswith('_id'):
                    if not value.isascii() or not value.isdigit() or len(value)>18 or int(value)<1:
                        fail(400, 'INVALID_INPUT', '識別碼必須為正整數。')
                    value = int(value)
                elif value not in states:
                    fail(400, 'INVALID_INPUT', '狀態篩選值不正確。')
                # user_id on orders traces both the buyer and the seller of the listing.
                clauses.append('(' + ' OR '.join(t + '=%s' for t in targets) + ')'); params.extend([value]*len(targets))
        return result(page_query(g.db,columns,source,' AND '.join(clauses),params,sort+' DESC'))

    @app.post('/api/admin/listings/<int:lid>/remove')
    @auth(admin=True, mutate=True)
    def remove(lid):
        row = get_listing(g.db,lid)
        if row['status'] not in PUBLIC:
            fail(409, 'TERMINAL_LISTING', '已結案商品不能移除。')
        close_valid(g.db,lid,now(g.db))
        g.db.execute("UPDATE listings SET status='REMOVED' WHERE listing_id=%s",(lid,))
        return result({'listing_id':lid,'status':'REMOVED'})

    @app.post('/api/admin/users/<int:uid>/suspend')
    @auth(admin=True, mutate=True, target_user=True)
    def suspend(uid):
        user = g.db.execute('SELECT * FROM users WHERE user_id=%s AND deleted_at IS NULL',(uid,)).fetchone()
        if not user:
            fail(404,'NOT_FOUND','找不到使用者。')
        if user['role'] != 'USER':
            fail(403,'FORBIDDEN','不能停權管理員。')
        if user['status'] != 'ACTIVE':
            fail(409,'ALREADY_SUSPENDED','此帳號已停權。')
        g.db.execute("UPDATE users SET status='SUSPENDED' WHERE user_id=%s",(uid,))
        rows = g.db.execute("SELECT l.* FROM listings l WHERE (l.seller_id=%s AND l.status IN ('AVAILABLE','WAITING')) OR EXISTS (SELECT 1 FROM orders o WHERE o.listing_id=l.listing_id AND o.buyer_id=%s AND o.status IN ('ACTIVE','QUEUED')) ORDER BY l.listing_id FOR UPDATE OF l",(uid,uid)).fetchall()
        lids=[row['listing_id'] for row in rows]
        g.db.execute('SELECT order_id FROM orders WHERE listing_id=ANY(%s) ORDER BY listing_id,order_id FOR UPDATE',(lids,)).fetchall()
        timestamp=now(g.db)
        for row in rows:
            lid=row['listing_id']
            if row['seller_id']==uid and row['status'] in PUBLIC:
                close_valid(g.db,lid,timestamp)
                g.db.execute("UPDATE listings SET status='REMOVED' WHERE listing_id=%s",(lid,))
            else:
                active = g.db.execute("SELECT 1 FROM orders WHERE listing_id=%s AND buyer_id=%s AND status='ACTIVE'",(lid,uid)).fetchone()
                g.db.execute("UPDATE orders SET status='CANCELLED',closed_at=%s WHERE listing_id=%s AND buyer_id=%s AND status IN ('ACTIVE','QUEUED')",(timestamp,lid,uid))
                if active:
                    promote(g.db,lid,timestamp)
        return result({'user_id':uid,'status':'SUSPENDED'})

    @app.cli.command('init-db')
    def init_db():
        with pool.connection() as db:
            db.execute((Path(__file__).parent.parent/'database/schema.sql').read_text())
        click.echo('資料表與約束已建立。')

    @app.cli.command('create-admin')
    @click.option('--account', prompt=True)
    @click.option('--name', prompt=True)
    @click.password_option(confirmation_prompt=True)
    def create_admin(account,name,password):
        account,password=credentials({'account':account,'password':password},True)
        name=string({'name':name},'name',1,50)
        with pool.connection() as db:
            db.execute("INSERT INTO users(name,account,password_hash,role) VALUES (%s,%s,%s,'ADMIN')",(name,account,bcrypt.hashpw(password.encode(),bcrypt.gensalt()).decode()))
        click.echo('管理員已建立。')

    @app.cli.command('expire-orders')
    def expire_orders():
        click.echo(str(expire_batch(pool)))

    return app
