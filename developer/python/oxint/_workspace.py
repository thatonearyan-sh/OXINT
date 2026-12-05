"""Full-screen interactive workspace; no terminal control is used for piped output."""
import os
import random
import select
import shutil
import signal
import sys
import time

from ._ui import TITLE, COLORS, RESET, creator_link, supports_color

ARYAN = (
    " █████╗ ██████╗ ██╗   ██╗ █████╗ ███╗   ██╗",
    "██╔══██╗██╔══██╗╚██╗ ██╔╝██╔══██╗████╗  ██║",
    "███████║██████╔╝ ╚████╔╝ ███████║██╔██╗ ██║",
    "██╔══██║██╔══██╗  ╚██╔╝  ██╔══██║██╔██╗ ██║",
    "██║  ██║██║  ██║   ██║   ██║  ██║██║ ╚████║",
    "╚═╝  ╚═╝╚═╝  ╚═╝   ╚═╝  ╚═╝  ╚═╝╚═╝  ╚═══╝",
)
BY = ("", "", "█    ▄  ▄", "█▀▀▄ ▀▄▄█", "▀▀▀  ▄▄▄▀", "")
OXINT_BY = tuple(f'{large}  {small:<9}' for large, small in zip(TITLE, BY))
MENU = (('1','Lookup'),('2','Account'),('3','Usage & wallet'),('4','API workspace'),
        ('5','Diagnostics'),('6','Help'),('7','Update'),('8','Log out'),('9','Sign in'),('a','Tools'),('b','History'),('0','Exit'))
CYAN, GREEN, WHITE = '\033[36m', '\033[1;32m', '\033[1;37m'
GLYPHS = 'ｦｱｳｴｵｶｷｹｺｻｼｽｾｿﾀﾂﾃﾅﾆﾇﾈﾊﾋﾎﾏﾐﾑﾒﾓﾔﾕﾗﾘﾜ0123456789ABCDEF$#@%&*<>'
HOLD, ARYAN_TIME, SLIDE_SPEED = 1., 7., 24.


def dimensions():
    size = shutil.get_terminal_size((80, 24))
    return size.columns, size.lines


def available():
    # Windows Python has no termios; the line-mode workspace remains usable.
    if os.name == 'nt' or not (sys.stdin.isatty() and supports_color()): return False
    try:
        import termios
        termios.tcgetattr(sys.stdin.fileno())
    except (ImportError, OSError, ValueError): return False
    cols, rows = dimensions()
    return cols >= 69 and rows >= 23


def header_rows(elapsed, columns, animated=True):
    """The user's sliding OXINT BY and animated ARYAN header, clipped to the panel."""
    width = len(OXINT_BY[0]); center = (columns - width) // 2
    enter=(width+center)/SLIDE_SPEED; leave=(columns-center)/SLIDE_SPEED
    oxint_time=enter+HOLD+leave+.15
    phase=(elapsed+enter)%(oxint_time+ARYAN_TIME) if animated else enter
    result = []
    if phase < oxint_time:
        if phase < enter: offset = center - round((enter-phase)*SLIDE_SPEED)
        elif phase < enter + HOLD: offset = center
        else: offset = center + round(min(leave,phase-enter-HOLD)*SLIDE_SPEED)
        for letters, color in zip(OXINT_BY, COLORS):
            visible = (' ' * max(0, offset) + letters[max(0, -offset):])[:columns]
            result.append(color + visible.ljust(columns) + RESET)
    else:
        phase -= oxint_time; width = len(ARYAN[0]); margin = max(0, (columns - width) // 2)
        for letters, color in zip(ARYAN, COLORS):
            letters = letters.ljust(width)
            if phase < 3:
                edge = min(width - 1, int(phase / 3 * width))
                line = color + letters[:edge] + WHITE + '█' + ' ' * (width-edge-1)
            elif phase < 4.5:
                wave = int((phase-3)/1.5*width); lo,hi = max(0,wave-2), min(width,wave+3)
                line = color + letters[:lo] + WHITE + letters[lo:hi] + RESET + color + letters[hi:]
            elif phase < 6.2: line = color + letters
            else:
                edge=min(width-1,int((phase-6.2)/.8*width))
                line=' '*edge + WHITE+'█'+RESET+color+letters[edge+1:]
            result.append(' '*margin+line+RESET+' '*max(0,columns-width-margin))
    return result


class MatrixRain:
    def __init__(self,width,height):
        self.width,self.height=width,height
        self.drops=[random.randint(-height,0) for _ in range(width//2)]
        self.speeds=[random.uniform(.6,1.4) for _ in self.drops]
        self.accum=[0. for _ in self.drops]
        self.lengths=[random.randint(5,11) for _ in self.drops]
        self.chars=[[random.choice(GLYPHS) for _ in range(height)] for _ in self.drops]
    def advance(self):
        for col in range(len(self.drops)):
            self.accum[col]+=self.speeds[col];steps=int(self.accum[col])
            if steps:
                self.accum[col]-=steps;self.drops[col]+=steps
                for row in range(self.height):
                    if random.random()<.1:self.chars[col][row]=random.choice(GLYPHS)
            if self.drops[col]-self.lengths[col]>self.height:
                self.drops[col]=random.randint(-4,0);self.lengths[col]=random.randint(5,11);self.speeds[col]=random.uniform(.6,1.4)
    def row(self,row):
        cells=[]
        for col,head in enumerate(self.drops):
            distance=head-row
            color=WHITE if distance==0 else '\033[1;92m' if 0<distance<3 else '\033[32m' if 3<=distance<7 else '\033[2;32m' if 7<=distance<self.lengths[col] else None
            cells.append(color+self.chars[col][row]+RESET+' ' if color else '  ')
        return ''.join(cells)+' '*(self.width%2)


def menu_box(rain,selected,items=MENU):
    left=44;right=rain.width+4;inside=left+1+right
    lines=['╔'+'═'*inside+'╗']+['║'+' '*inside+'║']*6
    lines+=['╠'+'═'*inside+'╣','║'+' '*inside+'║','╠'+'═'*left+'╦'+'═'*right+'╣']
    first=(rain.height+2-len(items))//2
    for i in range(rain.height+2):
        menu=' '*left;index=i-first
        if 0<=index<len(items):
            key,label=items[index];item=f'[{key}] {label}';style='\033[7;36m' if key==selected else GREEN
            menu='  '+style+item+RESET+' '*(left-2-len(item))
        if i==0: panel=GREEN+'╔══ '+WHITE+'MATRIX STREAM'+GREEN+' '+'═'*(rain.width-17)+'╗'
        elif i==rain.height+1: panel=GREEN+'╚'+'═'*rain.width+'╝'
        else: panel=GREEN+'║'+RESET+' '*rain.width+GREEN+'║'
        lines.append('║'+menu+CYAN+'║ '+panel+RESET+CYAN+' ║')
    lines.append('╚'+'═'*left+'╩'+'═'*right+'╝')
    return ''.join(f'\033[{row};2H{CYAN}{line}{RESET}' for row,line in enumerate(lines,1))


def select_action(previous='', items=MENU):
    """Return a selected digit, None on exit, or 'fallback' after terminal shrink."""
    global _panel_cache
    _panel_cache=None
    import termios
    import tty
    fd=sys.stdin.fileno();saved=termios.tcgetattr(fd);old_handlers={};entered=False;keep_screen=False
    def interrupt(_signum,_frame): raise KeyboardInterrupt()
    try:
        for name in ('SIGTERM','SIGHUP','SIGTSTP'):
            sig=getattr(signal,name,None)
            if sig is not None:
                try: old_handlers[sig]=signal.signal(sig,interrupt)
                except (ValueError,OSError): pass
        tty.setcbreak(fd);sys.stdout.write('\033[?1049h\033[?25l');entered=True
        start=time.monotonic();selected=previous if previous in dict(items) else (items[0][0] if len(items)==1 else '');size=None;redraw=True;last_header=None;next_rain=0;pending=b''
        animated=os.environ.get('OXINT_NO_ANIMATION')!='1'
        while True:
            current=dimensions();now=time.monotonic()
            if current!=size:
                size=current
                if size[0]<69 or size[1]<23:return 'fallback'
                rain=MatrixRain(min(36,size[0]-52),min(13,size[1]-13))
                if not animated:
                    for _ in range(8): rain.advance()
                sys.stdout.write('\033[2J\033[H');redraw=True;last_header=None;next_rain=now
            out=[]
            if redraw:
                out.append(menu_box(rain,selected,items))
                link=creator_link();column=3+max(0,(49+rain.width-len('t.me/thatonearyan'))//2)
                out.append(f'\033[9;{column}H\033[4;36m{link}{RESET}')
                # Short instructions are inside the top panel, away from logo and link.
                hint='↑/↓ or key: select   Enter: open   Q: exit'
                out.append(f'\033[1;4H{CYAN} {hint} {RESET}')
            frame=header_rows(now-start,49+rain.width,animated)
            if redraw or (animated and frame!=last_header):
                out.append(''.join(f'\033[{i+2};3H{line}' for i,line in enumerate(frame)));last_header=frame
            if redraw or (animated and now>=next_rain):
                if animated and now>=next_rain:rain.advance();next_rain=now+.065
                out.append(''.join(f'\033[{12+i};50H{rain.row(i)}' for i in range(rain.height)))
            redraw=False
            if out:sys.stdout.write(''.join(out));sys.stdout.flush()
            wait=.016 if animated else .2
            if select.select([fd],[],[],wait)[0]:
                data=os.read(fd,128)
                if not data:return None
                pending+=data
                while pending:
                    if pending.startswith(b'\x1b'):
                        if pending in (b'\x1b',b'\x1b['):break
                        if pending[:3] in (b'\x1b[A',b'\x1b[B'):
                            delta=-1 if pending[2:3]==b'A' else 1;pending=pending[3:]
                            index=next((i for i,(k,_) in enumerate(items) if k==selected),-1 if delta==1 else 0)
                            selected=items[(index+delta)%len(items)][0];redraw=True;continue
                        pending=pending[1:];continue
                    key=pending[:1];pending=pending[1:]
                    if key in (b'\x03',b'\x04',b'\x1a',b'q',b'Q',b'0'):return None
                    if key in (b'\r',b'\n'):
                        if selected=='0':return None
                        if selected:
                            keep_screen=True;return selected
                    elif key.decode(errors='ignore').lower() in dict(items):selected=key.decode().lower();redraw=True
    except (KeyboardInterrupt,EOFError):return None
    finally:
        for sig,handler in old_handlers.items():signal.signal(sig,handler)
        try: termios.tcsetattr(fd,termios.TCSADRAIN,saved)
        except (OSError,termios.error):pass
        if entered:
            try: sys.stdout.write(RESET+'\033[?25h'+('' if keep_screen else '\033[?1049l'));sys.stdout.flush()
            except (OSError,ValueError):pass


def close_screen():
    """Leave the workspace without touching the normal terminal scrollback."""
    try: sys.stdout.write(RESET+'\033[?25h\033[?1049l');sys.stdout.flush()
    except (OSError,ValueError): pass


def _safe(value, limit=100000):
    from ._ui import clean
    return clean(value, limit)


def _cell_width(char):
    import unicodedata
    if unicodedata.combining(char) or unicodedata.category(char) in ('Mn','Me','Cf'):return 0
    code=ord(char)
    return 2 if unicodedata.east_asian_width(char) in ('W','F') or 0x1f300<=code<=0x1faff else 1


def _fit_cells(value,width):
    text=_safe(value,100000);out=[];used=0
    for char in text:
        w=_cell_width(char)
        if used+w>width:break
        out.append(char);used+=w
    return ''.join(out)+' '*max(0,width-used)


def _editor_lines(text,cursor,width):
    # NUL cannot be typed; use it to locate the cursor even when the query contains '|'.
    marked=text[:cursor]+'\0'+text[cursor:];lines=[];line='';used=0;cursorline=0
    for char in marked:
        if char=='\n':lines.append(line);line='';used=0;continue
        w=1 if char=='\0' else _cell_width(char)
        if used+w>width:lines.append(line);line='';used=0
        if char=='\0':cursorline=len(lines);line+='|'
        else:line+=char
        used+=w
    lines.append(line)
    return lines,cursorline


LOOKUP_TYPES=('Email','Full name','Telephone','Password','Nickname','Passport number','Link','VK ID','IP','Document number','Steam ID','SSN','Taxpayer number','Company name','Facebook ID','Car number','SNILS number','Contact person','VIN','Login','Telegram ID','App name','Domain','Instagram identifier')

def _lookup_lines(width):
    lines=[];line=''
    for item in LOOKUP_TYPES:
        new=line+' · '+item if line else item
        if len(new)>width and line:lines.append(line);line=item
        else:line=new
    if line:lines.append(line)
    return lines

def _editor_layout(text,cursor,width):
    lines=[];line='';used=0;cursorline=cursorcol=0
    for char in text[:cursor]+'\0'+text[cursor:]:
        if char=='\n':lines.append(line);line='';used=0;continue
        if char=='\0':
            if used>=width:lines.append(line);line='';used=0
            cursorline=len(lines);cursorcol=used;continue
        w=_cell_width(char)
        if used+w>width:lines.append(line);line='';used=0
        line+=char;used+=w
    lines.append(line)
    return lines,cursorline,cursorcol

_panel_cache=None

def draw_panel(title, body, footer='Esc: back', *, position=None, total=None, stream=None):
    """Paint a framed action page inside the existing alternate screen."""
    cols,rows=dimensions()
    if cols<45 or rows<16:return False
    width=cols-2;inner=width-2
    cap=lambda value:_fit_cells(value,inner-2)
    heading=' OXINT  /  '+_safe(title,36).upper()+' '
    heading=heading[:inner]
    out=[CYAN+'╔'+heading+'═'*(inner-len(heading))+'╗'+RESET]
    logo=header_rows(time.monotonic(),inner-2,os.environ.get('OXINT_NO_ANIMATION')!='1')
    for line in logo:out.append(CYAN+'║ '+RESET+line+CYAN+' ║'+RESET)
    label='t.me/thatonearyan';left=max(0,(inner-len(label))//2)
    # OSC 8 is only emitted in terminals known to support it.
    link=creator_link(); visible=label if link!= 'https://'+label else 'https://'+label
    left=max(0,(inner-len(visible))//2)
    out.append(CYAN+'║'+(' '*left)+'\033[4;36m'+link+RESET+' '*(inner-left-len(visible))+CYAN+'║'+RESET)
    out.append(CYAN+'╠'+'═'*inner+'╣'+RESET)
    usable=rows-11
    for i in range(usable):
        text=body[i] if i<len(body) else ''
        out.append(CYAN+'║ '+RESET+cap(text)+CYAN+' ║'+RESET)
    suffix=f'  {position}/{total}' if position is not None and total else ''
    foot=' '+_safe(footer,inner)+suffix+' ';foot=foot[:inner]
    out.append(CYAN+'╚'+foot+'═'*(inner-len(foot))+'╝'+RESET)
    global _panel_cache
    output=stream or sys.stdout;key=(id(output),cols,rows);old=_panel_cache[1] if _panel_cache and _panel_cache[0]==key else []
    changed=''.join(f'\033[{i+1};1H\033[2K{line}' for i,line in enumerate(out) if i>=len(old) or old[i]!=line)
    _panel_cache=(key,out)
    if changed:output.write('\0337'+changed+'\0338');output.flush()
    return True


def _raw_session(handler):
    global _panel_cache
    _panel_cache=None
    import termios,tty
    fd=sys.stdin.fileno();saved=termios.tcgetattr(fd);old={}
    def interrupted(_sig,_frame):raise SystemExit(0)
    try:
        for name in ('SIGTERM','SIGHUP','SIGTSTP'):
            sig=getattr(signal,name,None)
            if sig is not None:
                try:old[sig]=signal.signal(sig,interrupted)
                except (ValueError,OSError):pass
        tty.setcbreak(fd);sys.stdout.write('\033[?25l');sys.stdout.flush()
        return handler(fd)
    except (KeyboardInterrupt,EOFError):return None
    finally:
        try:termios.tcsetattr(fd,termios.TCSADRAIN,saved)
        except (OSError,termios.error):pass
        for sig,old_handler in old.items():signal.signal(sig,old_handler)
        try:sys.stdout.write('\033[0 q\033[?25h');sys.stdout.flush()
        except (OSError,ValueError):pass


def field(title,description,label,*,hidden=False):
    """Read one field in-place, with Escape/Ctrl-C cancellation and no echo."""
    import codecs
    def interact(fd):
        text='';decoder=codecs.getincrementaldecoder('utf-8')('ignore')
        while True:
            shown='•'*len(text) if hidden else text
            columns,_=dimensions();shown=shown[-max(1,columns-8):]
            if not draw_panel(title,list(description)+['',label,'> '+shown], 'Enter: continue   Esc: back'):return None
            while not select.select([fd],[],[],.2)[0]:
                columns,rows=dimensions()
                if columns<45 or rows<16:return None
                if os.environ.get('OXINT_NO_ANIMATION')!='1':break
            if not select.select([fd],[],[],0)[0]:continue
            data=os.read(fd,4096)
            if not data:return None
            for byte in data:
                if byte in (3,4,26,27):return None
                if byte in (10,13):return text
                if byte in (8,127):text=text[:-1];continue
                decoded=decoder.decode(bytes([byte]),final=False)
                if decoded and decoded.isprintable() and len(text)<2048:text+=decoded
    return _raw_session(interact)


def show_output(title,text,*,alternate_text=None,alternate_key=None):
    """Display a scrollable, terminal-control-safe response without re-querying."""
    import textwrap
    raw=str(text).splitlines() or ['No output.'];original=raw;alternate=str(alternate_text).splitlines() if alternate_text is not None else None;offset=0
    def interact(fd):
        nonlocal offset,raw
        pending=b''
        while True:
            cols,rows=dimensions()
            if cols<45 or rows<16:return None
            width=max(1,cols-6);lines=[]
            for source in raw[:5000]:
                safe=_safe(source,100000)
                lines.extend(textwrap.wrap(safe,width=width,replace_whitespace=False,drop_whitespace=False) or [''])
                if len(lines)>=10000:break
            if len(raw)>5000 or len(lines)>=10000:lines=lines[:9999]+['... output truncated on screen; use the command line for full JSON.']
            height=rows-11;offset=max(0,min(offset,max(0,len(lines)-height)))
            draw_panel(title,lines[offset:offset+height],('↑/↓: scroll   '+(str(alternate_key).upper()+': switch view   ' if alternate is not None else '')+'Enter / q: back'),position=offset+1,total=len(lines))
            while not select.select([fd],[],[],.2)[0]:
                cols2,rows2=dimensions()
                if cols2!=cols or rows2!=rows or os.environ.get('OXINT_NO_ANIMATION')!='1':break
            else:
                data=os.read(fd,1024)
                if not data:return None
                pending+=data
                while pending:
                    if pending.startswith(b'\x1b'):
                        if pending in (b'\x1b',b'\x1b['):
                            # Escape alone returns after a short timeout; preserve split arrow sequences.
                            if select.select([fd],[],[],.05)[0]:pending+=os.read(fd,1024);continue
                            return None
                        if pending[:3]==b'\x1b[A':offset=max(0,offset-1);pending=pending[3:];continue
                        if pending[:3]==b'\x1b[B':offset=min(max(0,len(lines)-height),offset+1);pending=pending[3:];continue
                        return None
                    key,pending=pending[:1],pending[1:]
                    if key in (b'\r',b'\n',b'q',b'Q',b'\x03',b'\x04'):return None
                    if alternate is not None and key.decode(errors='ignore').lower()==str(alternate_key).lower():raw=alternate if raw is original else original;offset=0;continue
                    if key==b'j':offset+=1
                    if key==b'k':offset=max(0,offset-1)
    return _raw_session(interact)


def choose(title, options, *, description=(), searchable=False):
    """Choose a (value, label) pair; searchable lists keep the first Any choice visible."""
    import codecs
    def interact(fd):
        query=''; index=0; pending=b''; decoder=codecs.getincrementaldecoder('utf-8')('ignore')
        while True:
            cols, rows = dimensions()
            if cols < 45 or rows < 16: return None
            matches = [(v,l) for v,l in options[1:] if query.casefold() in l.casefold()] if searchable else list(options)
            visible = [options[0]] + matches if searchable and options else matches
            index = max(0,min(index,len(visible)-1))
            height=max(1,rows-11-len(description)-(2 if searchable else 0))
            start=max(0,min(index-height+1,max(0,len(visible)-height)))
            body=list(description)
            if searchable: body += ['Filter: '+query+'|', '']
            for n,(value,label) in enumerate(visible[start:start+height],start):
                body.append(('  ❯ ' if n==index else '    ')+label)
            if not visible:body.append('  No choices available.')
            if not draw_panel(title,body,'↑/↓ select · Enter open · Esc back',position=index+1 if visible else None,total=len(visible)): return None
            if not select.select([fd],[],[],.1)[0]: continue
            data=os.read(fd,4096)
            if not data:return None
            pending+=data
            while pending:
                if pending.startswith(b'\x1b'):
                    if pending in (b'\x1b',b'\x1b['):
                        if select.select([fd],[],[],.04)[0]:pending+=os.read(fd,4096);continue
                        return None
                    if pending[:3] in (b'\x1b[A',b'\x1b[B'):
                        index=max(0,min(len(visible)-1,index+(-1 if pending[2:3]==b'A' else 1)));pending=pending[3:];continue
                    return None
                b,pending=pending[0],pending[1:]
                if b in (3,4,26):return None
                if b in (10,13):return visible[index][0] if visible else None
                if searchable:
                    if b in (8,127):query=query[:-1];index=0
                    else:
                        ch=decoder.decode(bytes([b]),final=False)
                        if ch and ch.isprintable() and len(query)<128:query+=ch;index=0
                elif 49 <= b <= 57 and b-49<len(visible):index=b-49
    return _raw_session(interact)


def query_editor(title='Lookup',description='Enter targets, one per line. Free allowance first.'):
    """Enter submits; Ctrl-J inserts a line break. No terminal escape bytes reach the query."""
    import codecs, termios
    def interact(fd):
        attrs=termios.tcgetattr(fd);attrs[0] &= ~termios.ICRNL;termios.tcsetattr(fd,termios.TCSANOW,attrs)
        text='';cursor=0;pending=b'';page=0;last_cursor_state=None;decoder=codecs.getincrementaldecoder('utf-8')('ignore')
        while True:
            cols,rows=dimensions()
            if cols<45 or rows<16:return None
            width=max(10,cols-10);content_width=width-2;lookup=title=='Lookup';desc=[description] if rows>=20 else [];available=rows-11
            display,cursorline,cursorcol=_editor_layout(text,cursor,content_width)
            height=max(1,min(3,available-len(desc)-(4 if lookup else 2)));start=max(0,cursorline-height+1)
            body=desc+['┌'+'─'*width+'┐']+['│ '+_fit_cells(line,content_width)+' │' for line in display[start:start+height]]
            while len(body)<len(desc)+1+height:body.append('│ '+_fit_cells('',content_width)+' │')
            body+=['└'+'─'*width+'┘']
            if lookup:
                categories=_lookup_lines(cols-8);room=available-len(body)-1;slots=max(1,room-(1 if room>=2 else 0));pages=max(1,(len(categories)+slots-1)//slots);page%=pages
                body+=['Search types'+(f' ({page+1}/{pages}, Tab: more)' if pages>1 else '')+':']+categories[page*slots:(page+1)*slots]
                if len(body)<available:body+=['Results depend on source data and account access.']
            footer='Enter: lookup · Ctrl-J/Shift-Enter: newline · Tab: types · Esc: back' if lookup else 'Enter: submit · Ctrl-J/Shift-Enter: newline · Esc: back'
            if not draw_panel(title,body,footer):return None
            cursor_state=(text,cursor,cols,rows,page)
            if cursor_state!=last_cursor_state:
                sys.stdout.write(f'\033[{11+len(desc)+cursorline-start};{5+cursorcol}H'+('\033[?25h\033[5 q' if last_cursor_state is None else ''));sys.stdout.flush();last_cursor_state=cursor_state
            if not select.select([fd],[],[],.033)[0]:continue
            data=os.read(fd,4096)
            if not data:return None
            pending+=data
            while pending:
                if pending.startswith(b'\x1b'):
                    sequences=(b'\x1b[A',b'\x1b[B',b'\x1b[C',b'\x1b[D',b'\x1b[H',b'\x1b[F',b'\x1b[3~',b'\x1b[13;2u',b'\x1b[27;2;13~')
                    match=next((seq for seq in sequences if pending.startswith(seq)),None)
                    if match is None:
                        if any(seq.startswith(pending) for seq in sequences) and select.select([fd],[],[],.05)[0]:pending+=os.read(fd,4096);continue
                        return None
                    pending=pending[len(match):]
                    if match in (b'\x1b[13;2u',b'\x1b[27;2;13~'):
                        if len(text)<2048:text=text[:cursor]+'\n'+text[cursor:];cursor+=1
                    elif match==b'\x1b[D':cursor=max(0,cursor-1)
                    elif match==b'\x1b[C':cursor=min(len(text),cursor+1)
                    elif match==b'\x1b[H':cursor=text.rfind('\n',0,cursor)+1
                    elif match==b'\x1b[F':
                        end=text.find('\n',cursor);cursor=len(text) if end<0 else end
                    elif match==b'\x1b[3~':text=text[:cursor]+text[cursor+1:]
                    else:
                        start=text.rfind('\n',0,cursor)+1;column=cursor-start
                        if match==b'\x1b[A' and start>0:
                            end=start-1;prev=text.rfind('\n',0,end)+1;cursor=min(prev+column,end)
                        elif match==b'\x1b[B':
                            end=text.find('\n',cursor)
                            if end>=0:
                                nxt=end+1;next_end=text.find('\n',nxt);cursor=min(nxt+column,len(text) if next_end<0 else next_end)
                    continue
                b,pending=pending[0],pending[1:]
                if b==9 and title=='Lookup':page+=1;continue
                if b in (3,4,26):return None
                if b==13:return text if text.strip() else None
                if b==10: ch='\n'
                elif b in (8,127):
                    if cursor:text=text[:cursor-1]+text[cursor:];cursor-=1
                    continue
                else:ch=decoder.decode(bytes([b]),final=False)
                if ch and (ch=='\n' or ch.isprintable()) and len(text)+len(ch)<=2048:
                    text=text[:cursor]+ch+text[cursor:];cursor+=len(ch)
    return _raw_session(interact)


class LoadingAnimation:
    """Keep the workspace header alive during blocking operations."""
    def __init__(self,title,stream):
        self.title=title;self.stream=stream;self.event=None;self.thread=None
    def start(self):
        if os.environ.get('OXINT_NO_ANIMATION')=='1':return
        import threading
        self.event=threading.Event();event=self.event
        def work():
            while not event.wait(.033):
                try:draw_panel(self.title,['Working…','Please wait.'],'Working',stream=self.stream)
                except (OSError,ValueError):return
        self.thread=threading.Thread(target=work,daemon=True);self.thread.start()
    def stop(self):
        if self.event:self.event.set()
        if self.thread:self.thread.join(timeout=1)
        self.event=None;self.thread=None
