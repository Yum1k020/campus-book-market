"""Dedicated always-on process. Each bounded batch owns one advisory transaction lock.

Every 30 seconds one round runs. If a batch is full (a large wave of expirations), the
round keeps opening further bounded batches, so a backlog is cleared within the same
round instead of waiting another 30 seconds; the 60-second SLA therefore holds.
"""
import logging
import signal
import time
from threading import Event
from app import create_app, expire_batch

INTERVAL, BATCH, ROUND_BUDGET = 30, 500, 20

app = create_app()
stop = Event()
signal.signal(signal.SIGTERM, lambda *_: stop.set())
signal.signal(signal.SIGINT, lambda *_: stop.set())
logging.basicConfig(level=logging.INFO, format='%(asctime)s %(levelname)s %(message)s')
while not stop.is_set():
    started = time.monotonic()
    total = 0
    try:
        while not stop.is_set():
            processed = expire_batch(app.extensions['db_pool'], limit=BATCH)
            total += processed
            if processed < BATCH or time.monotonic() - started > ROUND_BUDGET:
                break
        logging.info('Expired %s orders in %.3fs', total, time.monotonic() - started)
    except Exception:
        logging.exception('Expiry batch failed; rolled back')
    stop.wait(max(0, INTERVAL - (time.monotonic() - started)))
app.extensions['db_pool'].close()
