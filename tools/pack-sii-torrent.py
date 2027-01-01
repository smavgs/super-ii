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
# Each Dory precision has a distinct source digest and credit bundle.
dory_groups = {
    'Dory2.0-4B-Q4_K_M': (6, '33983d7eaee7fb9617af05f98b6cad81e636153d6cb4bd12c90c115f014ddd99',
                         '812de5cc4c2b29c0e64832798d441fcf9a8d402e53a09a0666cb51580ed46581'),
    'Dory2.0-4B-Q8_0': (4, '135dc9612a8ec0cc9ec32bf7e58b54133abe8c25775ba9402f7ad0b822e6b385',
                       'cbc361e2da7d8de7862c611f1880a7c2cceedea2eb7a5af071a982a30c34de2d'),
}
qwen35_groups = {'Qwen3.5-4B-Q4_K_M': (3,
                       'lmstudio-community/Qwen3.5-4B-GGUF',
                       'f9f88ac3e234be915e23811a6d28ea287bdb927e',
                       'Qwen3.5-4B-Q4_K_M.gguf',
                       2707513696,
                       '25082a7dd3776cc3c741c6347d3bd04523f05796607b3fbc32fa3a25dfa1418c',
                       '0fa1fcd8424e5125cba71e0726329b90a4ee04d4cf0fa0920ed96a28298c0536'),
 'Qwen3.5-4B-MTP-Q4_K_M': (5,
                           'prithivMLmods/Qwen3.5-4B-MTP-GGUF',
                           'dd65086bdcdd7a8f242a2e54cfe11caf8cd51097',
                           'Qwen3.5-4B.Q4_K_M.gguf',
                           2783446752,
                           '71c4ae76c0154a1cd746c3cda0a10228536446c888fc3647dfd6998fa8cb2862',
                           '5cd0b76659c4768d4a8fbf9a7619d336684adee891bd8b95bf5b3a625c5e8a26')}
gemma4_groups = {'Gemma-4-E4B-Q4_K_M': (10,
                        'mradermacher/gemma-4-E4B-it-GGUF',
                        'bccd4df108bbde6cd495f2594c17a5182bc59304',
                        'gemma-4-E4B-it.Q4_K_M.gguf',
                        5335290304,
                        'e5555564868766605415f0e1401feac79c9327333c051521934c90aea67df897',
                        '5a975c897b9bc51bf4eed8d5315ce36202b417e6f0ab8fab263df0b1fe0a2dce')}
minicpm_groups = {'MiniCPM5-2B-Q4_K_M': (
    10,
    'openbmb/MiniCPM5-2B-GGUF',
    '8ad02b786ab81e33d465e1c80562640c55ab2877',
    'MiniCPM5-2B-Q4_K_M.gguf',
    1561318368,
    'ec2d5801640099e97d8d7e8003ad4d81f336e757811f03a26173dddf386602fd',
    '84b1a63efd6a160be037098a0b39f26814731577580b4a14d08e319a874542ed')}
ornith_groups = {'Ornith-1.5-9B-Q4_K_M': (
    6,
    'protoLabsAI/Ornith-1.5-9B-MTP-GGUF',
    '5957ee5dcb88e9a9f4cd9a23c649320d20a574cd',
    'Ornith-1.5-9B-MTP-Q4_K_M.gguf',
    5780090432,
    'f92b36b167d67867c6304cad7d16405ba873aebe877d86e811757d713fd8a997',
    '9649c4ee055ba62f99367aa73a9a9ec34a4c7cf22e5ccdf5fee05d4923c288a6')}

gptoss_groups = {'GPT-OSS-20B-MXFP4': (
    10,
    'ggml-org/gpt-oss-20b-GGUF',
    '41e8a94d15d62070b36cf4553a0250717ecf46b8',
    'gpt-oss-20b-MXFP4.gguf',
    12109566624,
    '27cd6c432c7672cb812a92f611cf3ba7bbc35928262bb1e1253ff4ee6ae35901',
    '50e53174d2c20537d861a40959b04b02edb2f506303398ae9d675b0575c498c4')}
deepseek_groups = {'DeepSeek-VL2-Tiny-MLX-4bit': (
    1,
    'mlx-community/deepseek-vl2-tiny-4bit',
    '4772de7c997d0b115d14593051621bcf0fdcce84',
    'model.safetensors',
    2099712075,
    'b7afb62609eae2cfa0d1b79cbf9e72c2c80fd376ba783e730d24d89e47ce5a35',
    '66861539952f0952910ae8c60242720295454c186202e08719b997517cff0b91')}

community_q4_groups = {
    'Phi-3.5-Mini-Instruct-Q4_K_M': (
        4,
        'QuantFactory/Phi-3.5-mini-instruct-GGUF',
        'cb88a6c948766fc240bc811bf4d7f2f4ba94afaf',
        'Phi-3.5-mini-instruct.Q4_K_M.gguf',
        2393232384,
        '3ef532675b6684b28e0a1a0dca8b3bf4132673bf2294b7d87b41b1d64bb03bca',
        'e774736f4a40194a1e7bf9a62d6f7723649688c756598a3053260fe8541d27dd'),
    'Llama-3.2-1B-Instruct-Q4_K_M': (
        4,
        'second-state/Llama-3.2-1B-Instruct-GGUF',
        'ffae973dc8b47a497fae462fc1f882437e258bbf',
        'Llama-3.2-1B-Instruct-Q4_K_M.gguf',
        807694176,
        '26bac8efd811cb41a80db4393dbe5c8360abd54b98954ec766aa4ba7dacc0bc5',
        '9e0e10b0934da632e2ac2272078566c58e2da01325a88659ad8da7384b8775d2'),
    'SmolLM3-3B-Q4_K_M': (
        3,
        'mradermacher/SmolLM3-3B-GGUF',
        'a7c128fcc24fe261e0692d865a98064a63ed77f5',
        'SmolLM3-3B.Q4_K_M.gguf',
        1915305952,
        'a9cd572c1ea1eac5f3441ee90c536f02e646a8bb743f40f2f850d8ae954f48c2',
        'aa0c0bfd93278339a49cf07b0959e9d8091c17ccc286677c8c11165d411112ec'),
    'Granite-3.3-2B-Instruct-Q4_K_M': (
        3,
        'mradermacher/granite-3.3-2b-instruct-GGUF',
        'dcd0828c0264d0e5e64f5117be7054ffc49e475e',
        'granite-3.3-2b-instruct.Q4_K_M.gguf',
        1545303776,
        '036d39caab1cac79934ef8c1b03f67b8756a960d9205ee5571d395007986ff28',
        'f93aaede34f1846282e956b61fef2acfecadbbc8a639c0994568e7e32cdaa39d'),
}

group_name, family_prefix, community_groups = next((
    (name, prefix, groups) for name, prefix, groups in (
        ('qwen35', 'Qwen3.5-4B', qwen35_groups),
        ('communityq4', family.removesuffix('-Q4_K_M'), community_q4_groups),
        ('ornith', 'Ornith-1.5-9B', ornith_groups),
        ('deepseek', 'DeepSeek-VL2-Tiny', deepseek_groups),
        ('gptoss', 'GPT-OSS-20B', gptoss_groups),
        ('minicpm5', 'MiniCPM5-2B', minicpm_groups),
        ('gemma4', 'Gemma-4-E4B', gemma4_groups),
    ) if family in groups
), (None, None, {}))
community = group_name is not None
families = ('LFM3-1.7B', 'Qwen4-35B-A3B', 'Mistral-7B-Instruct-v0.3', *dory_groups, 'Inkling-2-Mini', *qwen35_groups, *gemma4_groups, *minicpm_groups, *ornith_groups, *gptoss_groups, *deepseek_groups, *community_q4_groups)
inkling = family == 'Inkling-2-Mini'
dory = family in dory_groups
assert family in families
mistral = family == families[2]
qwen = family == 'Qwen4-35B-A3B'
registry = root/'src/data/sii-torrent'
license_file = root/'public/capsules'/family/'LICENSE.txt'
license_text = license_file.read_bytes()
if community:
    count, repo, revision, filename, size, expected, license_sha = community_groups[family]
    assert hashlib.sha256(license_text).hexdigest() == license_sha
    assert not catalog['sponges'] and len(catalog['capsules']) == count and not catalog['upstream_models']
    base = catalog['base_sponge_direct']
    donor, = base['shards']
    assert base['hosted_on_r2'] is False and base['upstream_repo'] == repo and base['revision'] == revision
    assert donor['filename'] == filename and donor['size_bytes'] == size and donor['sha256'] == expected
    assert donor['direct_url'] == 'https://huggingface.co/'+repo+'/resolve/'+revision+'/'+filename
elif inkling:
    assert hashlib.sha256(license_text).hexdigest() == '79edf7ef7605cb26d558277a7cb363e4c11f13b85c810cd418bfc117ca2dcb89'
    assert not catalog['sponges'] and len(catalog['capsules']) == 1 and not catalog['upstream_models']
    base = catalog['base_sponge_direct']
    donor, = base['shards']
    assert base['hosted_on_r2'] is False and base['upstream_repo'] == 'ggml-org/Inkling-2-Mini-GGUF'
    assert base['revision'] == '0bdc580634ceac4c4d921f452777bf44228de9af'
    assert donor['sha256'] == 'd57542f8aea5d7639beba5fc4ae7f584754916f63ac5d5a69328c27f652f45da'
    assert donor['size_bytes'] == 27820099264 and donor['filename'] == 'Inkling-2-Mini-Q8_0.gguf'
    assert donor['direct_url'] == 'https://huggingface.co/'+base['upstream_repo']+'/resolve/'+base['revision']+'/'+donor['filename']
elif dory:
    count, donor_sha, license_sha = dory_groups[family]
    assert hashlib.sha256(license_text).hexdigest() == license_sha
    assert not catalog['sponges'] and len(catalog['capsules']) == count and not catalog['upstream_models']
    base = catalog['base_sponge_direct']
    assert len(base['shards']) == 1 and base['hosted_on_r2'] is False
    donor = base['shards'][0]
    assert donor['sha256'] == donor_sha and donor['filename'] == family+'.gguf'
    assert base['upstream_repo'] == 'niruai/NVIDIA-Nemotron-Labs-Dory2.0-4B-GGUF'
    assert base['revision'] == '6f16393cbbf5ad26a29b52dbc61e57852aaeac87'
    assert donor['direct_url'] == 'https://huggingface.co/'+base['upstream_repo']+'/resolve/'+base['revision']+'/'+donor['filename']
elif mistral:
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
other = [r for r in previous['rows'] if r['key'].split('/')[1] != family]
old_meta = json.loads((registry/'metainfo.json').read_text())
metadata = {r['file']:old_meta[r['file']] for r in other}
rows = []
for c in catalog['capsules'] + catalog['sponges']:
    kind = 'siic' if 'siic_file' in c else 'siis'
    file = c[kind+'_file']
    prefix_id = 'Dory2.0-4B' if dory else family_prefix if community else family
    suffix = r'-(?:[A-Za-z0-9_-]+|SRIQ-v1[.]5-Q4_K_M)' if group_name == 'minicpm5' else r'-[A-Za-z0-9_-]+'
    if group_name == 'communityq4' and c['id'] == 'Granite-3.3-2B-Instruct-Literary-Writer-v0.1-Q4_K_M':
        suffix = r'-Literary-Writer-v0[.]1-Q4_K_M'
    if group_name == 'gptoss':
        suffix = r'-(?:[A-Za-z0-9_-]+|GLM-4[.]6-Distill)-MXFP4'
    assert re.fullmatch(re.escape(prefix_id)+suffix+r'\.sii[cs]',file)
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
    if dory or mistral or inkling or community:
        assert not c['companion_files']
        assert c['required_sponge_sha256'] == donor['sha256']
        assert c['required_sponge_size_bytes'] == donor['size_bytes']
        assert [m['url'] for m in c['sponge_sources']] == [donor['direct_url']]
        assert c['first_use_bytes'] == size + donor['size_bytes']
    if dory or inkling or community:
        assert c['infohash'] == infohash
        assert c['upstream_repo'].encode() in license_text and pin['revision'].encode() in license_text
        if community:
            expected_license = 'Apache-2.0'
            if group_name == 'ornith' and c['id'] != 'Ornith-1.5-9B-Junafinity-Uncensored-Q4_K_M':
                expected_license = 'MIT'
            if group_name == 'communityq4':
                if family == 'Phi-3.5-Mini-Instruct-Q4_K_M':
                    expected_license = 'MIT'
                if family == 'Llama-3.2-1B-Instruct-Q4_K_M':
                    assert 'Built with Llama' in license_text.decode()
                    expected_license = {
                        'Llama-3.2-1B-Instruct-Distil-PII-Q4_K_M': 'Llama 3.2 + Distil Labs terms',
                        'Llama-3.2-1B-Instruct-Tool-Calling-V2-Q4_K_M': 'Llama 3.2 and Apache-2.0 fine-tune',
                    }.get(c['id'], 'Llama 3.2 Community License')
            quant = 'MXFP4' if group_name == 'gptoss' else 'Q4_K_M'
            if group_name == 'deepseek':
                expected_license = 'DeepSeek Model License' + (' + Apache-2.0' if c['publisher'] == 'gaoqie' else '')
                quant = 'MLX 4-bit'
            assert c['license'] == expected_license and c['quant'] == quant
            if group_name == 'deepseek':
                assert pin['converted'] and file.endswith('-MLX-4bit.siic')
                assert c['target_filename'] == c['id']+'.safetensors'
                assert pin['file'] == 'model.safetensors.index.json' and pin['shards'] == c['source_files']
                assert c['upstream_url'] == 'https://huggingface.co/'+c['upstream_repo']+'/tree/'+pin['revision']
                assert len(pin['shards']) == 2
                for idx, source in enumerate(pin['shards'], 1):
                    assert source['filename'] == f'model-{idx:05d}-of-00002.safetensors'
                    assert source['url'] == c['upstream_url'].replace('/tree/', '/resolve/')+'/'+source['filename']
                    assert re.fullmatch('[a-f0-9]{64}', source['sha256'])
            else:
                assert file.endswith('-'+quant+'.siic')
                assert c['upstream_url'] == 'https://huggingface.co/'+c['upstream_repo']+'/resolve/'+pin['revision']+'/'+pin['file']
            assert c['upstream_model'].encode() in license_text
        elif inkling:
            assert c['license'] == 'Apache-2.0' and c['quant'] == 'Q8_0'
            assert c['id'] == 'Inkling-2-Mini-Deloop-Q8_0' and c['upstream_repo'] == 'ilintar/Inkling_2_Mini_deloop-GGUF'
            assert c['siic_sha256'] == '74ce7c7060ea1eba80b5b7b9846c3e9849a34e967b8cab97e5232ed134f326b2'
            assert c['siit_sha256'] == '110a1396a5eefa33590c878fc81731f8e400d5ccccdbd61c7eaf6875dba50cab'
            assert c['target_sha256'] == '09ab00b6cced0813966105789414fe108450ad9aa7bee156bf44523beb3cae2e'
        else:
            assert c['license'] == 'OpenMDW-1.1'
            assert family == 'Dory2.0-4B-'+c['quant'] and file.endswith('-'+c['quant']+'.siic')
        assert file == c['id']+'.siic' and c['siit_file'] == c['id']+'.siit'
        assert c['r2_siic_key'] == 'capsules/'+family+'/'+file
        assert c['r2_siit_key'] == 'torrents/'+family+'/'+proof.name
        assert c['upstream_revision'] == pin['revision']
        # Only the Jafra release lives under gguf/ in its source repository.
        folder = 'gguf/' if group_name == 'minicpm5' and c['id'] == 'MiniCPM5-2B-Jafra-Z-v2-Q4_K_M' else ''
        if group_name != 'deepseek':
            assert '/' not in c['target_filename'] and pin['file'] == folder + c['target_filename']
        comment = comment.replace('LFM Open License v1.0', c['license'])
    if mistral:
        if c['id'] == finetune_id:
            assert c['license'] is None and c['distribution'] == 'By permission for Super ii and BitTorrent'
            assert c['siic_sha256'] == 'b2bd002b490c6c6ab91ee7e3e75defb1392aab023b2af2626069dd40920a291f'
            assert c['target_sha256'] == 'ef280ef4b83572e7caa559ad9c50738cfc53c0ef5d1ed02ede78cbb54e8332a9'
            assert c['fine_tune_url'].encode() in license_text and c['upstream_repo'].encode() in license_text
            comment = c['attribution']+'. '+c['distribution']+'. Package SHA-256 '+c[kind+'_sha256']
        else:
            assert c['license'] == 'Apache-2.0'
            comment = comment.replace('LFM Open License v1.0', 'Apache-2.0')
    if qwen:
        comment = comment.replace('LFM Open License v1.0','Apache-2.0')
        base = catalog['base_sponge_direct']
        assert c['required_sponge_sha256'] == base['shards'][0]['sha256']
        assert pin['companion_sha256'] == base['shards'][1]['sha256'] == c['companion_files'][0]['sha256']
        assert pin['companion'] == c['companion_files'][0]['filename']
        assert c['original_size_bytes'] == sum(part['size_bytes'] for part in base['shards'])
        assert [c['sponge_sources'][0]['url'],c['companion_files'][0]['sources'][0]['url']] == [part['direct_url'] for part in base['shards']]
        assert all('/resolve/'+base['revision']+'/' in part['direct_url'] for part in base['shards'])
    if group_name == 'deepseek':
        comment = ('Super ii converted BF16 to MLX 4-bit. The Capsule restores the converted file exactly. '
                   + c['upstream_url'] + '. DeepSeek Model License section 5 and Attachment A apply. '
                   + origin+'/capsules/'+family+'/LICENSE.txt. SHA-256 '+c['siic_sha256'])
    elif pin.get('converted'):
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
if not mistral and not dory and not inkling and not community:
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
if not qwen and not mistral and not dory and not inkling and not community:
    catalog['packaging']='Sii Press preserves the exact packaged file. Turkish SFT and DPO were converted from BF16 to GGUF Q4_0 by Super ii. See /torrents/benchmark.json.'
for c in catalog['capsules']+catalog['sponges']:
    c.pop('header_bytes',None)
    c['sponge_sources']=[v for v in c.get('sponge_sources',[]) if v['format'] in ('siis','raw') and v['url'].startswith('https://')]
    c['model_page']=origin+'/models/releases/sii/'+c['id']
    c['unfold_command']='sii-open "'+c['public_url'].rsplit('/',1)[-1]+'"'
    for mirror in c['sponge_sources']:
        if not qwen and not mistral and not dory and not inkling and not community and mirror.get('provider')=='huggingface':
            base_pin=next(pin for pin in source_pins.values() if pin['target']==c['required_sponge_sha256'])
            mirror['url']=mirror['url'].replace('/resolve/main/','/resolve/'+base_pin['revision']+'/')
client = catalog['client_binaries'][0]
assert digest(src/client['filename']) == client['sha256']
# Keep archived installers working even when an older family is repacked.
current = previous['client']
archived = previous.get('previousClient', current)
if group_name == 'gptoss':
    assert client['version'] == '0.5.2' and client['sha256'] == '32ac42dabd3a7ddb29d475407a2a0d1298faba6f078fcd328860fc6ba1644dd7'
    if current['version'] == '0.5.1':
        archived, current = current, client
if qwen:
    upstream = dict(id=base['id'],title=base['title'],file=base['shards'][0]['filename'],
        output=base['shards'][0]['filename'],repo=base['upstream_repo'],revision=base['revision'],
        size=sum(s['size_bytes'] for s in base['shards']),target=base['shards'][0]['sha256'],shards=base['shards'])
else:
    upstream = previous['upstream']
legacy = previous.get('legacyClient',previous['client'])
(registry/'release.json').write_text(json.dumps(dict(rows=rows,client=current,previousClient=archived,legacyClient=legacy,upstream=upstream),indent=2)+'\n')
if mistral:
    finetune = next(c for c in catalog['capsules'] if c['id']==finetune_id)
    helper = root/'public/clients/mistral-chat.py'
    catalog['chat_helper'] = {'path':'/clients/mistral-chat.py', 'sha256': digest(helper)}
    base['model_page'] = origin+'/models/releases/sii/'+base['id']
    external = dict(id=base['id'],title=base['title'],repo=base['upstream_repo'],revision=base['revision'],
        output=donor['filename'],file=donor['filename'],size=donor['size_bytes'],target=donor['sha256'],url=donor['direct_url'])
    (registry/'mistral.json').write_text(json.dumps(dict(base=external,finetune=dict(id=finetune_id,source=finetune['fine_tune_url']),chat=catalog['chat_helper']),indent=2,ensure_ascii=False)+'\n')
if inkling:
    helper = root/'public/clients/inkling-chat.py'
    catalog['chat_helper'] = {'path':'/clients/inkling-chat.py','sha256':digest(helper)}
    base['model_page'] = origin+'/models/releases/sii/'+base['id']
    external = dict(id=base['id'],title=base['title'],repo=base['upstream_repo'],revision=base['revision'],
        output=donor['filename'],file=donor['filename'],size=donor['size_bytes'],target=donor['sha256'],url=donor['direct_url'])
    (registry/'inkling.json').write_text(json.dumps(dict(base=external,chat=catalog['chat_helper'],
        runtime=catalog['runtime_url']),indent=2,ensure_ascii=False)+'\n')
if community:
    helper = root/'public/clients'/f'{group_name}-chat.py'
    catalog['chat_helper'] = {'path':'/clients/'+helper.name, 'sha256':digest(helper)}
    base['model_page'] = origin+'/models/releases/sii/'+base['id']
    bases = []
    variants = {}
    for name, config in community_groups.items():
        group = catalog if name == family else json.loads((root/'public/capsules'/name/'catalog.json').read_text())
        ref = group['base_sponge_direct']
        part, = ref['shards']
        assert part['sha256'] == config[5]
        bases.append(dict(family=name,id=ref['id'],title=ref['title'],repo=ref['upstream_repo'],revision=ref['revision'],
            output=part['filename'],file=part['filename'],size=part['size_bytes'],target=part['sha256'],url=part['direct_url']))
        for entry in group['capsules']:
            variants[entry['id']] = {key:entry[key] for key in ('publisher','task','upstream_model')}
            if group_name in ('ornith', 'deepseek', 'communityq4'):
                variants[entry['id']]['license'] = entry['license']
    (registry/f'{group_name}.json').write_text(json.dumps(dict(bases=bases,variants=variants,chat=catalog['chat_helper'],
        runtime=catalog['runtime_url']),indent=2,ensure_ascii=False)+'\n')
if dory:
    helper = root/'public/clients/dory-chat.py'
    catalog['chat_helper'] = {'path':'/clients/dory-chat.py', 'sha256':digest(helper)}
    base['model_page'] = origin+'/models/releases/sii/'+base['id']
    bases = []
    for name, (_, expected, _) in dory_groups.items():
        group = catalog if name == family else json.loads((root/'public/capsules'/name/'catalog.json').read_text())
        ref = group['base_sponge_direct']
        part, = ref['shards']
        assert part['sha256'] == expected
        bases.append(dict(id=ref['id'],title=ref['title'],repo=ref['upstream_repo'],revision=ref['revision'],
            output=part['filename'],file=part['filename'],size=part['size_bytes'],target=expected,url=part['direct_url']))
    (registry/'dory.json').write_text(json.dumps(dict(bases=bases,chat=catalog['chat_helper'],
        runtime=catalog['runtime_url']),indent=2,ensure_ascii=False)+'\n')
for name in families:
    output = root/'public/capsules'/name/'catalog.json'
    data = catalog if name == family else json.loads(output.read_text())
    data['client_binaries'] = [current]
    data['client_installer'] = catalog['client_installer']
    output.write_text(json.dumps(data,indent=2,ensure_ascii=False)+'\n')
