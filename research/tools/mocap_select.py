import json
import random
from pathlib import Path

INDEX = Path(__file__).resolve().parent.parent / 'mocap' / 'cmu_index.json'

QUOTAS = [
    ('dance', ['dance', 'salsa'], 22),
    ('martial', ['kick', 'punch', 'box', 'martial'], 16),
    ('sports', ['basketball', 'soccer', 'golf', 'tennis', 'baseball', 'bowling', 'frisbee'], 16),
    ('acrobatic', ['cartwheel', 'handstand', 'breakdance', 'flip', 'acrobat', 'swing'], 10),
    ('ground', ['sit', 'kneel', 'crouch', 'lie', 'lying'], 16),
    ('climb', ['climb'], 10),
    ('stretch', ['stretch', 'yoga', 'exercise'], 10),
    ('jump', ['jump', 'leap', 'hop'], 12),
    ('mime', ['pantomime', 'gesture', 'wash', 'sweep', 'pick up', 'reach', 'throw', 'catch'], 16),
    ('locomotion', ['walk', 'run', 'stairs', 'navigate'], 12),
]


def select(seed=7):
    data = json.load(open(INDEX))
    motions = data['motions']
    rng = random.Random(seed)
    taken = set()
    chosen = []

    for name, keys, quota in QUOTAS:
        pool = [
            m for m in motions
            if (m['subject'], m['trial']) not in taken
            and any(k in m['desc'].lower() for k in keys)
        ]
        rng.shuffle(pool)
        by_subject = {}
        picked = []
        for m in pool:
            if len(picked) >= quota:
                break
            if by_subject.get(m['subject'], 0) >= 3:
                continue
            by_subject[m['subject']] = by_subject.get(m['subject'], 0) + 1
            picked.append(m)
            taken.add((m['subject'], m['trial']))
        for m in picked:
            m['category'] = name
        chosen.extend(picked)

    return chosen


if __name__ == '__main__':
    picks = select()
    counts = {}
    for m in picks:
        counts[m['category']] = counts.get(m['category'], 0) + 1
    print(f'selected {len(picks)} trials from {len({m["subject"] for m in picks})} subjects')
    for k, v in counts.items():
        print(f'  {k:12} {v}')
    print()
    for m in picks[:10]:
        print(f'  {m["subject"]:>3}_{m["trial"]:<3} [{m["category"]:10}] {m["desc"][:60]}')
