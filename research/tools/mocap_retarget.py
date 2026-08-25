import numpy as np

HEAD_LEN = 71.0
SHOULDER_OFF = 63.6
UPPER_ARM = 81.35
FOREARM = 81.35
THIGH = 125.0
SHIN = 125.0
HIP_HALF = 37.0
WAIST_HALF = 32.0
WAIST_DROP = 0.6
BASE_LIFT = 0.75

END = {
    'base': 'thorax',
    'head': 'head',
    'shoulderL': 'lclavicle',
    'shoulderR': 'rclavicle',
    'elbowL': 'lhumerus',
    'elbowR': 'rhumerus',
    'handL': 'lradius',
    'handR': 'rradius',
    'hipL': 'lhipjoint',
    'hipR': 'rhipjoint',
    'kneeL': 'lfemur',
    'kneeR': 'rfemur',
    'footL': 'ltibia',
    'footR': 'rtibia',
}


def unit(v):
    n = np.linalg.norm(v)
    return v / n if n > 1e-9 else np.array([0.0, 1.0, 0.0])


def retarget(positions):
    raw = {k: np.asarray(positions[v], dtype=float) for k, v in END.items()}

    thigh = np.linalg.norm(raw['kneeL'] - raw['hipL'])
    if thigh < 1e-6:
        return None
    scale = THIGH / thigh
    raw = {k: v * scale for k, v in raw.items()}

    shoulder_mid = (raw['shoulderL'] + raw['shoulderR']) / 2
    base = raw['base'] + (shoulder_mid - raw['base']) * BASE_LIFT
    out = {'base': np.zeros(3)}

    out['head'] = unit(raw['head'] - base) * HEAD_LEN

    for side in ('L', 'R'):
        shoulder = unit(raw['shoulder' + side] - base) * SHOULDER_OFF
        elbow = shoulder + unit(raw['elbow' + side] - raw['shoulder' + side]) * UPPER_ARM
        hand = elbow + unit(raw['hand' + side] - raw['elbow' + side]) * FOREARM
        out['shoulder' + side] = shoulder
        out['elbow' + side] = elbow
        out['hand' + side] = hand

    pelvis = (raw['hipL'] + raw['hipR']) / 2 - base
    lateral = unit(raw['hipL'] - raw['hipR'])

    for side, sign in (('L', 1.0), ('R', -1.0)):
        hip = pelvis + lateral * (HIP_HALF * sign)
        knee = hip + unit(raw['knee' + side] - raw['hip' + side]) * THIGH
        foot = knee + unit(raw['foot' + side] - raw['knee' + side]) * SHIN
        out['hip' + side] = hip
        out['knee' + side] = knee
        out['foot' + side] = foot
        out['waist' + side] = pelvis * WAIST_DROP + lateral * (WAIST_HALF * sign)

    return out


ORDER = [
    'base', 'head', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR',
    'handL', 'handR', 'waistL', 'waistR', 'hipL', 'hipR',
    'kneeL', 'kneeR', 'footL', 'footR',
]


def to_joint_list(mapped):
    return [[round(float(c), 2) for c in mapped[name]] for name in ORDER]


def pose_signature(mapped):
    return np.concatenate([mapped[n] for n in ORDER])
