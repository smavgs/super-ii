#!/bin/sh
# Sii Motor installer. Downloads stay on superii.site; artifact signatures use a pinned key.
set -eu
if ! command -v python3 >/dev/null 2>&1; then
  echo 'Sii Motor needs Python 3 to validate release metadata and safely unpack signed archives.' >&2
  exit 1
fi
exec python3 - "$@" <<'PY'
import argparse, base64, hashlib, json, os, platform, plistlib, re, shutil, subprocess, sys, tarfile, tempfile, time
from pathlib import Path
from urllib.parse import urljoin, urlparse
from urllib.request import Request, urlopen, build_opener, HTTPRedirectHandler

if sys.version_info < (3,9):
    print('Sii Motor needs Python 3.9 or later for safe package verification.',file=sys.stderr)
    sys.exit(1)

ORIGIN = 'https://superii.site'
PUBLIC_KEY = 'MCowBQYDK2VwAyEAE7DCZv82lYES93PHG3scjYJEMOcfbrUlO21FduPflkQ='
HARNESSES = ('claude-code','cline','osaurus','codex','kilo','vibe','goose','opencode','openclaw','hermes','agy')
parser = argparse.ArgumentParser(description='Install Sii Motor and a signed local model package.')
parser.add_argument('--model', default='superii-lfm3-1.7b')
parser.add_argument('--harness', choices=HARNESSES, default='claude-code')
parser.add_argument('--dry-run', action='store_true', help='Preview only; no installation, service or configuration changes.')
parser.add_argument('--no-service', action='store_true')
parser.add_argument('--update', action='store_true', help='Select the current compatible release and install it atomically.')
a = parser.parse_args()

def fail(message):
    raise RuntimeError(message)

def version(value):
    if not isinstance(value, str) or not re.fullmatch(r'\d{1,4}\.\d{1,4}\.\d{1,4}', value):
        fail('Invalid release version.')
    return tuple(map(int,value.split('.')))

if not re.fullmatch(r'[a-z0-9][a-z0-9.-]{0,95}', a.model):
    parser.error('Invalid model identifier.')
if platform.system() != 'Darwin' or platform.machine() != 'arm64':
    parser.error('This release needs an Apple Silicon Mac. Other platforms are not available yet.')
if tuple(map(int,platform.mac_ver()[0].split('.')[:2])) < (14,0):
    parser.error('This release needs macOS 14 or later.')

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        fail('Release redirects are not accepted.')

# The one-time code is displayed to the user. The device secret stays in memory.
device_secret = None
def approve_downloads():
    url = ORIGIN+'/api/torrent/device'
    def send(action, token=None):
        headers={'Content-Type':'application/json'}
        if token: headers['X-Sii-Device']=token
        req=Request(url, data=json.dumps({'action':action,'scope':'motor'}).encode(), headers=headers)
        with build_opener(NoRedirect).open(req,timeout=20) as response:
            return json.loads(response.read(4096))
    ticket=send('start')
    code, token=ticket.get('code',''),ticket.get('secret','')
    if not re.fullmatch(r'M-[0-9A-F]{10}',code) or not re.fullmatch(r'[a-f0-9]{64}',token):
        fail('Invalid device request.')
    link=ORIGIN+'/receive?item='+code+'&mode=device'
    print('Approve Sii Motor on Super ii. Match this code in your browser:',code,flush=True)
    print(link,flush=True)
    if Path('/usr/bin/open').exists():
        subprocess.run(['/usr/bin/open',link],check=False,timeout=15)
    for _ in range(117):
        time.sleep(5)
        if send('poll',token).get('approved') is True: return token
    fail('Approval expired. Restart the installer.')

# Reject redirects before contacting another origin.
def download(url, path, limit, expected_size=None):
    url = urljoin(ORIGIN, url)
    parsed = urlparse(url)
    if parsed.scheme != 'https' or parsed.netloc != 'superii.site' or parsed.username or parsed.fragment:
        fail('Untrusted release URL.')
    headers={'User-Agent':'Sii-Motor-Installer/1','Accept':'application/octet-stream'}
    if device_secret and parsed.path.startswith('/motor/download/'):
        headers['X-Sii-Device']=device_secret
    with build_opener(NoRedirect).open(Request(url,headers=headers), timeout=60) as resp:
        if resp.geturl() != url:
            fail('Release redirects are not accepted.')
        length = resp.headers.get('Content-Length')
        if length and (not length.isdigit() or int(length) > limit):
            fail('Release exceeds its declared size.')
        total = 0
        digest = hashlib.sha256()
        with path.open('wb') as output:
            while True:
                chunk = resp.read(1024*1024)
                if not chunk: break
                total += len(chunk)
                if total > limit: fail('Release exceeds its declared size.')
                digest.update(chunk)
                output.write(chunk)
        if expected_size is not None and total != expected_size:
            fail('Incomplete release download.')
        return digest.hexdigest()

def validate_artifact(item, model=False):
    prefix = 'package' if model else ''
    sha = item.get('packageSha256' if model else 'sha256')
    sig = item.get('packageSignatureBase64' if model else 'signatureBase64')
    size = item.get('packageSizeBytes' if model else 'sizeBytes')
    url = item.get('packageUrl' if model else 'downloadUrl')
    if not isinstance(sha,str) or not re.fullmatch(r'[a-f0-9]{64}',sha): fail('Missing or invalid SHA-256.')
    try: signature = base64.b64decode(sig,validate=True)
    except Exception: fail('Missing or invalid Ed25519 signature.')
    if len(signature) != 64 or type(size) is not int or not 0 < size <= 4*1024**4: fail('Invalid signed artifact metadata.')
    if not isinstance(url,str) or not re.fullmatch(r'/motor/download/\d+\.\d+\.\d+/[a-z0-9][a-z0-9._-]*\.tar\.gz',url):
        fail('Invalid artifact URL.')
    return sha, sig, size, url

def run(command, **kwargs):
    return subprocess.run(command,check=True,**kwargs)

def supports_ed25519(executable):
    if not executable or not Path(executable).is_file():
        return False
    try:
        probe = subprocess.run([executable,'list','-signature-algorithms'],
                               capture_output=True,text=True,timeout=10)
    except (OSError, subprocess.TimeoutExpired):
        return False
    # Provider listings may use ED25519. Ed25519ph and Ed25519ctx are distinct.
    return probe.returncode == 0 and re.search(r'\bEd25519\b',probe.stdout,re.IGNORECASE) is not None

def backup(path):
    if path.exists() or path.is_symlink():
        target = path.with_name(path.name+'.backup-'+str(time.time_ns()))
        if path.is_symlink(): target.symlink_to(os.readlink(path))
        else: shutil.copy2(path,target)
        print('Backup:',target)

def atomic_write(path, data, mode=0o600):
    path.parent.mkdir(parents=True,exist_ok=True)
    backup(path)
    fd, raw = tempfile.mkstemp(prefix='.sii-',dir=path.parent)
    temporary = Path(raw)
    try:
        with os.fdopen(fd,'wb') as stream: stream.write(data)
        temporary.chmod(mode)
        os.replace(temporary,path)
    finally:
        temporary.unlink(missing_ok=True)

def safe_unpack(archive, destination, max_bytes):
    destination.mkdir(parents=True,exist_ok=True)
    seen, expanded = set(), 0
    with tarfile.open(archive,'r:gz') as tar:
        for member in tar:
            clean = member.name.removeprefix('./')
            parts = Path(clean).parts
            if not clean or clean == '.': continue
            if clean.startswith('/') or any(p in ('..','') for p in parts) or '\\' in clean or '\x00' in clean:
                fail('Unsafe archive path.')
            if clean in seen or len(seen) >= 10000 or not (member.isfile() or member.isdir()):
                fail('Unsupported archive entry; links and special files are refused.')
            seen.add(clean)
            expanded += member.size
            if expanded > max_bytes: fail('Expanded archive exceeds the safety limit.')
            target = destination.joinpath(*parts)
            if member.isdir(): target.mkdir(parents=True,exist_ok=True); continue
            target.parent.mkdir(parents=True,exist_ok=True)
            with tar.extractfile(member) as source, target.open('xb') as output:
                shutil.copyfileobj(source,output,1024*1024)
            target.chmod(0o600)

def listener_pids(lsof):
    result = subprocess.run([lsof,'-nP','-iTCP:8088','-sTCP:LISTEN','-Fp'],capture_output=True,text=True)
    if result.returncode not in (0,1) or result.stderr.strip():
        fail('Could not verify the local inference port. No service was stopped.')
    return {int(line[1:]) for line in result.stdout.splitlines() if re.fullmatch(r'p[0-9]+',line)}

def service_pid(label, executable):
    result = subprocess.run(['launchctl','print',f'gui/{os.getuid()}/{label}'],capture_output=True,text=True)
    if result.returncode != 0: return None
    lines = [line.strip() for line in result.stdout.splitlines()]
    if 'program = '+str(executable) not in lines: return None
    pids = [int(line.split('=',1)[1]) for line in lines if re.fullmatch(r'pid = [0-9]+',line)]
    return pids[0] if len(pids)==1 else None

def check_existing_service(home, agent_file, label, lsof):
    executable = None
    if agent_file.exists() or agent_file.is_symlink():
        if agent_file.is_symlink(): fail('The existing service is a symbolic link and was left unchanged.')
        old = plistlib.loads(agent_file.read_bytes())
        arguments = old.get('ProgramArguments',[])
        if old.get('Label')!=label or not isinstance(arguments,list) or not arguments or not isinstance(arguments[0],str):
            fail('An existing service is not owned by this installer. It was left unchanged.')
        executable = Path(arguments[0])
        if not executable.is_absolute() or not executable.resolve().is_relative_to((home/'releases').resolve()) or executable.name!='sii-motor':
            fail('An existing service is not owned by this installer. It was left unchanged.')
    listeners = listener_pids(lsof)
    owned = service_pid(label,executable) if executable else None
    if listeners and (owned is None or listeners!={owned}):
        fail('Port 8088 is in use by another service. It was left running. Stop that service yourself, or use --no-service.')
    return executable

try:
    with tempfile.TemporaryDirectory(prefix='sii-motor-') as temporary:
        tmp = Path(temporary)
        manifest_file = tmp/'manifest.json'
        download('/motor/manifest.json',manifest_file,1024*1024)
        manifest = json.loads(manifest_file.read_text())
        if manifest.get('signingAlgorithm') != 'ed25519' or manifest.get('publicKeyBase64') != PUBLIC_KEY:
            fail('The release does not use the pinned Sii Motor signing key.')
        model = manifest.get('modelAutoSelect',{}).get(a.model)
        if not model: fail('This model has no published signed Sii Motor package.')
        candidates = [x for x in manifest.get('artifacts',[]) if x.get('platform')=='macos-arm64'
                      and version(x['version']) >= version(model['minMotorVersion'])
                      and model.get('family') in x.get('supportedModelFamilies',[])]
        if not candidates: fail('No compatible published engine is available.')
        engine = max(candidates,key=lambda x:version(x['version']))
        engine_meta, model_meta = validate_artifact(engine), validate_artifact(model,True)
        home = Path(os.environ.get('SII_MOTOR_HOME',str(Path.home()/'.superii-motor'))).expanduser().absolute()
        bins = Path(os.environ.get('SII_MOTOR_BIN_DIR',str(Path.home()/'.local/bin'))).expanduser().absolute()
        if any('\n' in str(x) or '\x00' in str(x) for x in (home,bins)): fail('Invalid installation path.')
        for label, meta in [('engine',engine_meta),('model',model_meta)]:
            print(label+':',meta[3],str(meta[2])+' bytes','SHA-256 '+meta[0])
        print('Install:',bins/'sii-motor')
        print('Local endpoint: http://127.0.0.1:8088/v1')
        print('Connection:',a.harness, '(isolated wrapper)' if a.harness=='claude-code' else '(configuration instructions; existing settings are preserved)')
        print('Requires Python 3, an OpenSSL build with Ed25519 verification, and macOS codesign.')
        if a.dry_run:
            print('Preview complete. No installation, service or configuration was changed.')
            sys.exit(0)
        openssl_candidates = [os.environ.get('SII_MOTOR_OPENSSL'),'/opt/homebrew/opt/openssl@3/bin/openssl',shutil.which('openssl')]
        openssl = next((p for p in openssl_candidates if supports_ed25519(p)),None)
        if not openssl: fail('Install OpenSSL with Ed25519 support, then run this installer again. Signature verification is mandatory.')
        if not shutil.which('codesign'): fail('macOS codesign is required.')
        label='site.superii.sii-motor'
        agent_file=Path.home()/'Library/LaunchAgents'/f'{label}.plist'
        lsof=shutil.which('lsof') or '/usr/sbin/lsof'
        if not a.no_service:
            if not Path(lsof).is_file(): fail('macOS lsof is required to verify ownership of port 8088.')
            check_existing_service(home,agent_file,label,lsof)
        key_file=tmp/'public.pem'
        key_file.write_text('-----BEGIN PUBLIC KEY-----\n'+PUBLIC_KEY+'\n-----END PUBLIC KEY-----\n')
        device_secret = approve_downloads()
        def verify(meta,label):
            sha,sig,size,url=meta
            archive=tmp/(label+'.tar.gz')
            if download(url,archive,size,size) != sha: fail('SHA-256 mismatch: '+label)
            sigfile,hashfile=tmp/(label+'.sig'),tmp/(label+'.sha')
            sigfile.write_bytes(base64.b64decode(sig,validate=True))
            hashfile.write_text(sha)
            run([openssl,'pkeyutl','-verify','-pubin','-inkey',str(key_file),'-rawin','-in',str(hashfile),'-sigfile',str(sigfile)],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            print('SHA-256 and pinned Ed25519 signature verified:',label)
            return archive
        # Verify BOTH downloads before replacing any installed engine or model.
        engine_archive,model_archive=verify(engine_meta,'engine'),verify(model_meta,'model')
        home.mkdir(parents=True,exist_ok=True)
        with tempfile.TemporaryDirectory(prefix='.staging-',dir=home) as staging:
            stage=Path(staging)
            safe_unpack(engine_archive,stage/'engine',64*1024*1024)
            safe_unpack(model_archive,stage/'model',max(model_meta[2]*4,1024**3))
            if model_meta[0]=='e8c92bcdbef10dfb1f02e131ab249bde64b1f1b640ca2cd5c7fe4c817ceb6aab':
                terms=tmp/'lfm3-terms.txt'
                if download('/motor/lfm3-1.7b-terms.txt',terms,32768)!='2cdd1ab09b13349daa47b267319bf684c169c46a4e6cf54661f07be10062d245':
                    fail('LFM3 license or change notice failed verification.')
                notice,marker,license_text=terms.read_text(encoding='utf-8').partition('\n\nLFM Open License v1.0\n')
                if not marker or not notice or not license_text:
                    fail('Incomplete LFM3 license or change notice.')
                (stage/'model/NOTICE').write_text(notice+'\n',encoding='utf-8')
                (stage/'model/LICENSE').write_text('LFM Open License v1.0\n'+license_text,encoding='utf-8')
            binary=stage/'engine/sii-motor'
            if not binary.is_file(): fail('The archive has no Sii Motor executable.')
            if not all((stage/'model'/name).is_file() for name in ('package.json','weights.bin','aux.bin','tokenizer.json')):
                fail('The model package is incomplete.')
            binary.chmod(0o755)
            run(['codesign','--force','--sign','-',str(binary)],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            run(['codesign','--verify',str(binary)],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            # Keep signed release directories immutable; replacing the launcher is atomic.
            engine_dir=home/'releases'/engine_meta[0]
            model_dir=home/'models'/model_meta[0]
            for source,target in [(stage/'engine',engine_dir),(stage/'model',model_dir)]:
                target.parent.mkdir(parents=True,exist_ok=True)
                if target.exists():
                    backup(target/'package.json') if (target/'package.json').is_file() else None
                    # Existing directories are not trusted simply because their name is a hash.
                    previous=target.with_name(target.name+'.previous-'+str(time.time_ns()))
                    os.replace(target,previous)
                os.replace(source,target)
            bins.mkdir(parents=True,exist_ok=True)
            link=bins/'sii-motor'
            backup(link)
            replacement=bins/('.sii-motor-'+str(time.time_ns()))
            replacement.symlink_to(engine_dir/'sii-motor')
            os.replace(replacement,link)
        if not a.no_service:
            check_existing_service(home,agent_file,label,lsof)
            service={'Label':label,'ProgramArguments':[str(engine_dir/'sii-motor'),'serve','--package',str(model_dir),'--bind','127.0.0.1:8088','--model-id',a.model],
                     'RunAtLoad':True,'KeepAlive':False,'StandardOutPath':str(home/'service.log'),'StandardErrorPath':str(home/'service-error.log')}
            if agent_file.exists():
                subprocess.run(['launchctl','bootout',f'gui/{os.getuid()}',str(agent_file)],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            for attempt in range(20):
                if not listener_pids(lsof): break
                time.sleep(.25)
            if listener_pids(lsof): fail('Port 8088 did not become free. No other process was stopped.')
            atomic_write(agent_file,plistlib.dumps(service))
            run(['launchctl','bootstrap',f'gui/{os.getuid()}',str(agent_file)])
            ready=False
            for attempt in range(40):
                try:
                    pid=service_pid(label,engine_dir/'sii-motor')
                    if pid is None or listener_pids(lsof)!={pid}: time.sleep(.5);continue
                    with build_opener(NoRedirect).open('http://127.0.0.1:8088/health',timeout=1) as response:
                        if response.status!=200: continue
                    with build_opener(NoRedirect).open('http://127.0.0.1:8088/v1/models',timeout=1) as response:
                        ready=a.model in [x.get('id') for x in json.load(response).get('data',[])]
                except Exception: pass
                if ready: break
                time.sleep(.5)
            if not ready: fail('The local model did not become ready. Check the service log; harness settings were not changed.')
        import shlex
        if a.harness=='claude-code':
            quoted=shlex.quote(a.model)
            wrapper='#!/bin/sh\nexport ANTHROPIC_BASE_URL=http://127.0.0.1:8088\nexport ANTHROPIC_API_KEY=local-sii-motor\n'
            wrapper+='export ANTHROPIC_MODEL='+quoted+'\nexport ANTHROPIC_DEFAULT_SONNET_MODEL='+quoted+'\nexport ANTHROPIC_DEFAULT_HAIKU_MODEL='+quoted+'\n'
            wrapper+='exec claude --model '+quoted+' "$@"\n'
            atomic_write(bins/'sii-claude',wrapper.encode(),0o755)
            print('Open Claude Code with:',bins/'sii-claude')
        else:
            fields={'baseUrl':'http://127.0.0.1:8088/v1','model':a.model,'apiKeyPlaceholder':'local-sii-motor','harness':a.harness}
            atomic_write(home/(a.harness+'-connection.json'),(json.dumps(fields,indent=2)+'\n').encode())
            print('Connection settings saved. Existing provider settings were preserved.')
            print('Base URL: http://127.0.0.1:8088/v1 | Model:',a.model)
            if a.harness=='osaurus': print('Osaurus: add OpenAI-compatible provider; host 127.0.0.1, port 8088, path /v1.')
            if a.harness=='cline': print('Cline: select an OpenAI-compatible provider and enter the base URL and model above.')
        print('Sii Motor installed'+(' without starting or verifying a local service.' if a.no_service else ' and the owned local service is ready.'))
        print('Update with the same verified installer and --update.')
except Exception as exc:
    print('Sii Motor stopped:',str(exc),file=sys.stderr)
    sys.exit(1)
PY
