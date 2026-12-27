"""Create public metadata from reviewed signed packages. Never copies model files or keys."""
from pathlib import Path
import base64
import hashlib
import json
import re
import sys
from urllib.parse import urlencode

root = Path(__file__).resolve().parents[1]
src = Path(sys.argv[1])
source_pins = json.loads((root/'src/data/sii-torrent/sources.json').read_text())
catalog = json.loads((src/'catalog.json').read_text())
origin = 'https://superii.site'
announce = origin+'/api/torrent/announce'
family = catalog['model_family']
families = ('LFM3-1.7B', 'Qwen4-35B-A3B', 'Mistral-7B-Instruct-v0.3')
assert family in families
mistral = family == families[2]
qwen = family == 'Qwen4-35B-A3B'
registry = root/'src/data/sii-torrent'
license_file = root/'public/capsules'/family/'LICENSE.txt'
license_text = license_file.read_bytes()
if mistral:
    assert hashlib.sha256(license_text).hexdigest() == 'ef0cf375191d4006a0ad1e1526f07a38afc326b16f559227acfe3091d79070ac'
    assert not catalog['sponges'] and len(catalog['capsules']) == 6 and not catalog['upstream_models']
    finetune_id = family+'-Finetune-Q4_K_M'
    base = catalog['base_sponge_direct']
    assert len(base['shards']) == 1 and base['hosted_on_r2'] is False
    donor = base['shards'][0]
    assert donor['sha256'] == '1234d1ae4fca93ba3c2179c48164b9132f5c309e804696ea427cf1d82ee0ed2a'
    assert donor['direct_url'] == 'https://huggingface.co/DuoNeural/Mistral-7B-Instruct-v0.3-GGUF/resolve/faffb3a6b9f31636d7e974217824ee7375621aa1/Mistral-7B-Instruct-v0.3-Q4_K_M.gguf'
elif qwen:
    assert hashlib.sha256(license_text).hexdigest() == '70def6c55b62908983417d57d991fb73822d6bfa02c67853fe4bb7fbd0108a0d'
    assert not catalog['sponges'] and len(catalog['capsules']) == 1
else:
    assert hashlib.sha256(license_text).hexdigest() == '4d28ca14dedc0b3d0fcc2b3339f0e79931faa33874f3d24f522183a8fc70068c'
assert (root/'public/keys/superii_ed25519.pk').read_text().strip() == catalog['signer_pubkey_ed25519']


def encode(item):
    if isinstance(item, dict):
        return b'd'+b''.join(encode(k)+encode(item[k]) for k in sorted(item))+b'e'
    if isinstance(item, int):
        return b'i'+str(item).encode()+b'e'
    if isinstance(item, str):
        item = item.encode()
    return str(len(item)).encode()+b':'+item


def digest(file):
    with file.open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()


# Keep the other family's approved files and infohashes byte-for-byte intact.
previous = json.loads((registry/'release.json').read_text())
other = [r for r in previous['rows'] if not r['id'].startswith(family+'-')]
old_meta = json.loads((registry/'metainfo.json').read_text())
metadata = {r['file']:old_meta[r['file']] for r in other}
rows = []
for c in catalog['capsules'] + catalog['sponges']:
    kind = 'siic' if 'siic_file' in c else 'siis'
    file = c[kind+'_file']
    assert re.fullmatch(re.escape(family)+r'-[A-Za-z0-9_-]+\.sii[cs]',file)
    p = src/file
    pin = source_pins[c['id']]
    assert pin['target'] == c['target_sha256']
    size = p.stat().st_size
    assert size == c[kind+'_size_bytes'] and digest(p) == c[kind+'_sha256']
    proof = src/c['siit_file']
    assert proof.parent == src and digest(proof) == c['siit_sha256']
    assert c['public_url'] == origin+'/'+c['r2_'+kind+'_key']
    assert p.name == c['r2_'+kind+'_key'].split('/')[-1]
    assert re.fullmatch('[a-f0-9]{40}',pin['revision'])
    pieces = []
    with p.open('rb') as f:
        prefix = f.read(4096)
        f.seek(0)
        while block := f.read(1024*1024):
            pieces.append(hashlib.sha1(block).digest())  # BitTorrent v1 interoperability only
    assert c['ed25519_signed'] and c['bit_exact_verified']
    info = {'name':file,'length':size,'piece length':1048576,'pieces':b''.join(pieces)}
    infohash = hashlib.sha1(encode(info)).hexdigest()
    comment = 'Super ii repackaged the original weights losslessly. Source '+c['upstream_repo']+'@'+pin['revision']+'. LFM Open License v1.0. Package SHA-256 '+c[kind+'_sha256']
    if mistral:
        assert not c['companion_files']
        if c['id'] == finetune_id:
            assert c['license'] is None and c['distribution'] == 'By permission for Super ii and BitTorrent'
            assert c['siic_sha256'] == 'b2bd002b490c6c6ab91ee7e3e75defb1392aab023b2af2626069dd40920a291f'
            assert c['target_sha256'] == 'ef280ef4b83572e7caa559ad9c50738cfc53c0ef5d1ed02ede78cbb54e8332a9'
            assert c['fine_tune_url'].encode() in license_text and c['upstream_repo'].encode() in license_text
            comment = c['attribution']+'. '+c['distribution']+'. Package SHA-256 '+c[kind+'_sha256']
        else:
            assert c['license'] == 'Apache-2.0'
            comment = comment.replace('LFM Open License v1.0', 'Apache-2.0')
        assert c['required_sponge_sha256'] == donor['sha256']
        assert c['required_sponge_size_bytes'] == donor['size_bytes']
        assert [m['url'] for m in c['sponge_sources']] == [donor['direct_url']]
        assert c['first_use_bytes'] == size + donor['size_bytes']
    if qwen:
        comment = comment.replace('LFM Open License v1.0','Apache-2.0')
        base = catalog['base_sponge_direct']
        assert c['required_sponge_sha256'] == base['shards'][0]['sha256']
        assert pin['companion_sha256'] == base['shards'][1]['sha256'] == c['companion_files'][0]['sha256']
        assert pin['companion'] == c['companion_files'][0]['filename']
        assert c['original_size_bytes'] == sum(part['size_bytes'] for part in base['shards'])
        assert [c['sponge_sources'][0]['url'],c['companion_files'][0]['sources'][0]['url']] == [part['direct_url'] for part in base['shards']]
        assert all('/resolve/'+base['revision']+'/' in part['direct_url'] for part in base['shards'])
    if pin.get('converted'):
        comment = 'Super ii converted this BF16 model to GGUF Q4_0 before packaging. See https://superii.site/torrents/benchmark.json. ' + comment
    torrent = encode({'info':info,'announce':announce,'url-list':c['public_url'],'comment':comment,'license':license_text})
    torrent_path = 'torrents/'+family+'/'+file+'.torrent'
    metadata[file] = base64.b64encode(torrent).decode('ascii')
    magnet='magnet:?xt=urn:btih:'+infohash+'&'+urlencode({'dn':file,'tr':announce,'xs':origin+'/'+torrent_path,'ws':c['public_url']})
    rows.append(dict(id=c['id'],file=file,kind=kind,repo=c['upstream_repo'],revision=pin['revision'],title=c['title'],
        output=c['target_filename'],original=c['original_size_bytes'],size=size,sha=c[kind+'_sha256'],target=c['target_sha256'],
        base=c.get('required_sponge_sha256',''),key=c['r2_'+kind+'_key'],proofKey=c['r2_siit_key'],proofSha=c['siit_sha256'],
        proofSize=proof.stat().st_size,prefixSha=hashlib.sha256(prefix).hexdigest(),
        torrent='/'+torrent_path,infohash=infohash,magnet=magnet,seconds=c['unfold_seconds_m1_pro']))
    for k in list(c):
        if 'halo' in k or k in ('share_ready','upstream_downloads','zstd19_size_bytes'):
            del c[k]
    c.update(source_revision=pin['revision'],source_file=pin['file'],download_page=origin+'/torrent#'+c['id'],torrent_url=origin+'/'+torrent_path,
             prefix_sha256=rows[-1]['prefixSha'])
rows = sorted(other + rows, key=lambda r: families.index(r['key'].split('/')[1]))
assert set(r['id'] for r in rows) == set(source_pins) and len(set(r['infohash'] for r in rows))==len(rows)
(root/'src/data/sii-torrent/metainfo.json').write_text(json.dumps(metadata,indent=2)+'\n')
if not mistral:
    catalog['generated_at']='2026-12-15'
catalog['access']='Free membership for hosted downloads. Open a release page to get current web seeds.'
for k in ('browser_inspector','client_installer'):
    meta = catalog[k]
    local = root/'public'/meta['r2_key']
    meta.update(size_bytes=local.stat().st_size,sha256=digest(local))
catalog['license']=origin+'/capsules/'+family+'/LICENSE.txt'
catalog['brand'].pop('peer_toggle_term',None)
catalog['brand']['compression_engine']='Sii Press'
catalog['client_notice']=origin+'/clients/sii-unfold-NOTICE.txt'
if not qwen and not mistral:
    catalog['packaging']='Sii Press preserves the exact packaged file. Turkish SFT and DPO were converted from BF16 to GGUF Q4_0 by Super ii. See /torrents/benchmark.json.'
for c in catalog['capsules']+catalog['sponges']:
    c.pop('header_bytes',None)
    c['sponge_sources']=[v for v in c.get('sponge_sources',[]) if v['format'] in ('siis','raw') and v['url'].startswith('https://')]
    c['model_page']=origin+'/models/releases/sii/'+c['id']
    c['unfold_command']='sii-open "'+c['public_url'].rsplit('/',1)[-1]+'"'
    for mirror in c['sponge_sources']:
        if not qwen and not mistral and mirror.get('provider')=='huggingface':
            base_pin=next(pin for pin in source_pins.values() if pin['target']==c['required_sponge_sha256'])
            mirror['url']=mirror['url'].replace('/resolve/main/','/resolve/'+base_pin['revision']+'/')
client = catalog['client_binaries'][0]
assert digest(src/client['filename']) == client['sha256']
if qwen:
    current = client
    upstream = dict(id=base['id'],title=base['title'],file=base['shards'][0]['filename'],
        output=base['shards'][0]['filename'],repo=base['upstream_repo'],revision=base['revision'],
        size=sum(s['size_bytes'] for s in base['shards']),target=base['shards'][0]['sha256'],shards=base['shards'])
else:
    current = previous['client']
    upstream = previous['upstream']
legacy = previous.get('legacyClient',previous['client'])
(registry/'release.json').write_text(json.dumps(dict(rows=rows,client=current,legacyClient=legacy,upstream=upstream),indent=2)+'\n')
if mistral:
    finetune = next(c for c in catalog['capsules'] if c['id']==finetune_id)
    helper = root/'public/clients/mistral-chat.py'
    catalog['chat_helper'] = {'path':'/clients/mistral-chat.py', 'sha256': digest(helper)}
    base['model_page'] = origin+'/models/releases/sii/'+base['id']
    external = dict(id=base['id'],title=base['title'],repo=base['upstream_repo'],revision=base['revision'],
        output=donor['filename'],file=donor['filename'],size=donor['size_bytes'],target=donor['sha256'],url=donor['direct_url'])
    (registry/'mistral.json').write_text(json.dumps(dict(base=external,finetune=dict(id=finetune_id,source=finetune['fine_tune_url']),chat=catalog['chat_helper']),indent=2,ensure_ascii=False)+'\n')
for name in families:
    output = root/'public/capsules'/name/'catalog.json'
    data = catalog if name == family else json.loads(output.read_text())
    data['client_binaries'] = [current]
    data['client_installer'] = catalog['client_installer']
    output.write_text(json.dumps(data,indent=2,ensure_ascii=False)+'\n')
