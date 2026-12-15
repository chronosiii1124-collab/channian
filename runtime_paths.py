import os
from pathlib import Path
import shutil

ROOT = Path(__file__).resolve().parent
PYTHON = ROOT / '.venv' / ('Scripts/python.exe' if os.name == 'nt' else 'bin/python')
VISION = ROOT / '.venv' / 'food-vision'


def executable(env, paths, names):
    if os.environ.get(env):
        return shutil.which(os.environ[env])
    for path in paths:
        if path.is_file() and os.access(path, os.X_OK):
            return str(path)
    return next((p for name in names if (p := shutil.which(name))), None)


def find_cli():
    local = Path(os.environ.get('LOCALAPPDATA') or Path.home() / 'AppData/Local')
    return executable('CHANNIAN_CLI', [
        Path.home() / '.local/bin/douyin-open-cli',
        local / 'douyin-open-cli/bin/douyin-open-cli.exe',
    ], ['douyin-open-cli'])


def find_chrome():
    return executable('CHANNIAN_CHROME', [
        Path('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
        Path.home() / 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        Path(os.environ.get('ProgramFiles', 'C:/Program Files')) / 'Google/Chrome/Application/chrome.exe',
    ], ['google-chrome', 'chromium', 'chrome'])

DATA = Path(os.environ.get('CHANNIAN_DATA_DIR') or Path.home() / '.channian').expanduser().resolve()
PORT = int(os.environ.get('CHANNIAN_PORT', '18775'))
