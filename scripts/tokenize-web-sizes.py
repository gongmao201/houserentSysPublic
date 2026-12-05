import io, re, glob, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'hrent-web', 'src')

FONT = {12: '--font-caption', 13: '--font-table', 14: '--font-sm', 15: '--font-sm',
        16: '--font-body', 18: '--font-h2', 20: '--font-xl', 22: '--font-h1',
        24: '--font-display', 30: '--font-kpi', 42: '--font-kpi'}
RADIUS = {2: '--radius-xs', 3: '--radius-tag', 4: '--radius-tag', 5: '--radius-btn',
          6: '--radius-btn', 8: '--radius-card', 10: '--radius-card', 16: '--radius-card',
          20: '--radius-pill', 100: '--radius-pill', 999: '--radius-pill'}

SKIP = {os.path.join(SRC, 'styles', 'tokens.css'),
        os.path.join(SRC, 'styles', 'element-overrides.css')}

font_re = re.compile(r'font-size:[ ]*([0-9]+)px')
radius_re = re.compile(r'border-radius:[ ]*([0-9]+)px')

touched = []
for f in glob.glob(os.path.join(SRC, '**', '*.vue'), recursive=True) + \
         glob.glob(os.path.join(SRC, '**', '*.css'), recursive=True):
    if f in SKIP:
        continue
    s = io.open(f, encoding='utf-8').read()
    orig = s
    s = font_re.sub(lambda m: 'font-size: var(%s)' % FONT[int(m.group(1))]
                    if int(m.group(1)) in FONT else m.group(0), s)
    s = radius_re.sub(lambda m: 'border-radius: var(%s)' % RADIUS[int(m.group(1))]
                      if int(m.group(1)) in RADIUS else m.group(0), s)
    if s != orig:
        io.open(f, 'w', encoding='utf-8', newline='\n').write(s)
        touched.append(os.path.relpath(f, ROOT))

print('touched %d files' % len(touched))
for t in touched:
    print(' ', t)
