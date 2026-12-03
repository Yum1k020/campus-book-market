"""Dedicated always-on process. Each bounded batch owns one advisory transaction lock."""
import logging
import signal
import time
from threading import Event
from app import create_app, expire_batch

app = create_app()
stop = Event()
signal.signal(signal.SIGTERM, lambda *_: stop.set())
signal.signal(signal.SIGINT, lambda *_: stop.set())
while not stop.is_set():
    started = time.monotonic()
    try:
        processed = expire_batch(app.extensions['db_pool'], limit=500)
        app.logger.info('Expired %s orders in %.3fs', processed, time.monotonic()-started)
    except Exception:
        logging.exception('Expiry batch failed; rolled back')
    stop.wait(max(0, 30-(time.monotonic()-started)))
app.extensions['db_pool'].close()
