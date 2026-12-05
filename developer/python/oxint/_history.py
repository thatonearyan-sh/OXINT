"""Encrypted, device-local CLI lookup history (never stores credentials)."""
import base64
import hashlib
import json
import os
from pathlib import Path
import secrets
import time
from datetime import datetime, timezone
from cryptography.hazmat.primitives.ciphers.aead import AESGCM


def _path(base, account):
    name=hashlib.sha256((base+'\0'+account).encode()).hexdigest()
    root=Path(os.environ.get('XDG_DATA_HOME') or (Path.home()/'.local'/'share'))/'oxint'/'history'/name
    return name,root


def _key(base, account, vault, create=False):
    name,root=_path(base,account)
    root.mkdir(mode=0o700,parents=True,exist_ok=True)
    if root.is_symlink() or not root.is_dir(): raise RuntimeError('Local history folder is unsafe.')
    if os.name!='nt': os.chmod(root,0o700)
    service='oxint-cli-history:'+name
    key=vault.get_password(service,'key')
    if key is None and create:
        lock=root/'.key-lock'
        for _ in range(200):
            try: lock.mkdir(mode=0o700);break
            except FileExistsError: time.sleep(.025)
        else: raise RuntimeError('Local history key is busy; try again.')
        try:
            key=vault.get_password(service,'key')
            if key is None:
                if any(root.glob('*.json')): raise RuntimeError('Local history encryption key is missing.')
                key=base64.b64encode(secrets.token_bytes(32)).decode('ascii')
                vault.set_password(service,'key',key)
                if vault.get_password(service,'key') != key: raise RuntimeError('Could not securely save the history key.')
        finally: lock.rmdir()
    if key is None:
        if any(root.glob('*.json')): raise RuntimeError('Local history encryption key is missing.')
        return root,None
    try:
        raw=base64.b64decode(key,validate=True)
        if len(raw)!=32: raise ValueError()
        return root,raw
    except (ValueError,TypeError): raise RuntimeError('Invalid local history key.') from None


def save(base, account, vault, query, result, started_at=None):
    root,key=_key(base,account,vault,True)
    entry={'time':started_at or datetime.now(timezone.utc).isoformat(), 'query':query, 'result':result}
    nonce=secrets.token_bytes(12)
    raw=json.dumps(entry,ensure_ascii=False,separators=(',',':')).encode()
    box={'v':1,'nonce':base64.b64encode(nonce).decode(),'data':base64.b64encode(AESGCM(key).encrypt(nonce,raw,None)).decode()}
    name=secrets.token_hex(16);path=root/(name+'.json');temp=root/('.'+name+'.tmp')
    flags=os.O_WRONLY|os.O_CREAT|os.O_EXCL|getattr(os,'O_NOFOLLOW',0)
    fd=os.open(temp,flags,0o600)
    try:
        with os.fdopen(fd,'w',encoding='utf8') as f:
            json.dump(box,f,separators=(',',':'));f.flush();os.fsync(f.fileno())
        os.replace(temp,path)
        if os.name!='nt':
            dir_fd=os.open(root,os.O_RDONLY|getattr(os,'O_DIRECTORY',0))
            try:os.fsync(dir_fd)
            finally:os.close(dir_fd)
    finally:
        try:temp.unlink()
        except FileNotFoundError:pass


def entries(base,account,vault):
    root,key=_key(base,account,vault)
    if key is None:return []
    rows=[]
    for path in root.glob('*.json'):
        if path.is_symlink():continue
        try:
            box=json.loads(path.read_text(encoding='utf8'))
            if box.get('v')!=1:raise ValueError()
            raw=AESGCM(key).decrypt(base64.b64decode(box['nonce']),base64.b64decode(box['data']),None)
            row=json.loads(raw);row['_file']=path.name;rows.append(row)
        except Exception: raise RuntimeError('Could not decrypt a local history entry; it was not deleted.') from None
    return sorted(rows,key=lambda row:row.get('time',''),reverse=True)


def delete(base,account,filename):
    import re
    if not re.fullmatch(r'[0-9a-f]{32}\.json',filename):raise RuntimeError('Invalid history entry.')
    _,root=_path(base,account);(root/filename).unlink()
