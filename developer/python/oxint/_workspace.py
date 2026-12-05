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
ENTER, HOLD, LEAVE = .95, 1., 1.15
OXINT_TIME, ARYAN_TIME = ENTER + HOLD + LEAVE + .15, 7.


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
    if not animated:
        phase = ENTER
    else:
        phase = (elapsed + ENTER) % (OXINT_TIME + ARYAN_TIME)
    result = []
    if phase < OXINT_TIME:
        width = len(OXINT_BY[0]); center = (columns - width) // 2
        if phase < ENTER: offset = center - round((width + center) * (1 - phase / ENTER) ** 2)
        elif phase < ENTER + HOLD: offset = center
        else: offset = center + round((columns - center) * min(1., (phase - ENTER - HOLD) / LEAVE) ** 1.5)
        for letters, color in zip(OXINT_BY, COLORS):
            visible = (' ' * max(0, offset) + letters[max(0, -offset):])[:columns]
            result.append(color + visible.ljust(columns) + RESET)
    else:
        phase -= OXINT_TIME; width = len(ARYAN[0]); margin = max(0, (columns - width) // 2)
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


def menu_box(rain,selected):
    left=44;right=rain.width+4;inside=left+1+right
    lines=['╔'+'═'*inside+'╗']+['║'+' '*inside+'║']*6
    lines+=['╠'+'═'*inside+'╣','║'+' '*inside+'║','╠'+'═'*left+'╦'+'═'*right+'╣']
    first=(rain.height+2-len(MENU))//2
    for i in range(rain.height+2):
        menu=' '*left;index=i-first
        if 0<=index<len(MENU):
            key,label=MENU[index];item=f'[{key}] {label}';style='\033[7;36m' if key==selected else GREEN
            menu='  '+style+item+RESET+' '*(left-2-len(item))
        if i==0: panel=GREEN+'╔══ '+WHITE+'MATRIX STREAM'+GREEN+' '+'═'*(rain.width-17)+'╗'
        elif i==rain.height+1: panel=GREEN+'╚'+'═'*rain.width+'╝'
        else: panel=GREEN+'║'+RESET+' '*rain.width+GREEN+'║'
        lines.append('║'+menu+CYAN+'║ '+panel+RESET+CYAN+' ║')
    lines.append('╚'+'═'*left+'╩'+'═'*right+'╝')
    return ''.join(f'\033[{row};2H{CYAN}{line}{RESET}' for row,line in enumerate(lines,1))


def select_action(previous=''):
    """Return a selected digit, None on exit, or 'fallback' after terminal shrink."""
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
        start=time.monotonic();selected=previous if previous in '123456789ab' else '';size=None;redraw=True;last_header=None;next_rain=0;pending=b''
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
            if redraw:
                sys.stdout.write(menu_box(rain,selected))
                link=creator_link();column=3+max(0,(49+rain.width-len('t.me/thatonearyan'))//2)
                sys.stdout.write(f'\033[9;{column}H\033[4;36m{link}{RESET}')
                # Short instructions are inside the top panel, away from logo and link.
                hint='↑/↓ or 1–9 / a / b: select   Enter: open   0: exit'
                sys.stdout.write(f'\033[1;4H{CYAN} {hint} {RESET}')
            frame=header_rows(now-start,49+rain.width,animated)
            if redraw or (animated and frame!=last_header):
                sys.stdout.write(''.join(f'\033[{i+2};3H{line}' for i,line in enumerate(frame)));last_header=frame
            if redraw or (animated and now>=next_rain):
                if animated and now>=next_rain:rain.advance();next_rain=now+.065
                sys.stdout.write(''.join(f'\033[{12+i};50H{rain.row(i)}' for i in range(rain.height)))
            redraw=False;sys.stdout.flush()
            wait=.033 if animated else .2
            if select.select([fd],[],[],wait)[0]:
                data=os.read(fd,128)
                if not data:return None
                pending+=data
                while pending:
                    if pending.startswith(b'\x1b'):
                        if pending in (b'\x1b',b'\x1b['):break
                        if pending[:3] in (b'\x1b[A',b'\x1b[B'):
                            delta=-1 if pending[2:3]==b'A' else 1;pending=pending[3:]
                            index=next((i for i,(k,_) in enumerate(MENU) if k==selected),-1 if delta==1 else 0)
                            selected=MENU[(index+delta)%len(MENU)][0];redraw=True;continue
                        pending=pending[1:];continue
                    key=pending[:1];pending=pending[1:]
                    if key in (b'\x03',b'\x04',b'\x1a',b'q',b'Q',b'0'):return None
                    if key in (b'\r',b'\n'):
                        if selected=='0':return None
                        if selected:
                            keep_screen=True;return selected
                    elif b'1'<=key<=b'9' or key.lower() in (b'a',b'b'):selected=key.decode().lower();redraw=True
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


def draw_panel(title, body, footer='Esc: back', *, position=None, total=None):
    """Paint a framed action page inside the existing alternate screen."""
    cols,rows=dimensions()
    if cols<45 or rows<16:return False
    width=cols-2;inner=width-2
    cap=lambda value:_safe(value,100000)[:inner-2].ljust(inner-2)
    heading=' OXINT  /  '+_safe(title,36).upper()+' '
    heading=heading[:inner]
    out=[CYAN+'╔'+heading+'═'*(inner-len(heading))+'╗'+RESET]
    logo=header_rows(0,inner-2,False)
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
    sys.stdout.write(''.join(f'\033[{i+1};1H\033[2K{line}' for i,line in enumerate(out)) + f'\033[{rows};1H\033[2K');sys.stdout.flush();return True


def _raw_session(handler):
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
        try:sys.stdout.write('\033[?25h');sys.stdout.flush()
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
            data=os.read(fd,4096)
            if not data:return None
            for byte in data:
                if byte in (3,4,26,27):return None
                if byte in (10,13):return text
                if byte in (8,127):text=text[:-1];continue
                decoded=decoder.decode(bytes([byte]),final=False)
                if decoded and decoded.isprintable() and len(text)<2048:text+=decoded
    return _raw_session(interact)


def show_output(title,text):
    """Display a scrollable, terminal-control-safe response without re-querying."""
    import textwrap
    raw=str(text).splitlines() or ['No output.'];offset=0
    def interact(fd):
        nonlocal offset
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
            draw_panel(title,lines[offset:offset+height],'↑/↓: scroll   Enter / q: back',position=offset+1,total=len(lines))
            while not select.select([fd],[],[],.2)[0]:
                cols2,rows2=dimensions()
                if cols2!=cols or rows2!=rows:break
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
                    if key==b'j':offset+=1
                    if key==b'k':offset=max(0,offset-1)
    return _raw_session(interact)
