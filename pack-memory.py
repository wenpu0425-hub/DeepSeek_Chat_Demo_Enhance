"""Reproduce the static Chinese embedding assets. No installation or code from the archive is run."""
import base64
import hashlib
import io
import json
from pathlib import Path
import sys
import tarfile
import requests

DEST = Path(__file__).resolve().parent / 'static' / 'memory'
HF = 'https://huggingface.co/Xenova/bge-small-zh-v1.5/resolve/75c43b069aac4d136ba6bc1122f995fedcfd2781/'
MODEL_SHA = '15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc'
ORT = 'https://registry.npmjs.org/onnxruntime-web/-/onnxruntime-web-1.17.3.tgz'
SRI = 'MSDrNUWgc1biP0YzY488OJ9n/jTMS9EXysgm9Aw4CUj2A836ALbO2J1sgzguWJeVUHTlM6p7tRzo8IGAgaXWKw=='
CHUNK = 3 * 1024 * 1024


def get(url):
    response = requests.get(url,timeout=(12,90))
    response.raise_for_status()
    return response.content


def pack():
    weights = get(HF+'onnx/model_quantized.onnx')
    if hashlib.sha256(weights).hexdigest()!=MODEL_SHA:
        raise ValueError('Unexpected BGE model hash')
    # Vocabulary entries can themselves contain Unicode line separators.
    ids = json.loads(get(HF+'tokenizer.json'))['model']['vocab']
    vocab = sorted(ids, key=ids.get)
    if len(vocab)!=21128 or vocab[101:103]!=['[CLS]','[SEP]']:
        raise ValueError('Unexpected BERT vocabulary')
    archive = get(ORT)
    if base64.b64encode(hashlib.sha512(archive).digest()).decode()!=SRI:
        raise ValueError('Unexpected ONNX Runtime package integrity')
    with tarfile.open(fileobj=io.BytesIO(archive),mode='r:gz') as tg:
        runtime = tg.extractfile('package/dist/ort.wasm.min.js').read().decode('utf8').split('//# sourceMappingURL')[0]
        wasm = tg.extractfile('package/dist/ort-wasm-simd.wasm').read()
    licenses = []
    for title,url in [
        ('BAAI BGE-small-zh-v1.5 (Xenova quantized export)', 'https://raw.githubusercontent.com/FlagOpen/FlagEmbedding/master/LICENSE'),
        ('Microsoft ONNX Runtime Web 1.17.3', 'https://raw.githubusercontent.com/microsoft/onnxruntime/v1.17.3/LICENSE')]:
        license_text = get(url).decode('utf8')
        if 'Permission is hereby granted' not in license_text:
            raise ValueError('Missing MIT license')
        licenses.append(title+'\n'+license_text)
    files = {'LICENSES.txt':'\n\n'.join(licenses).encode()}
    info = {'runtime':runtime,'vocab':vocab,'parts':[]}
    for name,blob in [('wasm',wasm),('model',weights)]:
        for start in range(0,len(blob),CHUNK):
            filename = name+'-'+str(start//CHUNK)+'.js'
            b64=base64.b64encode(blob[start:start+CHUNK])
            # file: supports local script tags even when fetch(file:) is disabled.
            files[filename]=b'BYOKMemory.part("'+b64+b'");\n'
            info['parts'].append([filename,hashlib.sha256(files[filename]).hexdigest()])
    files['engine.js']=('globalThis.BYOKEngine='+json.dumps(info,ensure_ascii=False,separators=(',',':'))+';\n').encode()
    return files


if __name__=='__main__':
    if DEST.exists():
        raise SystemExit('Existing memory directory left intact')
    files=pack()
    print(DEST,len(files),'new files',sum(map(len,files.values())),'bytes')
    for name,data in files.items():
        print(DEST / name,len(data))
    if sys.argv[1:]==['--write']:
        DEST.mkdir()
        for name,data in files.items():
            with (DEST/name).open('xb') as output:
                output.write(data)
