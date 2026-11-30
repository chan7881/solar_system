"""ESA SCIFLEET 모델(OBJ + 질감 zip)을 glb로 — textures/probes/models/rosetta.glb · marsexpress.glb.

원본: 원본/probes/models/rosetta/(rosetta.obj, textures/…) · 원본/probes/models/mars_express/(mars_express.obj, mars_express_textures/4K/…)
  받기: https://scifleet.esa.int/downloads/rosetta/ · …/mars_express/ 의 .obj와 _textures.zip(풀어 둔다)
원본 단위가 m가 아니라서 가장 긴 변(태양 전지판 끝에서 끝)을 실제 길이로 맞춘다. 색 질감만 1024px JPEG로 넣는다.
NASA 모델(glb)은 받은 그대로 쓴다(textures/출처.md).

실행: python -I tools/make_probe_models.py
"""
import io
from pathlib import Path
import numpy as np
import trimesh
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / '원본' / 'probes' / 'models'
OUT = ROOT / 'textures' / 'probes' / 'models'
SPEC = {  # 결과: (obj, 색 질감, 가장 긴 변 m)
    'rosetta': ('rosetta/rosetta.obj', 'rosetta/textures/rosetta_blinn3SG_AlbedoTransparency4.png', 32.0),
    'marsexpress': ('mars_express/mars_express.obj', 'mars_express/mars_express_textures/4K/T_SM_MarsExpress_2_BaseColor_4K_2.png', 12.0),
}

for key, (obj, tex, span) in SPEC.items():
    s = trimesh.load(SRC / obj, force='mesh', process=False)
    s.apply_translation(-s.bounds.mean(0))
    s.apply_scale(span / (s.bounds[1] - s.bounds[0]).max())
    b = io.BytesIO()
    Image.open(SRC / tex).convert('RGB').resize((1024, 1024), Image.LANCZOS).save(b, 'JPEG', quality=85)
    b.seek(0)
    mat = trimesh.visual.material.PBRMaterial(baseColorTexture=Image.open(b), metallicFactor=0.3, roughnessFactor=0.6)
    s.visual = trimesh.visual.TextureVisuals(uv=s.visual.uv, material=mat)
    OUT.mkdir(parents=True, exist_ok=True)
    s.export(OUT / f'{key}.glb')
    print(key, np.round(s.extents, 2), (OUT / f'{key}.glb').stat().st_size)
