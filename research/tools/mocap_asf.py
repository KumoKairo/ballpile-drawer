import re
import numpy as np

def euler_to_matrix(rx, ry, rz):
    cx, sx = np.cos(rx), np.sin(rx)
    cy, sy = np.cos(ry), np.sin(ry)
    cz, sz = np.cos(rz), np.sin(rz)
    mx = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
    my = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    mz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return mz @ my @ mx


class Bone:
    def __init__(self, name):
        self.name = name
        self.direction = np.zeros(3)
        self.length = 0.0
        self.axis = np.zeros(3)
        self.dof = []
        self.children = []
        self.parent = None
        self.C = np.eye(3)
        self.Cinv = np.eye(3)

    def finalise(self):
        self.C = euler_to_matrix(*np.deg2rad(self.axis))
        self.Cinv = np.linalg.inv(self.C)


def parse_asf(path):
    text = open(path, encoding='utf-8', errors='ignore').read()
    bones = {}

    root = Bone('root')
    root.finalise()
    bones['root'] = root

    body = re.search(r':bonedata(.*?):hierarchy', text, re.S)
    for block in re.findall(r'begin(.*?)end', body.group(1), re.S):
        bone = Bone('')
        for line in block.strip().splitlines():
            parts = line.split()
            if not parts:
                continue
            key = parts[0]
            if key == 'name':
                bone.name = parts[1]
            elif key == 'direction':
                bone.direction = np.array([float(v) for v in parts[1:4]])
            elif key == 'length':
                bone.length = float(parts[1])
            elif key == 'axis':
                bone.axis = np.array([float(v) for v in parts[1:4]])
            elif key == 'dof':
                bone.dof = parts[1:]
        bone.finalise()
        bones[bone.name] = bone

    tree = re.search(r':hierarchy(.*)', text, re.S).group(1)
    for line in tree.splitlines():
        parts = line.split()
        if len(parts) < 2 or parts[0] in ('begin', 'end'):
            continue
        parent = bones.get(parts[0])
        if parent is None:
            continue
        for child in parts[1:]:
            if child in bones:
                bones[child].parent = parent
                parent.children.append(bones[child])

    return bones


def parse_amc(path):
    frames = []
    current = None
    for line in open(path, encoding='utf-8', errors='ignore'):
        line = line.strip()
        if not line or line.startswith('#') or line.startswith(':'):
            continue
        parts = line.split()
        if len(parts) == 1 and parts[0].isdigit():
            current = {}
            frames.append(current)
        elif current is not None:
            current[parts[0]] = [float(v) for v in parts[1:]]
    return frames


AXIS_INDEX = {'rx': 0, 'ry': 1, 'rz': 2}


def forward_kinematics(bones, frame, own_rotation=True):
    positions = {}
    matrices = {}

    root = bones['root']
    values = frame.get('root', [0, 0, 0, 0, 0, 0])
    positions['root'] = np.array(values[:3])
    matrices['root'] = root.C @ euler_to_matrix(*np.deg2rad(values[3:6])) @ root.Cinv

    def walk(bone):
        for child in bone.children:
            angles = np.zeros(3)
            supplied = frame.get(child.name, [])
            for value, axis in zip(supplied, child.dof):
                if axis in AXIS_INDEX:
                    angles[AXIS_INDEX[axis]] = value
            local = child.C @ euler_to_matrix(*np.deg2rad(angles)) @ child.Cinv
            matrices[child.name] = matrices[bone.name] @ local
            driver = matrices[child.name] if own_rotation else matrices[bone.name]
            positions[child.name] = positions[bone.name] + driver @ (
                child.direction * child.length
            )
            walk(child)

    walk(root)
    return positions
