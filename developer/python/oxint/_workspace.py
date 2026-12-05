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
MENU = (('1','Search'),('2','Account'),('3','Daily free usage'),('4','API workspace'),
        ('5','Diagnostics'),('6','Help'),('7','Update'),('8','Log out'),('9','Sign in'),('0','Exit'))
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
    return cols >= 69 and rows >= 21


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
    lines=['┌'+'─'*inside+'┐']+['│'+' '*inside+'│']*6
    lines+=['├'+'─'*inside+'┤','│'+' '*inside+'│','├'+'─'*left+'┬'+'─'*right+'┤']
    first=(rain.height+2-len(MENU))//2
    for i in range(rain.height+2):
        menu=' '*left;index=i-first
        if 0<=index<len(MENU):
            key,label=MENU[index];item=f'[{key}] {label}';style='\033[7;36m' if key==selected else GREEN
            menu='  '+style+item+RESET+' '*(left-2-len(item))
        if i==0: panel=GREEN+'┌── '+WHITE+'MATRIX STREAM'+GREEN+' '+'─'*(rain.width-17)+'┐'
        elif i==rain.height+1: panel=GREEN+'└'+'─'*rain.width+'┘'
        else: panel=GREEN+'│'+RESET+' '*rain.width+GREEN+'│'
        lines.append('│'+menu+CYAN+'│ '+panel+RESET+CYAN+' │')
    lines.append('└'+'─'*left+'┴'+'─'*right+'┘')
    return ''.join(f'\033[{row};2H{CYAN}{line}{RESET}' for row,line in enumerate(lines,1))


def select_action(previous=''):
    """Return a selected digit, None on exit, or 'fallback' after terminal shrink."""
    import termios
    import tty
    fd=sys.stdin.fileno();saved=termios.tcgetattr(fd);old_handlers={};entered=False
    def interrupt(_signum,_frame): raise KeyboardInterrupt()
    try:
        for name in ('SIGTERM','SIGHUP','SIGTSTP'):
            sig=getattr(signal,name,None)
            if sig is not None:
                try: old_handlers[sig]=signal.signal(sig,interrupt)
                except (ValueError,OSError): pass
        tty.setcbreak(fd);sys.stdout.write('\033[?1049h\033[?25l');entered=True
        start=time.monotonic();selected=previous if previous in '123456789' else '';size=None;redraw=True;last_header=None;next_rain=0;pending=b''
        animated=os.environ.get('OXINT_NO_ANIMATION')!='1'
        while True:
            current=dimensions();now=time.monotonic()
            if current!=size:
                size=current
                if size[0]<69 or size[1]<21:return 'fallback'
                rain=MatrixRain(min(36,size[0]-52),min(13,size[1]-13))
                if not animated:
                    for _ in range(8): rain.advance()
                sys.stdout.write('\033[2J\033[H');redraw=True;last_header=None;next_rain=now
            if redraw:
                sys.stdout.write(menu_box(rain,selected))
                link=creator_link();column=3+max(0,(49+rain.width-len('t.me/thatonearyan'))//2)
                sys.stdout.write(f'\033[9;{column}H\033[4;36m{link}{RESET}')
                # Short instructions are inside the top panel, away from logo and link.
                hint='↑/↓ or number: select   Enter: open   0: exit'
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
                        if selected:return selected
                    elif b'1'<=key<=b'9':selected=key.decode();redraw=True
    except (KeyboardInterrupt,EOFError):return None
    finally:
        for sig,handler in old_handlers.items():signal.signal(sig,handler)
        try: termios.tcsetattr(fd,termios.TCSADRAIN,saved)
        except (OSError,termios.error):pass
        if entered:
            try: sys.stdout.write(RESET+'\033[?25h\033[?1049l');sys.stdout.flush()
            except (OSError,ValueError):pass
