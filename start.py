"""Start the local app or reuse its current process."""
import argparse
import json
import os
import socket
import subprocess
import time
import urllib.request
import webbrowser

from runtime_paths import PORT, PYTHON, ROOT

URL = f'http://127.0.0.1:{PORT}'
CLIENT = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def health():
    try:
        with CLIENT.open(URL + '/api/health', timeout=2) as response:
            state = json.load(response)
        if state.get('app') == 'channian-local' and state.get('ok'):
            return state['pid']
    except (OSError, ValueError, AttributeError, KeyError):
        pass
    return None


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--no-open', action='store_true')
    parser.add_argument('--foreground', action='store_true')
    parser.add_argument('--douyin', action='store_true', help='打开抖音连接界面')
    args = parser.parse_args()
    if not 1024 <= PORT <= 65535:
        raise SystemExit('请设置有效的 CHANNIAN_PORT。')
    if not PYTHON.is_file() or not (ROOT / 'dist/index.html').is_file():
        raise SystemExit('请先运行 python3 install.py --with-douyin')
    pid = health()
    if not pid:
        with socket.socket() as check:
            if check.connect_ex(('127.0.0.1', PORT)) == 0:
                raise SystemExit('端口被占用，请设置另一个 CHANNIAN_PORT。')
        cmd = [str(PYTHON), str(ROOT / 'resolver_server.py')]
        if args.foreground:
            os.execv(cmd[0], cmd)
        flags = (dict(creationflags=subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.DETACHED_PROCESS)
                 if os.name == 'nt' else dict(start_new_session=True))
        proc = subprocess.Popen(cmd, cwd=ROOT, stdin=subprocess.DEVNULL,
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, **flags)
        for _ in range(100):
            if proc.poll() is not None:
                break
            pid = health()
            if pid:
                break
            time.sleep(0.15)
        if not pid:
            raise SystemExit('本地服务未就绪，请用 python3 start.py --foreground 检查启动错误。')
    url = URL + '/?page=saved' + ('&connect=douyin' if args.douyin else '')
    print(f'馋念已启动 (PID {pid})  {url}', flush=True)
    if not args.no_open:
        webbrowser.open(url)


if __name__ == '__main__':
    main()
