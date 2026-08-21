import sys
import time
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from mocap_select import select

BASE = 'http://mocap.cs.cmu.edu/subjects'
OUT = Path(__file__).resolve().parent.parent / 'mocap' / 'raw'


def grab(url, dest):
    if dest.exists() and dest.stat().st_size > 0:
        return False
    req = urllib.request.Request(url, headers={'User-Agent': 'atarichan-pose-build/1.0'})
    with urllib.request.urlopen(req, timeout=60) as r:
        dest.write_bytes(r.read())
    time.sleep(0.3)
    return True


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    picks = select()
    subjects = sorted({m['subject'] for m in picks})

    for n, s in enumerate(subjects, 1):
        name = f'{s:02d}'
        try:
            fetched = grab(f'{BASE}/{name}/{name}.asf', OUT / f'{name}.asf')
            print(f'[asf {n}/{len(subjects)}] {name} {"fetched" if fetched else "cached"}', flush=True)
        except Exception as exc:
            print(f'[asf {n}/{len(subjects)}] {name} FAILED {exc}', flush=True)

    ok = fail = 0
    for n, m in enumerate(picks, 1):
        name = f'{m["subject"]:02d}'
        trial = f'{m["trial"]:02d}'
        dest = OUT / f'{name}_{trial}.amc'
        try:
            grab(f'{BASE}/{name}/{name}_{trial}.amc', dest)
            ok += 1
        except Exception as exc:
            fail += 1
            print(f'[amc {n}/{len(picks)}] {name}_{trial} FAILED {exc}', flush=True)
        if n % 20 == 0:
            print(f'[amc {n}/{len(picks)}] ok={ok} fail={fail}', flush=True)

    print(f'done: {ok} motions, {fail} failures', flush=True)


if __name__ == '__main__':
    main()
