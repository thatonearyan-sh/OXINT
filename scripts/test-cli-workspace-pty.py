"""POSIX terminal regression checks. Runs offline and never makes searches."""
import fcntl
import os
import pty
import select
import signal
import struct
import subprocess
import sys
import termios
import time
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
ENV={**os.environ,'PYTHONPATH':str(ROOT/'developer/python'),'PYTHONDONTWRITEBYTECODE':'1','OXINT_NO_UPDATE_CHECK':'1','OXINT_NO_ANIMATION':'1','TERM':'xterm-256color','TERM_PROGRAM':'iTerm.app'}
COMMANDS=[[sys.executable,'-m','oxint.cli'],[os.environ.get('OXINT_TEST_NODE','node'),str(ROOT/'developer/node/cli.js')]]

class Terminal:
    def __init__(self,cmd,cols=90,rows=28,extra=None):
        self.master,self.slave=pty.openpty()
        fcntl.ioctl(self.slave,termios.TIOCSWINSZ,struct.pack('HHHH',rows,cols,0,0))
        self.before=termios.tcgetattr(self.slave);self.data=b''
        self.proc=subprocess.Popen(cmd,stdin=self.slave,stdout=self.slave,stderr=self.slave,env={**ENV,**(extra or {})},cwd=ROOT)
    def wait(self,needle,start=0,timeout=8):
        end=time.monotonic()+timeout
        while needle not in self.data[start:] and time.monotonic()<end:
            if select.select([self.master],[],[],.1)[0]:
                try:self.data+=os.read(self.master,65536)
                except OSError:break
        assert needle in self.data[start:],repr(self.data[-1000:])
    def send(self,data):os.write(self.master,data)
    def close(self):
        if self.proc.poll() is None:self.proc.kill();self.proc.wait()
        os.close(self.master);os.close(self.slave)
    def restored(self):
        now=termios.tcgetattr(self.slave)
        assert now==self.before, 'terminal mode not restored'

for command in COMMANDS:
    t=Terminal(command)
    try:
        t.wait(b'MATRIX STREAM');t.wait(b'\x1b]8;;https://t.me/thatonearyan')
        # Enter without a selection must not redraw the box or launch a command.
        mark=len(t.data);t.send(b'\r\r\r');time.sleep(.25)
        while select.select([t.master],[],[],0)[0]:t.data+=os.read(t.master,65536)
        assert b'MATRIX STREAM' not in t.data[mark:] and b'Press Enter' not in t.data[mark:]
        # Help stays in the workspace; results are scrollable and q returns.
        mark=len(t.data);t.send(b'6');t.wait(b'[6] Help',mark);t.send(b'\r');t.wait(b'Enter / q: back',mark)
        assert b'\x1b[?1049l' not in t.data[mark:]
        mark=len(t.data);t.send(b'q');t.wait(b'MATRIX STREAM',mark)
        t.send(b'0');t.proc.wait(timeout=5);assert t.proc.returncode==0;t.restored()
        assert b'\x1b[?25h\x1b[?1049l' in t.data
    finally:t.close()
    # Plain fallback: repeated blank Enter doesn't repeat the menu; no ANSI in NO_COLOR.
    t=Terminal(command,cols=35,extra={'NO_COLOR':'1'})
    try:
        t.wait(b'Choose 0');mark=len(t.data);t.send(b'\r\r');t.wait(b'Choose 0',mark)
        time.sleep(.15)
        while select.select([t.master],[],[],0)[0]:t.data+=os.read(t.master,65536)
        assert t.data.count(b'YOUR WORKSPACE')==1 and b'\x1b' not in t.data
        t.send(b'0\r');t.proc.wait(timeout=5);assert t.proc.returncode==0;t.restored()
    finally:t.close()
    # Arrow navigation and a cancelled search must return without sending a query.
    t=Terminal(command)
    try:
        t.wait(b'MATRIX STREAM');mark=len(t.data);t.send(b'\x1b[B');t.wait(b'[1] Search',mark)
        t.send(b'\r');t.wait(b'Search query',mark);assert b'\x1b[?1049l' not in t.data[mark:];mark=len(t.data);t.send(b'\x1b');t.wait(b'MATRIX STREAM',mark)
        t.send(b'0');t.proc.wait(timeout=5);assert t.proc.returncode==0;t.restored()
    finally:t.close()
    # Resizing while open restores the terminal, then uses the compact menu.
    t=Terminal(command)
    try:
        t.wait(b'MATRIX STREAM');mark=len(t.data)
        fcntl.ioctl(t.slave,termios.TIOCSWINSZ,struct.pack('HHHH',20,35,0,0));t.proc.send_signal(signal.SIGWINCH)
        t.wait(b'compact menu',mark);t.wait(b'Choose 0',mark);t.send(b'0\r');t.proc.wait(timeout=5);t.restored()
    finally:t.close()
    # In normal mode the logo and rain animate in place, without repeating the box.
    t=Terminal(command,extra={'OXINT_NO_ANIMATION':'0'})
    try:
        t.wait(b'MATRIX STREAM');mark=len(t.data);t.wait('█████╗ ██████╗'.encode(),mark,timeout=6)
        assert t.data.count(b'MATRIX STREAM')==1
        t.send(b'0');t.proc.wait(timeout=5);t.restored()
    finally:t.close()
    # Termination from inside a field restores the alternate screen and terminal mode.
    t=Terminal(command)
    try:
        t.wait(b'MATRIX STREAM');t.send(b'1\r');t.wait(b'Search query');t.proc.send_signal(signal.SIGTERM);t.proc.wait(timeout=5);t.restored()
    finally:t.close()
    # Clean up terminal state when terminated while the workspace is active.
    t=Terminal(command)
    try:
        t.wait(b'MATRIX STREAM');t.proc.send_signal(signal.SIGTERM);t.proc.wait(timeout=5);t.restored()
    finally:t.close()
    print(Path(command[0]).name, 'workspace, animation, navigation, resize, fallback, and terminal restoration passed')
