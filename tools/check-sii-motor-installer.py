#!/usr/bin/env python3
"""Exercise the real installer with metadata-only fixtures; never install a runtime."""
import ast
import contextlib
import hashlib
import io
import json
import plistlib
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

root = Path(__file__).resolve().parents[1]
installer = root / 'src/data/sii-motor/install.sh'
subprocess.run(['sh', '-n', str(installer)], check=True)
source = installer.read_text().split("<<'PY'\n", 1)[1].rsplit('\nPY', 1)[0]
compile(source, 'public-installer', 'exec')
release = json.loads((root / 'src/content/sii-motor/release.json').read_text())

terms = (root / 'public/motor/lfm3-1.7b-terms.txt').read_bytes()
terms_hash = hashlib.sha256(terms).hexdigest()
assert terms_hash in source and terms_hash in (root / 'src/lib/sii-motor.ts').read_text()
assert release['modelAutoSelect']['superii-lfm3-1.7b']['packageSha256'] in source
assert terms.count(b'\n\nLFM Open License v1.0\n') == 1
assert all(word in terms for word in (b'LiquidAI/LFM3-1.7B', b'weights.bin', b'aux.bin'))
assert "stage/'model/LICENSE'" in source and "stage/'model/NOTICE'" in source

class Metadata(io.BytesIO):
    def __init__(self, data, url):
        super().__init__(json.dumps(data).encode())
        self.headers = {}
        self.url = url
    def geturl(self):
        return self.url

def preview(harness, data, expected):
    urls = []
    def fetch(request, **_):
        urls.append(request.full_url)
        return Metadata(data, request.full_url)
    with tempfile.TemporaryDirectory() as temp, \
         patch('sys.argv', ['install.sh', '--dry-run', '--harness', harness]), \
         patch('platform.system', return_value='Darwin'), \
         patch('platform.machine', return_value='arm64'), \
         patch('platform.mac_ver', return_value=('14.0', (), 'arm64')), \
         patch('pathlib.Path.home', return_value=Path(temp)), \
         patch('urllib.request.build_opener', return_value=SimpleNamespace(open=fetch)), \
         patch('subprocess.run', side_effect=AssertionError('dry-run attempted a command')), \
         contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
        try:
            exec(compile(source, 'public-installer', 'exec'), {})
        except SystemExit as result:
            assert result.code == expected, (harness, result.code)
        else:
            raise AssertionError('Installer did not terminate')
        assert not list(Path(temp).iterdir()), 'Preview wrote installation or configuration files'
        assert urls == ['https://superii.site/motor/manifest.json'], urls

for harness in ('claude-code', 'cline', 'osaurus'):
    preview(harness, release, 0)
preview('claude-code', {**release, 'publicKeyBase64': 'untrusted replacement key'}, 1)
preview('cline', {**release, 'artifacts': []}, 1)
broken = json.loads(json.dumps(release))
broken['artifacts'][0]['signatureBase64'] = ''
preview('osaurus', broken, 1)

# Exercise the same safe extraction function with adversarial archive members.
tree = ast.parse(source)
namespace = {}
exec(compile(ast.Module(body=[n for n in tree.body if isinstance(n, (ast.Import, ast.ImportFrom, ast.FunctionDef))], type_ignores=[]), 'installer-functions', 'exec'), namespace)
with tempfile.TemporaryDirectory() as temp:
    base = Path(temp)
    for algorithms, code, expected in [
        ('  { 1.3.101.112, ED25519 } @ default', 0, True),
        ('Ed25519', 0, True), ('Ed25519ph\nEd25519ctx', 0, False),
        ('ED25519', 1, False), ('RSA\nECDSA', 0, False),
    ]:
        with patch('subprocess.run',return_value=SimpleNamespace(returncode=code,stdout=algorithms)):
            assert namespace['supports_ed25519'](str(installer)) is expected
    with patch('subprocess.run',side_effect=OSError()):
        assert not namespace['supports_ed25519'](str(installer))
    for index, (name, kind, allowed) in enumerate([
        ('package.json', tarfile.REGTYPE, True), ('../escape', tarfile.REGTYPE, False),
        ('/absolute', tarfile.REGTYPE, False), ('link', tarfile.SYMTYPE, False),
        ('pipe', tarfile.FIFOTYPE, False),
    ]):
        archive = base / f'{index}.tar.gz'
        with tarfile.open(archive, 'w:gz') as tar:
            info = tarfile.TarInfo(name); info.type = kind
            if kind == tarfile.REGTYPE:
                info.size = 2; tar.addfile(info, io.BytesIO(b'{}'))
            else:
                info.linkname = '../escape'; tar.addfile(info)
        try:
            namespace['safe_unpack'](archive, base / str(index), 1024)
            assert allowed, name
        except RuntimeError:
            assert not allowed, name
with tempfile.TemporaryDirectory() as temp:
    home=Path(temp); agent=home/'service.plist'; label='site.superii.sii-motor'; executable=home/'releases/verified/sii-motor'
    def process(args, **_):
        if args[0]=='launchctl':
            return SimpleNamespace(returncode=0,stdout=f'program = {executable}\n\tpid = 321\n',stderr='')
        return SimpleNamespace(returncode=0,stdout='p321\n',stderr='')
    with patch('subprocess.run',side_effect=process):
        try:
            namespace['check_existing_service'](home,agent,label,'lsof')
            raise AssertionError('Accepted an unrelated listener without an owned service')
        except RuntimeError: pass
        agent.write_bytes(plistlib.dumps({'Label':label,'ProgramArguments':[str(executable),'serve']}))
        assert namespace['check_existing_service'](home,agent,label,'lsof')==executable
        agent.write_bytes(plistlib.dumps({'Label':label,'ProgramArguments':['/unrelated/sii-motor','serve']}))
        try:
            namespace['check_existing_service'](home,agent,label,'lsof')
            raise AssertionError('Accepted a foreign service executable')
        except RuntimeError: pass
    agent.unlink()
    with patch('subprocess.run',return_value=SimpleNamespace(returncode=1,stdout='',stderr='')):
        assert namespace['check_existing_service'](home,agent,label,'lsof') is None
    with patch('subprocess.run',return_value=SimpleNamespace(returncode=1,stdout='',stderr='permission denied')):
        try:
            namespace['listener_pids']('lsof')
            raise AssertionError('Port inspection error was mistaken for a free port')
        except RuntimeError: pass
print('OK: installer syntax, three no-write previews, pinned-key refusal, safe extraction, and owned-service port checks.')
