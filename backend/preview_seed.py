"""Development-only representative books; never run automatically in production."""
import os
import secrets
import bcrypt
from app import create_app
app=create_app()
url=app.config['DATABASE_URL']
if not url.split('?')[0].endswith('_preview'):raise RuntimeError('Use a dedicated *_preview database')
with app.extensions['db_pool'].connection() as db:
    seller=db.execute("INSERT INTO users(name,account,password_hash) VALUES ('校園書友','preview_seller',%s) RETURNING user_id",(bcrypt.hashpw(secrets.token_bytes(32),bcrypt.gensalt()).decode(),)).fetchone()['user_id']
    for name,author,price,condition in [('資料庫系統概論','Ramez Elmasri',350,'GOOD'),('微積分 Calculus','James Stewart',420,'LIKE_NEW'),('人類大歷史','Yuval Noah Harari',180,'GOOD'),('設計的心理學','Don Norman',240,'ACCEPTABLE')]:
        db.execute('INSERT INTO listings(seller_id,name,author,price,condition) VALUES (%s,%s,%s,%s,%s)',(seller,name,author,price,condition))
app.extensions['db_pool'].close()
