import sys, math
import numpy as np
from PIL import Image, ImageDraw
sys.path.insert(0, 'research/tools')
from mocap_asf import parse_asf, parse_amc, forward_kinematics
from mocap_retarget import retarget, ORDER

BONES = [(0,1),(0,2),(0,3),(2,4),(4,6),(3,5),(5,7),(8,10),(9,11),(10,12),(12,14),(11,13),(13,15),(10,11)]
RADII = [15,30,15,15,15,15,15,15,10,10,15,15,15,15,15,15]
COLORS = ['#3498DB','#2980B9','#F5B041','#EC7063','#F39C12','#E74C3C','#D35400','#C0392B',
          '#58D68D','#AF7AC5','#2ECC71','#9B59B6','#27AE60','#8E44AD','#1E8449','#6C3483']

bones = parse_asf(sys.argv[1])
frames = parse_amc(sys.argv[2])
picks = [int(i) for i in np.linspace(0, len(frames) - 1, 6)]

S = 300
sheet = Image.new('RGB', (S * len(picks), S), (255, 255, 255))
for n, fi in enumerate(picks):
    mapped = retarget(forward_kinematics(bones, frames[fi]))
    pts = np.array([mapped[k] for k in ORDER])
    centre = pts.mean(axis=0)
    rel = pts - centre
    span = max(np.abs(rel[:, 0]).max(), np.abs(rel[:, 1]).max()) * 2.3
    k = S / span
    proj = [(S/2 + p[0]*k, S/2 - p[1]*k) for p in rel]
    img = Image.new('RGB', (S, S), (252, 252, 252))
    dr = ImageDraw.Draw(img)
    for a, b in BONES:
        dr.line([proj[a], proj[b]], fill=(52, 73, 94), width=2)
    for i in sorted(range(16), key=lambda i: -rel[i][2]):
        x, y = proj[i]
        r = max(RADII[i] * k, 2)
        dr.ellipse([x-r, y-r, x+r, y+r], fill=COLORS[i])
    dr.text((5, 5), f'frame {fi}', fill=(0, 0, 0))
    sheet.paste(img, (S*n, 0))
sheet.save(sys.argv[3])
print('wrote', sys.argv[3])
