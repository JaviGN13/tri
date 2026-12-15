"""Hourly price, stock and promotion monitor (Price Intelligence, Stock Monitoring, Promotion Intelligence).

Each retailer has one source in ``sources.py``. Only sources the retailer allows are requested; the others
are listed with the reason and the legitimate route that is pending, so a gap is never read as "no stock".
"""
