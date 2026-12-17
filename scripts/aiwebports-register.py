import json
import re
from pathlib import Path


def sub(path, old, new, token):
    p = Path(path)
    t = p.read_text(encoding='utf-8')
    if token in t:
        return
    assert old in t, f'pattern not found in {path}: {old[:70]!r}'
    p.write_text(t.replace(old, new, 1), encoding='utf-8')


# branches.json
p = Path('branches.json')
data = json.loads(p.read_text(encoding='utf-8'))
if not any(a.get('id') == 'wireshark' for a in data['apps']):
    data['apps'].append({
        'id': 'wireshark',
        'name': 'Wireshark',
        'branch': 'Wireshark',
        'repoPath': 'web',
        'entry': 'index.html',
        'source': 'github',
        'branchUrl': 'https://github.com/mwahahahahha/AiWebPorts/tree/Wireshark',
        'description': 'Wireshark 5.0.0 network protocol analyzer running in the browser on the real Wireshark engine compiled to WebAssembly. Open or capture packet files, apply display filters, inspect dissections, follow streams, export objects and graph traffic with 3,154 protocols.',
        'license': 'GPL-2.0-or-later',
        'sizeHint': '~22 MB',
    })
    p.write_text(json.dumps(data, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')

# js/branch-apps.js
fallback = (
    "  {\n"
    "    id: 'wireshark', name: 'Wireshark', branch: 'Wireshark', repoPath: 'web', entry: 'index.html', source: 'github',\n"
    "    branchUrl: `https://github.com/${REPO}/tree/Wireshark`,\n"
    "    description: 'Wireshark 5.0.0 network protocol analyzer running in the browser on the real Wireshark engine compiled to WebAssembly. Open or capture packet files, apply display filters, inspect dissections, follow streams, export objects and graph traffic with 3,154 protocols.',\n"
    "    license: 'GPL-2.0-or-later', sizeHint: '~22 MB',\n"
    "  },\n"
)
sub('js/branch-apps.js', "];\n\nlet catalog = FALLBACK_BRANCH_APPS.map", fallback + "];\n\nlet catalog = FALLBACK_BRANCH_APPS.map", "id: 'wireshark'")

# sw.js
sub('sw.js', "const PROXY_APPS = {\n", "const PROXY_APPS = {\n  wireshark: { branch: 'Wireshark', root: 'web' },\n", "wireshark: { branch: 'Wireshark'")

# js/data.js
app_block = (
    "  wireshark: {\n"
    "    name: 'Wireshark', icon: 'assets/icons/app-wireshark.png', w: 1180, h: 740, minW: 780, minH: 520,\n"
    "    category: 'GitHub Apps', desc: 'Network protocol analyzer', keywords: 'wireshark network packet capture pcap analyzer protocol sniffer dissector display filter github branch',\n"
    "  },\n"
)
sub('js/data.js', "};\n\nexport const PINNED_START =", app_block + "};\n\nexport const PINNED_START =", "  wireshark: {\n")

p = Path('js/data.js')
t = p.read_text(encoding='utf-8')
m = re.search(r"(  \{ name: 'GitHub Apps', apps: \[)([^\]]*)(\] \},)", t)
assert m, 'GitHub Apps category not found'
if "'wireshark'" not in m.group(2):
    t = t[:m.start(2)] + "'wireshark', " + t[m.start(2):]
    p.write_text(t, encoding='utf-8')

# js/apps/branch.js
p = Path('js/apps/branch.js')
t = p.read_text(encoding='utf-8')
changed = False
if 'Wireshark' not in t.splitlines()[0]:
    marker = ' in OS windows.'
    assert marker in t, 'branch.js header marker missing'
    t = t.replace(marker, ' and Wireshark in OS windows.', 1)
    changed = True
if 'mountWireshark' not in t:
    t = t.rstrip('\n') + "\nexport const mountWireshark = ctx => mountBranchApp(ctx, 'wireshark');\n"
    changed = True
if changed:
    p.write_text(t, encoding='utf-8')

# js/apps/index.js
p = Path('js/apps/index.js')
t = p.read_text(encoding='utf-8')
if 'mountWireshark' not in t:
    marker = " } from './branch.js';"
    assert marker in t, 'index.js branch import marker missing'
    t = t.replace(marker, ", mountWireshark } from './branch.js';", 1)
    p.write_text(t, encoding='utf-8')
sub('js/apps/index.js', "};\n\nexport async function mountApp", "  wireshark: mountWireshark,\n};\n\nexport async function mountApp", "wireshark: mountWireshark")

# js/apps/terminal.js
sub('js/apps/terminal.js', "'linkedin',", "'linkedin', 'wireshark',", "'wireshark'")

# js/copilot/tools.js
sub('js/copilot/tools.js', "const APP_ALIASES = {\n", "const APP_ALIASES = {\n  wireshark: 'wireshark', 'wireshark web': 'wireshark', 'network analyzer': 'wireshark',\n", "wireshark: 'wireshark'")

print('Applied Wireshark main-shell registration.')
