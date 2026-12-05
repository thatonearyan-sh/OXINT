"""Presentation helpers; ANSI and hyperlinks are only used in supported terminals."""
import os
import re
import sys

# Supplied OXINT artwork. Keep the rows aligned; animation splits around the I.
TITLE = (
    " ██████╗ ██╗  ██╗██╗███╗   ██╗████████╗",
    "██╔═══██╗╚██╗██╔╝██║████╗  ██║╚══██╔══╝",
    "██║   ██║ ╚███╔╝ ██║██╔██╗ ██║   ██║   ",
    "██║   ██║ ██╔██╗ ██║██║╚██╗██║   ██║   ",
    "╚██████╔╝██╔╝ ██╗██║██║ ╚████║   ██║   ",
    " ╚═════╝ ╚═╝  ╚═╝╚═╝╚═╝  ╚═══╝   ╚═╝   ",
)
ART = "\n".join(TITLE)
COLORS = ("\033[1;36m", "\033[96m", "\033[1;34m", "\033[94m", "\033[94m", "\033[1;34m")
RESET = "\033[0m"
REVEAL_TIME, SLIDE_TIME, DURATION = 0.80, 0.54, 1.80


def title_frame(elapsed, columns):
    """One colored animation frame; leave one terminal column free to avoid wrapping."""
    travel = min(10, max(0, (columns - 1 - len(TITLE[0])) // 2))
    width = len(TITLE[0]) + 2 * travel
    progress = min(1.0, max(0.0, (elapsed - REVEAL_TIME) / SLIDE_TIME))
    gap = round(travel * (1 - progress * progress * (3 - 2 * progress)))
    margin, space = ' ' * (travel - gap), ' ' * gap
    center = travel + (17 + 20 - 1) // 2
    rows = []
    for row, (letters, color) in enumerate(zip(TITLE, COLORS)):
        line = margin + space.join((letters[:17], letters[17:20], letters[20:])) + margin
        if elapsed < REVEAL_TIME:
            cursor = min(width - 1, int(max(0, elapsed) / REVEAL_TIME * width))
            edges = (9, 17, 20 + travel, 30 + 2 * travel, width)
            visible = max((edge for edge in edges if edge <= cursor), default=0)
            line = line[:visible].ljust(cursor) + "\033[1;37m█" + RESET + color + ' ' * (width - cursor - 1)
        elif elapsed < REVEAL_TIME + SLIDE_TIME:
            pass
        elif elapsed < DURATION:
            radius = int((elapsed - REVEAL_TIME - SLIDE_TIME) / (DURATION - REVEAL_TIME - SLIDE_TIME) * (len(TITLE[0]) - 17 + 7))
            lit = []
            for col, ch in enumerate(line):
                behind = radius - row * 0.6 - abs(col - center)
                lit.append(("\033[1;37m" if 0 <= behind < 1.3 else "\033[96m" if 1.3 <= behind < 4 else "") + ch + (RESET + color if 0 <= behind < 4 else ""))
            line = ''.join(lit)
        rows.append(color + line + RESET)
    return rows


def show_title():
    """Animate in-place without clearing the user's screen or trapping the cursor."""
    import shutil
    import time
    size = shutil.get_terminal_size((80, 24))
    if size.columns <= len(TITLE[0]):
        print('OXINT')
        return
    if not supports_color() or os.environ.get('OXINT_NO_ANIMATION') == '1' or size.lines < 10:
        print(paint(ART, '1;36'))
        return
    # Reserve only our six lines; never switch screen buffers or hide the cursor.
    sys.stdout.write('\n' * len(TITLE))
    start = time.monotonic()
    while True:
        elapsed = min(DURATION, time.monotonic() - start)
        rows = title_frame(elapsed, size.columns)
        sys.stdout.write('\033[6A' + ''.join('\r\033[2K' + row + '\n' for row in rows))
        sys.stdout.flush()
        if elapsed >= DURATION: break
        time.sleep(1 / 60)


def supports_color(stream=None):
    stream = stream or sys.stdout
    return bool(stream.isatty() and 'NO_COLOR' not in os.environ and os.environ.get('TERM') != 'dumb')


def paint(text, code, stream=None):
    return f'\033[{code}m{text}\033[0m' if supports_color(stream) else text


def creator_link():
    url = 'https://t.me/thatonearyan'
    term = os.environ.get('TERM_PROGRAM', '')
    supports_link = sys.stdout.isatty() and 'NO_COLOR' not in os.environ and os.environ.get('TERM') != 'dumb' and (
        term in ('iTerm.app', 'WezTerm', 'vscode', 'Hyper') or bool(os.environ.get('WT_SESSION')) or
        (os.environ.get('VTE_VERSION', '').isdigit() and int(os.environ['VTE_VERSION']) >= 5000))
    return f'\033]8;;{url}\033\\t.me/thatonearyan\033]8;;\033\\' if supports_link else url


def clean(value, limit=180):
    # Strip terminal escapes/control sequences, not only their ESC byte.
    value = re.sub(r'\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)', '', str(value))
    value = ''.join(c if c.isprintable() else ' ' for c in value)
    return value if len(value) <= limit else value[:limit-1] + '…'


def render_search(result):
    lines = [paint('SEARCH SUMMARY', '1;36')]
    results = result.get('results') if isinstance(result.get('results'), list) else []
    for item in results:
        if not isinstance(item, dict): continue
        lines.append(f"  Query        {clean(item.get('query', ''))}")
        lines.append(f"  Results      {clean(item.get('totalResults', 0))}")
        lines.append(f"  Databases    {clean(item.get('totalDatabases', 0))}")
        lines.append(f"  Cached       {'Yes' if item.get('cached') else 'No'}")
        for db in (item.get('databases') if isinstance(item.get('databases'), list) else []):
            if not isinstance(db, dict): continue
            lines.append(f"\n  {paint(clean(db.get('database', 'Database')), '1')}")
            records = db.get('records') if isinstance(db.get('records'), list) else []
            for i, record in enumerate(records[:3], 1):
                lines.append(f'    Record {i}')
                if not isinstance(record, dict): continue
                for key, value in record.items():
                    safe = '[redacted]' if re.search(r'pass|token|secret|cookie|api.?key|session', str(key), re.I) else ('[nested data omitted]' if isinstance(value, (dict, list, tuple)) else clean(value))
                    lines.append(f'      {clean(key, 40)}: {safe}')
            if len(records) > 3: lines.append(f'    ... {len(records)-3} more records not shown')
    if not results: lines.append('  No results returned.')
    if result.get('dailyFreeRemaining') is not None:
        lines.append(f"\n  Daily free searches remaining: {clean(result['dailyFreeRemaining'])} (resets midnight UTC)")
    lines.append('  Summary omits some data and redacts some sensitive fields; review before sharing. JSON contains full data.')
    return '\n'.join(lines)
