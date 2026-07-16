#!/usr/bin/env python3
"""Live monitor for the Redis ticker-cache warm/repopulation process.

Polls the backend's lightweight admin ``cache-status`` endpoint at a fixed
interval and renders a live, updating view of repopulation progress: current
key count, growth since start, instantaneous and average keys/min, memory
usage, elapsed time, and an ETA against a target key count.

Why the lightweight endpoint? During a warm the backend's web workers are busy
with slow Yahoo-Finance fetches. ``cache-status`` only touches Redis
(``DBSIZE`` + ``INFO memory``), so it stays responsive and does not compete for
workers the way ``ticker-info`` / ``two-asset-analysis`` (cache-miss = Yahoo
fetch) would. A cache-miss probe is available behind ``--check-ticker`` but is
off by default for exactly this reason.

Usage
-----
    python3 scripts/monitor_warm_cache.py                 # sensible defaults
    python3 scripts/monitor_warm_cache.py -i 10 -t 3400   # 10s poll, target 3400 keys
    python3 scripts/monitor_warm_cache.py --check-ticker AAPL,MSFT

Config resolution (first found wins):
    --admin-key ARG  >  env ADMIN_API_KEY  >  backend/.env ADMIN_API_KEY
    --url ARG        >  env BACKEND_URL     >  built-in default

Press Ctrl-C to stop; a final summary is printed.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import signal
import sys
import time
import urllib.error
import urllib.request
from collections import deque
from datetime import datetime, timedelta

DEFAULT_URL = "https://portfolio-navigator-wizard.fly.dev"
CACHE_STATUS_PATH = "/api/v1/portfolio/cache-status"
TWO_ASSET_PATH = "/api/v1/portfolio/two-asset-analysis"

# ANSI helpers (auto-disabled when output is not a TTY)
_TTY = sys.stdout.isatty()


def c(code: str, text: str) -> str:
    return f"\033[{code}m{text}\033[0m" if _TTY else text


BOLD = lambda s: c("1", s)
GREEN = lambda s: c("32", s)
YELLOW = lambda s: c("33", s)
RED = lambda s: c("31", s)
CYAN = lambda s: c("36", s)
DIM = lambda s: c("2", s)


def find_admin_key(cli_key: str | None) -> str | None:
    if cli_key:
        return cli_key
    if os.environ.get("ADMIN_API_KEY"):
        return os.environ["ADMIN_API_KEY"]
    # Fall back to backend/.env relative to repo root (script lives in scripts/)
    here = os.path.dirname(os.path.abspath(__file__))
    env_path = os.path.join(here, os.pardir, "backend", ".env")
    try:
        with open(env_path, encoding="utf-8") as fh:
            for line in fh:
                m = re.match(r"^\s*ADMIN_API_KEY\s*=\s*(.*)\s*$", line)
                if m:
                    return m.group(1).strip().strip('"').strip("'")
    except OSError:
        pass
    return None


def http_get_json(url: str, headers: dict, timeout: float) -> tuple[int, dict | None, str | None]:
    """Return (status_code, parsed_json_or_none, error_or_none). status 0 => no response."""
    req = urllib.request.Request(url, headers=headers, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            body = resp.read().decode("utf-8", "replace")
            try:
                return resp.status, json.loads(body), None
            except json.JSONDecodeError:
                return resp.status, None, f"non-JSON body: {body[:120]}"
    except urllib.error.HTTPError as e:
        return e.code, None, f"HTTP {e.code}"
    except (urllib.error.URLError, OSError) as e:
        # OSError covers socket.timeout (Py3.9), ConnectionError, and DNS/reset errors.
        reason = getattr(e, "reason", e)
        return 0, None, f"{type(e).__name__}: {reason}"


def mem_to_mb(mem: str) -> float | None:
    """Parse '3.83M' / '256.00K' / '1.02G' into MB."""
    if not isinstance(mem, str):
        return None
    m = re.match(r"^([0-9.]+)\s*([KMGB]?)", mem.strip())
    if not m:
        return None
    val = float(m.group(1))
    unit = m.group(2)
    return {"K": val / 1024, "M": val, "G": val * 1024, "B": val / (1024 * 1024), "": val}.get(unit, val)


def fmt_duration(seconds: float) -> str:
    seconds = int(seconds)
    h, rem = divmod(seconds, 3600)
    m, s = divmod(rem, 60)
    if h:
        return f"{h}h{m:02d}m{s:02d}s"
    if m:
        return f"{m}m{s:02d}s"
    return f"{s}s"


def check_ticker(url: str, ticker1: str, ticker2: str, timeout: float) -> str:
    q = f"{TWO_ASSET_PATH}?ticker1={ticker1}&ticker2={ticker2}"
    status, _, err = http_get_json(url + q, {}, timeout)
    if status == 200:
        return GREEN(f"{ticker1}/{ticker2}=OK")
    if status == 404:
        return YELLOW(f"{ticker1}/{ticker2}=miss")
    return RED(f"{ticker1}/{ticker2}={err or status}")


def main() -> int:
    ap = argparse.ArgumentParser(description="Live monitor for Redis ticker-cache warm progress.")
    ap.add_argument("-i", "--interval", type=float, default=15.0, help="Poll interval seconds (default 15).")
    ap.add_argument("-t", "--target", type=int, default=None,
                    help="Target key count for %% complete + ETA (optional).")
    ap.add_argument("-u", "--url", default=os.environ.get("BACKEND_URL", DEFAULT_URL), help="Backend base URL.")
    ap.add_argument("--admin-key", default=None, help="Admin API key (else env / backend/.env).")
    ap.add_argument("--timeout", type=float, default=15.0, help="Per-request timeout seconds (default 15).")
    ap.add_argument("--check-ticker", default=None,
                    help="Comma-separated ticker pair to probe each poll, e.g. AAPL,MSFT (adds worker load).")
    ap.add_argument("--log", default=None, help="Append raw poll lines to this file.")
    ap.add_argument("--max-polls", type=int, default=None, help="Stop after N polls (default: run until Ctrl-C).")
    args = ap.parse_args()

    admin_key = find_admin_key(args.admin_key)
    if not admin_key:
        print(RED("ERROR: no admin key. Pass --admin-key, set ADMIN_API_KEY, or ensure backend/.env has it."))
        return 2

    url = args.url.rstrip("/")
    headers = {"X-Admin-Key": admin_key}
    pair = None
    if args.check_ticker:
        parts = [p.strip().upper() for p in args.check_ticker.split(",") if p.strip()]
        if len(parts) == 2:
            pair = (parts[0], parts[1])

    print(BOLD(f"🔎 Monitoring {url}{CACHE_STATUS_PATH}"))
    print(DIM(f"   interval={args.interval}s  target={args.target or '—'}  "
              f"probe={'/'.join(pair) if pair else 'off'}  (Ctrl-C to stop)\n"))

    start_t = time.time()
    start_keys: int | None = None
    prev_keys: int | None = None
    prev_t: float | None = None
    rate_window: deque[tuple[float, int]] = deque(maxlen=8)  # (t, keys) for smoothed rate
    peak_keys = 0
    poll = 0
    stop = {"flag": False}

    def handle_sigint(_sig, _frame):
        stop["flag"] = True

    signal.signal(signal.SIGINT, handle_sigint)

    log_fh = open(args.log, "a", encoding="utf-8") if args.log else None

    try:
        while not stop["flag"]:
            if args.max_polls is not None and poll >= args.max_polls:
                break
            poll += 1
            now = time.time()
            status, data, err = http_get_json(url + CACHE_STATUS_PATH, headers, args.timeout)
            ts = datetime.now().strftime("%H:%M:%S")

            if status != 200 or not data:
                line = f"[{ts}] poll#{poll}  {RED('status ' + (str(status) if status else 'no-response'))}  {DIM(err or '')}"
                print(line)
                if log_fh:
                    log_fh.write(f"{ts} poll#{poll} ERROR status={status} {err}\n")
                    log_fh.flush()
                _sleep(args.interval, stop)
                continue

            keys = int(data.get("keys", 0))
            mem = data.get("used_memory", "?")
            mem_mb = mem_to_mb(mem)
            peak_keys = max(peak_keys, keys)

            if start_keys is None:
                start_keys = keys
            rate_window.append((now, keys))

            # instantaneous rate (since previous poll)
            inst_rate = None
            if prev_keys is not None and prev_t is not None and now > prev_t:
                inst_rate = (keys - prev_keys) / (now - prev_t) * 60.0
            # smoothed rate over window
            avg_rate = None
            if len(rate_window) >= 2:
                t0, k0 = rate_window[0]
                if now > t0:
                    avg_rate = (keys - k0) / (now - t0) * 60.0

            gained = keys - start_keys
            elapsed = now - start_t

            parts = [
                f"[{ts}]",
                BOLD(f"keys={CYAN(str(keys))}"),
                f"Δstart={GREEN('+' + str(gained)) if gained >= 0 else RED(str(gained))}",
            ]
            if inst_rate is not None:
                parts.append(f"now={inst_rate:5.1f}/min")
            if avg_rate is not None:
                parts.append(f"avg={avg_rate:5.1f}/min")
            parts.append(f"mem={mem}")
            parts.append(DIM(f"t={fmt_duration(elapsed)}"))

            if args.target:
                pct = 100.0 * keys / args.target if args.target else 0
                parts.append(BOLD(f"{pct:5.1f}%"))
                if avg_rate and avg_rate > 0.5 and keys < args.target:
                    eta_min = (args.target - keys) / avg_rate
                    eta_clock = (datetime.now() + timedelta(minutes=eta_min)).strftime("%H:%M")
                    parts.append(YELLOW(f"ETA~{fmt_duration(eta_min * 60)} (~{eta_clock})"))
                elif keys >= args.target:
                    parts.append(GREEN("TARGET REACHED"))

            if pair:
                parts.append(check_ticker(url, pair[0], pair[1], args.timeout))

            print("  ".join(parts))
            if log_fh:
                log_fh.write(f"{ts} poll#{poll} keys={keys} mem={mem} gained={gained}\n")
                log_fh.flush()

            prev_keys, prev_t = keys, now
            _sleep(args.interval, stop)

    finally:
        if log_fh:
            log_fh.close()

    # Final summary
    elapsed = time.time() - start_t
    gained = (peak_keys - start_keys) if start_keys is not None else 0
    overall = (gained / elapsed * 60.0) if elapsed > 0 else 0
    print()
    print(BOLD("── Summary ──────────────────────────────"))
    print(f"  polls           : {poll}")
    print(f"  start keys      : {start_keys}")
    print(f"  peak keys       : {peak_keys}")
    print(f"  keys gained     : {GREEN('+' + str(gained))}")
    print(f"  elapsed         : {fmt_duration(elapsed)}")
    print(f"  overall rate    : {overall:.1f} keys/min")
    if args.target and peak_keys >= args.target:
        print(f"  {GREEN('target reached ✔')}")
    return 0


def _sleep(interval: float, stop: dict) -> None:
    """Sleep in small slices so Ctrl-C is responsive."""
    end = time.time() + interval
    while time.time() < end and not stop["flag"]:
        time.sleep(min(0.25, end - time.time()))


if __name__ == "__main__":
    sys.exit(main())
