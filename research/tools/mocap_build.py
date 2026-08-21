import json
import random
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from mocap_asf import parse_asf, parse_amc, forward_kinematics
from mocap_retarget import retarget, ORDER
from mocap_select import select

RAW = HERE.parent / 'mocap' / 'raw'
OUT = HERE.parent.parent / "public" / "data" / "poses.json"

FRAME_STEP = 8
PER_TRIAL_CAP = 20
TARGET_POSES = 320
BLAND_PERCENTILE = 45
CATEGORY_CAP = {'locomotion': 12, 'climb': 22}
UP = np.array([0.0, 1.0, 0.0])

JOINT_WEIGHTS = np.array([
    0.3, 1.5, 1.0, 1.0, 2.0, 2.0, 3.0, 3.0,
    0.5, 0.5, 1.0, 1.0, 2.0, 2.0, 3.0, 3.0,
])
WEIGHT_SUM = JOINT_WEIGHTS.sum()


def weighted_distance(a, b):
    d = np.linalg.norm(a.reshape(-1, 3) - b.reshape(-1, 3), axis=1)
    return float((d * JOINT_WEIGHTS).sum() / WEIGHT_SUM)


def weighted_distances(bank, sig):
    d = np.linalg.norm(bank.reshape(len(bank), -1, 3) - sig.reshape(-1, 3), axis=2)
    return (d * JOINT_WEIGHTS).sum(axis=1) / WEIGHT_SUM


def canonicalise(mapped):
    hip_axis = mapped['hipL'] - mapped['hipR']
    angle = np.arctan2(hip_axis[2], hip_axis[0])
    c, s = np.cos(-angle), np.sin(-angle)
    rot = np.array([[c, 0.0, s], [0.0, 1.0, 0.0], [-s, 0.0, c]])
    return {k: rot @ v for k, v in mapped.items()}


def signature(mapped):
    return np.concatenate([mapped[n] for n in ORDER])


def gather():
    picks = select()
    skeletons = {}
    candidates = []

    for m in picks:
        subject = f'{m["subject"]:02d}'
        amc = RAW / f'{subject}_{m["trial"]:02d}.amc'
        asf = RAW / f'{subject}.asf'
        if not amc.exists() or not asf.exists():
            continue
        if subject not in skeletons:
            skeletons[subject] = parse_asf(asf)
        bones = skeletons[subject]

        try:
            frames = parse_amc(amc)
        except Exception:
            continue

        picked = 0
        for i in range(0, len(frames), FRAME_STEP):
            if picked >= PER_TRIAL_CAP:
                break
            try:
                mapped = retarget(forward_kinematics(bones, frames[i]))
            except Exception:
                continue
            if mapped is None:
                continue
            mapped = canonicalise(mapped)
            sig = signature(mapped)
            if not np.all(np.isfinite(sig)):
                continue
            candidates.append({
                'mapped': mapped,
                'sig': sig,
                'trial': f'{subject}_{m["trial"]:02d}',
                'category': m['category'],
                'desc': m['desc'],
            })
            picked += 1

    return candidates


def diversify(candidates, threshold):
    kept = []
    kept_sigs = np.zeros((0, len(ORDER) * 3))
    per_trial = {}
    per_category = {}
    for c in candidates:
        if per_trial.get(c['trial'], 0) >= 5:
            continue
        cap = CATEGORY_CAP.get(c['category'])
        if cap is not None and per_category.get(c['category'], 0) >= cap:
            continue
        if len(kept_sigs) and weighted_distances(kept_sigs, c['sig']).min() < threshold:
            continue
        kept.append(c)
        kept_sigs = np.vstack([kept_sigs, c['sig']])
        per_trial[c['trial']] = per_trial.get(c['trial'], 0) + 1
        per_category[c['category']] = per_category.get(c['category'], 0) + 1
    return kept


def build_entry(mapped, rng):
    pts = np.array([mapped[n] for n in ORDER])
    centre = pts.mean(axis=0)
    radius = float(np.max(np.linalg.norm(pts - centre, axis=1))) + 30.0
    distance = radius * rng.uniform(1.8, 3.2)
    fov = round(rng.uniform(32, 58), 1)
    eye = centre + np.array([0.0, 0.0, distance])
    return {
        'joints': [[round(float(c), 2) for c in p] for p in pts],
        'camera': [round(float(c), 2) for c in eye],
        'target': [round(float(c), 2) for c in centre],
        'fov': fov,
        'yaw': 0.0,
        'pitch': 90.0,
    }


def main():
    print('gathering frames...', flush=True)
    candidates = gather()
    print(f'candidate poses: {len(candidates)}', flush=True)

    rng = random.Random(11)

    bank = np.array([c['sig'] for c in candidates])
    mean_pose = bank.mean(axis=0)
    for c in candidates:
        c['energy'] = weighted_distance(c['sig'], mean_pose)

    energies = np.array([c['energy'] for c in candidates])
    floor = np.percentile(energies, BLAND_PERCENTILE)
    candidates = [c for c in candidates if c['energy'] >= floor]
    candidates.sort(key=lambda c: -c['energy'])
    print(f'after dropping the blandest {BLAND_PERCENTILE}%: {len(candidates)} candidates', flush=True)

    low, high = 1.0, 400.0
    kept = candidates
    for _ in range(24):
        mid = (low + high) / 2
        kept = diversify(candidates, mid)
        if len(kept) > TARGET_POSES:
            low = mid
        else:
            high = mid
        if abs(len(kept) - TARGET_POSES) <= 4:
            break
    print(f'kept {len(kept)} poses at threshold {mid:.1f}', flush=True)

    counts = {}
    for c in kept:
        counts[c['category']] = counts.get(c['category'], 0) + 1
    for k in sorted(counts):
        print(f'  {k:12} {counts[k]}')

    rng.shuffle(kept)
    entries = [build_entry(c['mapped'], rng) for c in kept]
    data = {
        'source': 'CMU Graphics Lab Motion Capture Database (mocap.cs.cmu.edu)',
        'licence': 'free to copy, modify and redistribute',
        'jointNames': ORDER,
        'models': entries,
    }
    OUT.write_text(json.dumps(data, separators=(',', ':')))
    print(f'wrote {OUT} ({OUT.stat().st_size // 1024} KB)')


if __name__ == '__main__':
    main()
