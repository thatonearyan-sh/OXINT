"""Non-secret, device-local CLI display preferences."""
import json
import os
from pathlib import Path

def _path():
    base = os.environ.get('XDG_CONFIG_HOME') or (str(Path.home() / 'AppData' / 'Roaming') if os.name == 'nt' else str(Path.home() / '.config'))
    return Path(base) / 'oxint' / 'preferences.json'

def get_format():
    try:
        value=json.loads(_path().read_text(encoding='utf8')).get('format')
        return value if value in ('json','hrs') else None
    except (OSError,ValueError,TypeError,AttributeError):return None

def set_format(value):
    if value not in ('json','hrs',None):raise ValueError('Invalid output format')
    path=_path();path.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
    tmp=path.with_name(path.name+'.'+str(os.getpid())+'.tmp')
    try:
        fd=os.open(tmp,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
        with os.fdopen(fd,'w',encoding='utf8') as f:json.dump({'format':value},f)
        os.replace(tmp,path)
    finally:
        try:tmp.unlink()
        except FileNotFoundError:pass
