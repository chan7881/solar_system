"""탐사선 glb → textures/probes/baked/<이름>.bin (꼭짓점·법선·uv·가려진 정도 AO). 형식은 src/craft.js가 읽는다.

굽는 계산은 브라우저가 한다(tools/bake_probes.html). 실행: python tools/bake_probes.py
→ 브라우저로 http://127.0.0.1:8732/tools/bake_probes.html?names=dawn,lro (빼면 전부). 끝나면 제목이 「끝」.
질감이 든 모형은 색 질감도 textures/probes/baked/raw/에 떨군다(재질을 정할 때 보고 쓸 것만 tex/로 옮긴다, git 밖).
"""
import http.server, re
from pathlib import Path
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'textures' / 'probes' / 'baked'


class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a):
        super().__init__(*a, directory=str(ROOT))

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def do_POST(self):
        name = unquote(self.path).removeprefix('/save/')
        body = self.rfile.read(int(self.headers['Content-Length']))
        ok = re.fullmatch(r'[\w-]+\.(bin|jpg)', name)
        if ok:
            p = (OUT if name.endswith('.bin') else OUT / 'raw') / name
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(body)
        self.send_response(200 if ok else 400)
        self.end_headers()


if __name__ == '__main__':
    http.server.ThreadingHTTPServer(('127.0.0.1', 8732), H).serve_forever()
