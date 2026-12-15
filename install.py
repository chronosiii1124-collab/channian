"""Install locally. No login, collection reads or system startup changes."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import venv

from runtime_paths import ROOT, PYTHON, VISION, find_cli, find_chrome

CDN = 'https://lf-aihub.douyinpic.com/obj/developer/douyin-open-cli/'


def require(name):
    exe = shutil.which(name)
    if not exe:
        raise SystemExit(f'请先安装 {name}，然后重新运行安装命令。')
    return exe


def run(*args):
    subprocess.run(args, cwd=ROOT, check=True)


def install_douyin():
    if not find_cli():
        # Use only the official installer. Do not mirror the binary, credentials or Skill.
        windows = os.name == 'nt'
        with tempfile.TemporaryDirectory() as tmp:
            name = 'install.ps1' if windows else 'install.sh'
            dest = Path(tmp) / name
            run(require('curl.exe' if windows else 'curl'), '--fail', '--location',
                '--proto', '=https', '--proto-redir', '=https', '--max-time', '120',
                '--output', dest, CDN + name)
            if windows:
                run(require('powershell.exe'), '-NoProfile', '-File', dest)
            else:
                run(require('sh'), dest)
    cli = find_cli()
    if not cli:
        raise SystemExit('找不到抖音 CLI，请检查官方安装结果或设置 CHANNIAN_CLI。')
    run(cli, '--version')
    for subcommand in [('auth', 'login'), ('user', 'favorites')]:
        help_text = subprocess.check_output([cli, *subcommand, '--help'])
        required = (b'--begin', b'--complete') if subcommand[0] == 'auth' else (b'--count', b'--max-time')
        if not all(flag in help_text for flag in required):
            raise SystemExit('当前抖音 CLI 不支持所需参数，请核对官方版本。')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--with-douyin', action='store_true', help='缺少抖音 CLI 时从官方渠道安装 CLI 与 Skill')
    args = parser.parse_args()
    if sys.version_info < (3, 11):
        raise SystemExit('需要 Python 3.11 或更高版本。')
    node = require('node')
    npm = require('npm')
    major, minor, *_ = map(int, subprocess.check_output([node, '-p', 'process.versions.node']).split(b'.'))
    if not (major == 20 and minor >= 19 or (major, minor) >= (22, 12)):
        raise SystemExit('请使用 Node.js 22.12+ 或 20.19+，建议 Node.js 24。')
    if not PYTHON.exists():
        venv.create(ROOT / '.venv', with_pip=True)
    run(PYTHON, '-m', 'pip', 'install', '--disable-pip-version-check', '-r', 'requirements.txt')
    run(npm, 'ci', '--no-audit', '--no-fund')
    run(npm, 'run', 'build')
    if sys.platform == 'darwin':
        run(require('swiftc'), '-O', 'FoodVision.swift', '-o', VISION)
    else:
        print('此系统没有 Apple Vision，自动筛选不可用，可用手工收藏。')
    if args.with_douyin:
        install_douyin()
    if not find_chrome():
        print('未找到 Chrome，请安装 Google Chrome 或设置 CHANNIAN_CHROME 后再做视频分析。')
    print('安装完成。运行 python3 start.py 启动馋念。')


if __name__ == '__main__':
    main()
