#!/usr/bin/env python3
"""Shared macOS VS Code preview runner. Project commands live in preview.json."""
import argparse
import copy
import errno
import fcntl
import hashlib
from http.client import HTTPException
import shlex
import tempfile
from contextlib import contextmanager
from urllib.parse import urlsplit, urlunsplit
import json
import os
from pathlib import Path
import shutil
import signal
import socket
import subprocess
import sys
import time
from urllib.request import build_opener, ProxyHandler
import webbrowser

ROOT = Path(__file__).resolve().parent.parent
CHILDREN = []
STOPPING = False

def stop(signum=None, frame=None):
    global STOPPING
    if STOPPING: return
    STOPPING = True
    # Each service owns its process group, including npm's server descendants.
    for child in reversed(CHILDREN):
        try: os.killpg(child.pid, signal.SIGTERM)
        except ProcessLookupError: pass
        except PermissionError:
            if child.poll() is None: raise

def cleanup():
    stop()
    deadline = time.monotonic() + 5
    for child in reversed(CHILDREN):
        try: child.wait(timeout=max(.1, deadline-time.monotonic()))
        except subprocess.TimeoutExpired:
            try: os.killpg(child.pid, signal.SIGKILL)
            except ProcessLookupError: pass
            child.wait(timeout=3)

def spawn(service):
    env = os.environ.copy()
    env.update({'PYTHONUNBUFFERED':'1','PYTHONDONTWRITEBYTECODE':'1'})
    env.update(service.get('env', {}))
    cmd = [sys.executable if x == '{python}' else x for x in service['command']]
    child = subprocess.Popen(cmd, cwd=ROOT/service.get('cwd','.'), env=env, start_new_session=True)
    CHILDREN.append(child)
    return child

def check(profile):
    for item in profile.get('requires', []):
        if not (ROOT/item).exists(): raise RuntimeError('缺少 '+item+'。'+profile.get('install','请按项目 README 准备依赖或数据。'))
    for service in profile.get('prepare', [])+profile.get('services', []):
        if not (ROOT/service.get('cwd','.')).is_dir(): raise RuntimeError('启动目录不存在：'+service['cwd'])
        cmd=service['command'][0]
        if cmd!='{python}' and not shutil.which(cmd): raise RuntimeError('未找到 '+cmd+'，请先安装并重新打开 VS Code。')

def wechat_failure(returncode, output):
    # DevTools 2.02 can print a failed open (code 10) and still exit with 0.
    if '需要重新登录' in output or 'please login' in output.lower():
        return '微信开发者工具登录已失效，请在工具中扫码重新登录，再运行预览任务。'
    if 'service port disabled' in output.lower() or '服务端口已关闭' in output:
        return '微信开发者工具服务端口未开启，请在设置 → 安全设置中开启后重试。'
    if returncode or '[error]' in output.lower() or '✖' in output:
        return '开发者工具未能打开项目，请检查上方错误和工具内的提示。'
    return None

DATA_ENV = ('DB_PATH', 'DIET_DB', 'OPUSATLAS_DB', 'SILLAGE_DB',
            'WAYLIST_DATA_DIR', 'CHEM_LAB_DATA_DIR')

def inspect_process(pid):
    """Read only: no environment dump and no signal to an existing service."""
    result = subprocess.run(['ps', '-p', str(pid), '-o', 'ppid=', '-o', 'lstart=',
                             '-o', 'command='], capture_output=True, text=True)
    fields = result.stdout.strip().split(None, 6)
    if len(fields) != 7:
        return None
    cwd = subprocess.run(['lsof', '-a', '-p', str(pid), '-d', 'cwd', '-Fn'],
                         capture_output=True, text=True)
    paths = [line[1:] for line in cwd.stdout.splitlines() if line.startswith('n')]
    if not paths:
        return None
    return {'parent': int(fields[0]), 'started': ' '.join(fields[1:6]),
            'command': fields[6], 'cwd': str(Path(paths[0]).resolve())}

def listener_ids(port):
    result = subprocess.run(['lsof', '-nP', f'-iTCP:{port}', '-sTCP:LISTEN', '-Fp'],
                            capture_output=True, text=True)
    return sorted({int(line[1:]) for line in result.stdout.splitlines()
                   if line.startswith('p') and line[1:].isdigit()})

def command_matches(service, info):
    expected = service['command']
    try:
        actual = shlex.split(info['command'])
    except ValueError:
        return False
    if not actual:
        return False
    if expected[0] == 'npm':
        return Path(actual[0]).name == 'npm' and actual[1:3] == expected[1:3]
    is_python = expected[0] == '{python}'
    executable = Path(actual[0]).name.lower()
    if is_python:
        if not executable.startswith(('python', 'pypy')):
            return False
        while len(actual) > 1 and actual[1] in ('-u', '-B'):
            actual.pop(1)
    elif executable != Path(expected[0]).name:
        return False
    if len(actual) < 2:
        return False
    if expected[1:3] == ['-m', 'http.server']:
        if actual[1:3] != expected[1:3]:
            return False
        # A static server in this cwd may explicitly serve a different directory.
        for flag in ('--directory', '-d'):
            if flag in actual:
                i = actual.index(flag)
                return i + 1 < len(actual) and (Path(info['cwd']) / actual[i+1]).resolve() == Path(info['cwd'])
        return not any(arg.startswith('--directory=') for arg in actual)
    return (Path(info['cwd']) / actual[1]).resolve() == (ROOT / service.get('cwd', '.') / expected[1]).resolve()

def same_service(service, pids):
    if not pids:
        return False
    cwd = str((ROOT / service.get('cwd', '.')).resolve())
    for listener in pids:
        info = inspect_process(listener)
        if not info or info['cwd'] != cwd:
            return False
        # npm's listener belongs to its Node child, so inspect its parent chain.
        for _ in range(8):
            if info['cwd'] == cwd and command_matches(service, info):
                break
            info = inspect_process(info['parent']) if info['parent'] > 1 else None
            if not info:
                return False
        else:
            return False
    return True

def fingerprints(pids):
    result = {}
    for pid in pids:
        info = inspect_process(pid)
        if info:
            result[str(pid)] = info['started']
    return result

def mapped_url(value, ports):
    if not isinstance(value, str) or not value.startswith(('http://127.0.0.1:', 'http://localhost:')):
        return value
    url = urlsplit(value)
    if url.port not in ports:
        return value
    return urlunsplit((url.scheme, f'{url.hostname}:{ports[url.port]}', url.path, url.query, url.fragment))

def runtime_service(service, ports):
    result = copy.deepcopy(service)
    original = service['port']
    result['port'] = ports[original]
    result['command'] = [str(ports[original]) if arg == str(original) else arg for arg in service['command']]
    result['env'] = {key: str(ports[original]) if key == 'PORT' else mapped_url(value, ports)
                     for key, value in service.get('env', {}).items()}
    return result

def reserve_port(port):
    sock = socket.socket()
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        sock.bind(('127.0.0.1', port))
        # Reserve through listen: another SO_REUSEADDR socket cannot steal it.
        sock.listen(1)
        return sock
    except OSError as error:
        sock.close()
        if error.errno != errno.EADDRINUSE:
            raise
        return None

@contextmanager
def preview_state(profile):
    canonical = []
    for service in profile['services']:
        entry = copy.deepcopy(service)
        entry['cwd'] = str((ROOT / service.get('cwd', '.')).resolve())
        canonical.append(entry)
    identity = {'services': canonical,
                'data_env': {key: os.environ[key] for key in DATA_ENV if key in os.environ}}
    key = hashlib.sha256(json.dumps(identity, sort_keys=True).encode()).hexdigest()
    directory = Path(tempfile.gettempdir()) / f'project-previews-{os.getuid()}'
    directory.mkdir(mode=0o700, exist_ok=True)
    state_file = directory / (key + '.json')
    with (directory / (key + '.lock')).open('a') as lock:
        announced = False
        while not STOPPING:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                if not announced:
                    print('同一预览正在启动，等待就绪后复用。', flush=True)
                    announced = True
                time.sleep(.2)
        try:
            saved = json.loads(state_file.read_text()) if state_file.exists() else {}
        except (OSError, ValueError):
            saved = {}
        try:
            yield state_file, saved
        finally:
            fcntl.flock(lock, fcntl.LOCK_UN)

def http_ready(opener, url):
    try:
        with opener.open(url, timeout=2) as response:
            return response.status == 200
    except (OSError, ValueError, HTTPException):
        return False

def reusable_http_service(profile, original, ports, opener):
    # Reuse follows the same HTTP contract as startup, on the actual mapped port.
    for field in ('checks', 'urls'):
        urls = [mapped_url(url, ports) for url in profile.get(field, [])
                if urlsplit(url).hostname in ('localhost', '127.0.0.1') and urlsplit(url).port == original]
        if urls:
            break
    for attempt in range(3):
        if STOPPING:
            return False
        if all(http_ready(opener, url) for url in urls):
            return True
        if attempt < 2:
            time.sleep(.3)
    return False

def select_services(profile, saved, reservations):
    ports, reused = {}, {}
    services = profile['services']
    saved_services = saved.get('services', [])
    # First find still-running services from an earlier invocation, including
    # automatically selected ports. Their dependency environment is checked below.
    records = {}
    for index, service in enumerate(services):
        record = saved_services[index] if index < len(saved_services) else {}
        port = record.get('port')
        if isinstance(port, int) and 0 < port < 65536:
            pids = listener_ids(port)
            if pids and fingerprints(pids) == record.get('listeners') and same_service(service, pids):
                records[index] = (port, pids, record)
    # Resolve the dependency order declared by preview.json (API before UI).
    for index, service in enumerate(services):
        original = service['port']
        candidate = records.get(index)
        if candidate:
            candidate_port, pids, record = candidate
            tentative = {**ports, original: candidate_port}
            # Include saved peer URLs, e.g. admin's link to the mobile preview.
            tentative.update({services[i]['port']: r[0] for i, r in records.items() if i > index})
            if runtime_service(service, tentative).get('env', {}) == record.get('env', {}):
                ports[original], reused[index] = candidate_port, pids
                continue
        pids = listener_ids(original)
        env = runtime_service(service, {**ports, original: original}).get('env', {})
        if (pids and env == service.get('env', {})
                and not any(isinstance(value, str) and value.startswith(('http://', 'https://')) for value in env.values())
                and not any(key in os.environ for key in DATA_ENV)
                and same_service(service, pids)):
            ports[original], reused[index] = original, pids
            continue
        sock = reserve_port(original) if not pids else None
        if sock is None:
            sock = reserve_port(0)
            print(f'端口 {original} 已有服务运行，自动改用 {sock.getsockname()[1]}，原服务保持运行。', flush=True)
        reservations[index] = sock
        ports[original] = sock.getsockname()[1]
    def replace_reused(index, reason):
        original = services[index]['port']
        old_port = ports[original]
        sock = reserve_port(0)
        reservations[index] = sock
        ports[original] = sock.getsockname()[1]
        del reused[index]
        print(f'端口 {old_port} {reason}，自动改用 {ports[original]}。', flush=True)

    opener = build_opener(ProxyHandler({}))
    for index in list(reused):
        if not reusable_http_service(profile, services[index]['port'], ports, opener):
            replace_reused(index, '的原服务连续未通过就绪检查')
    # If a peer/dependency moved, an existing frontend still points at its old
    # address. Start a new frontend without touching the existing one.
    changed = True
    while changed:
        changed = False
        for index in list(reused):
            service = services[index]
            env = runtime_service(service, ports).get('env', {})
            old_env = records[index][2].get('env', {}) if index in records and ports[service['port']] == records[index][0] else service.get('env', {})
            if env != old_env:
                replace_reused(index, '依赖的服务地址已变化')
                changed = True
    resolved = copy.deepcopy(profile)
    resolved['services'] = [runtime_service(service, ports) for service in services]
    for field in ('urls', 'checks'):
        resolved[field] = [mapped_url(url, ports) for url in profile.get(field, [])]
    return resolved, reused

def web_preview(config, profile, args):
    for signum in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
        signal.signal(signum, stop)
    reservations = {}
    reused = {}
    try:
        with preview_state(profile) as (state_file, saved):
            if STOPPING:
                return 0
            profile, reused = select_services(profile, saved, reservations)
            print('正在准备：' + config['name'] + ' / ' + profile['label'], flush=True)
            for index in reused:
                print(f'已识别同一项目，复用端口 {profile["services"][index]["port"]}。', flush=True)
            if reservations:
                for service in profile.get('prepare', []):
                    child = spawn(service)
                    while child.poll() is None and not STOPPING:
                        time.sleep(.1)
                    if STOPPING:
                        return 0
                    if child.returncode:
                        raise RuntimeError('预览准备失败，请查看上方错误。')
                    CHILDREN.remove(child)
            for index, service in enumerate(profile['services']):
                if STOPPING:
                    return 0
                if index not in reused:
                    reservations.pop(index).close()
                    spawn(service)
            pending = list(profile.get('checks', []))
            opener = build_opener(ProxyHandler({}))
            deadline = time.monotonic() + profile.get('startup_timeout', 120)
            while pending and not STOPPING:
                if any(c.poll() is not None for c in CHILDREN) and not STOPPING:
                    raise RuntimeError('预览服务提前退出，请查看上方错误。')
                for url in pending[:]:
                    if http_ready(opener, url):
                        pending.remove(url)
                if time.monotonic() > deadline:
                    raise RuntimeError('启动超时，尚未就绪：' + ', '.join(pending))
                if pending:
                    time.sleep(.3)
            if STOPPING:
                return 0
            records = []
            for service in profile['services']:
                pids = listener_ids(service['port'])
                if not same_service(service, pids):
                    raise RuntimeError('服务身份校验未通过，未打开浏览器。请重新运行预览任务。')
                records.append({'port': service['port'], 'listeners': fingerprints(pids), 'env': service.get('env', {})})
            state_file.write_text(json.dumps({'services': records}, ensure_ascii=False))
            print('\n预览已就绪：', flush=True)
            for url in profile['urls']:
                print('  ' + url, flush=True)
            if args.open:
                webbrowser.open(profile['urls'][0])
        if not CHILDREN:
            print('已复用现有预览；服务继续在原终端运行。', flush=True)
            return 0
        print('按 Ctrl+C 停止本次新启动的服务；原有服务继续运行。', flush=True)
        while not STOPPING:
            if any(c.poll() is not None for c in CHILDREN) and not STOPPING:
                raise RuntimeError('一个服务已退出，正在停止本次启动的其余服务。')
            time.sleep(.3)
        return 0
    finally:
        for sock in reservations.values():
            sock.close()
        cleanup()
        if CHILDREN:
            print('本次启动的预览已停止；原有服务未被停止。', flush=True)


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--profile', default='default')
    parser.add_argument('--open', action='store_true')
    parser.add_argument('--check', action='store_true')
    args=parser.parse_args()
    config=json.loads((ROOT/'.vscode/preview.json').read_text())
    profile=config['profiles'][args.profile]
    check(profile)
    if args.check:
        print('配置检查通过：'+config['name']+' / '+profile['label'],flush=True)
        return 0
    if profile.get('mode')=='wechat':
        cli=Path('/Applications/wechatwebdevtools.app/Contents/MacOS/cli')
        if not cli.exists(): raise RuntimeError('请先安装微信开发者工具。小程序需要原生工具预览。')
        print('正在打开微信开发者工具。首次使用需登录，并在设置 → 安全设置中启用服务端口。',flush=True)
        try:
            result=subprocess.run([str(cli),'open','--project',str(ROOT/profile.get('project','.'))],capture_output=True,text=True,errors='replace',timeout=90)
        except subprocess.TimeoutExpired:
            print('开发者工具未在 90 秒内完成打开请求，请检查工具中的登录或确认弹窗。',flush=True)
            return 1
        output=result.stdout+result.stderr
        print(output, end='' if output.endswith('\n') else '\n', flush=True)
        failure=wechat_failure(result.returncode, output)
        if failure:
            print(failure,flush=True)
            return 1
        print('已发送打开请求；编译与真机效果以开发者工具为准。',flush=True)
        return 0
    return web_preview(config, profile, args)

if __name__=='__main__':
    # GUI-launched VS Code may omit Homebrew from PATH. Preserve existing precedence.
    os.environ['PATH']=os.environ.get('PATH','')+':/opt/homebrew/bin:/usr/local/bin'
    try: raise SystemExit(main())
    except (RuntimeError,KeyError,OSError,ValueError) as error:
        print('预览启动失败：'+str(error),file=sys.stderr,flush=True)
        raise SystemExit(1)
