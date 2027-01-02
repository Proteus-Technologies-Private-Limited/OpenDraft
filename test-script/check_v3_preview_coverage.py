#!/usr/bin/env python3
"""List what the app has that the OpenDraft 3.0 mockups do not show.

Reads the English label of every menu command (MenuBar.tsx), project menu item and
tab (ProjectView.tsx) and built-in format, and looks for each one in the desktop and
phone mockups in landing/about/3.0-preview/. Run it after adding a feature:

    python3 test-script/check_v3_preview_coverage.py

Exits 1 when something is missing. A command whose name or place changes in 3.0
belongs in RENAMED, with its new name.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'frontend' / 'src'
ASSETS = ROOT / 'landing' / 'about' / '3.0-preview' / 'assets'

# Today's label -> what the mockup calls it. None: nothing to show there, with the reason beside it.
BOTH = {
    'Checking…': None,        # Check for Updates… while it runs
    'Unlock Pages': None,     # Lock Pages, once the pages are locked
    'Save to File': None,  # Save, for a script opened from a file
    'Leave Focus Mode': None,  # Enter Focus Mode, while it is on
    'Customise toolbar…': 'Customise Bars…',
    'Cue': None, 'Video': None, 'Audio': None,  # which column Narrower and Wider act on
    'Save Script As…': 'Save As…',  # the same command for a script that has a file
}
RENAMED = {
    'desktop': {
        **BOTH,
        'Customise toolbar…': 'Customise toolbar and panels…',
        'Open from Files…': None,  # phones and tablets
        'Save Script As…': 'Save to library as…', 'Save As…': 'Save to library as…',
        'Panels': 'Side panel', 'Tools': 'Story', 'Analytics': 'Check and report',
        'Manage Projects…': 'Projects…', 'System Settings…': 'Settings…', 'Save Script': 'Save',
        'Find & Replace…': 'Find & replace in script…', 'Notes Panel': 'Notes', 'About Open Draft': 'About OpenDraft',
        'Rows': 'Insert row below', 'Columns': 'Insert AV columns', 'Row': 'Insert row below',
        'Project Properties…': 'Properties…', 'Notes from a Marked-up PDF (.pdf / .fdf / .xfdf)…': 'Notes from a marked-up PDF…',
    },
    'phone': {
        **BOTH,
        'Open File from Disk…': None, 'Get the Desktop and Mobile Apps': None,  # desktop; browser
        'Open Backup Folder': None,  # desktop
        'Row': 'Rows', 'Column Width': 'Column width, for Cue, Video and Audio',
        'Notes Panel': 'Notes', 'Notes from a Marked-up PDF (.pdf / .fdf / .xfdf)…': 'Notes from a Marked-up PDF…',
    },
}


def load_locales():
    return {f.stem: json.loads(f.read_text(encoding='utf-8')) for f in (SRC / 'locales' / 'en').glob('*.json')}


def english(locales, key, default_ns):
    ns, _, path = key.partition(':') if ':' in key else (default_ns, '', key)
    value = locales.get(ns)
    for part in path.split('.'):
        value = value.get(part) if isinstance(value, dict) else None
    return value if isinstance(value, str) else None


def norm(text):
    text = re.sub(r'\([^()]*(\{\{|\' \+).*$', '', text).replace('’', "'").replace('&amp;', '&').lower().replace('colour', 'color')
    return re.sub(r'\s+', ' ', re.sub(r"[…▸▾']|\.\.\.", '', text)).strip()


def labels(source, default_ns, locales):
    """The labels of menu items: label: t('…') and check(…, t('…'))."""
    found = {}
    for line in source.splitlines():
        line = re.sub(r'(title|action|disabledHint|searchTerms|shortcut): .*$', '', line)
        if not re.search(r'label|check\(', line) or re.match(r'\s*(//|\*)', line):
            continue
        for key in re.findall(r"\b(?:t|translate)\('([\w:.\-]+)'", line):
            text = english(locales, key, default_ns)
            if text:
                found.setdefault(text, key)
        for text in re.findall(r"label: '([^']{2,})'", line):
            found.setdefault(text, 'written in the code')
    return found


def strings(path):
    """Every piece of text a mockup can show: its script's strings and its page's text."""
    source = path.read_text(encoding='utf-8')
    page = json.loads(re.search(r'register\("\w+", (".*")\);', source, re.S).group(1))
    found = [s.replace("\\'", "'") for s in re.findall(r"'((?:[^'\\\n]|\\.)*)'", page)]
    found += re.findall(r'>([^<>{}]+)<', page)
    return {norm(s.lstrip('#')) for s in found}


def shown(name, page):
    """Whether a mockup has it, also with a note in brackets: Branch Map… (Interactive Script)."""
    return name in page or any(text.startswith(name + ' (') for text in page)


def main():
    try:
        locales = load_locales()
        menu_bar = (SRC / 'components' / 'MenuBar.tsx').read_text(encoding='utf-8')
        project = (SRC / 'components' / 'ProjectView.tsx').read_text(encoding='utf-8')
        boards = {
            'desktop': strings(ASSETS / 'desktop' / 'Main.js') | strings(ASSETS / 'desktop' / 'ProjectPage.js'),
            'phone': strings(ASSETS / 'phone' / 'Prototype.js'),
        }
        start = menu_bar.index('const openingItems')
        menus = menu_bar[start:menu_bar.index('const pluginCtx', start)]
        project_menu = project[project.index('const projectMenuItems'):project.index('const projectMenus')]
    except (OSError, ValueError, AttributeError) as err:
        sys.exit(f'Could not read the app or the mockups ({err}). If a file or a menu moved, update this script.')

    wanted = labels(menus, 'menu', locales)
    if len(wanted) < 200:
        sys.exit(f'Found only {len(wanted)} menu labels. MenuBar.tsx has changed shape; update this script.')
    wanted.update(labels(project_menu, 'projects', locales))
    wanted.update({text: f'projects:view.tab.{k}' for k, text in locales['projects']['view']['tab'].items()})
    formats = {name for f in (SRC / 'stores' / 'templates').glob('*.ts') if 'test' not in f.name
               for name in re.findall(r"^  name: '([^']+)'", f.read_text(encoding='utf-8'), re.M)}

    missing = 0
    for board, page in boards.items():
        names = {text: RENAMED[board].get(text, text) for text in wanted}
        todo = {text: wanted[text] for text, name in names.items() if name and not shown(norm(name), page)}
        if board == 'desktop':
            todo.update({f: 'format' for f in formats if norm(f) not in page})
        print(f'{board}: {len(wanted)} labels checked' + (f' and {len(formats)} formats' if board == 'desktop' else '') + f', {len(todo)} missing')
        for text, key in sorted(todo.items(), key=lambda x: x[1]):
            print(f'  {text}  [{key}]')
        missing += len(todo)
    return 1 if missing else 0


if __name__ == '__main__':
    sys.exit(main())
