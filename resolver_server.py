import json
import base64
import hashlib
import os
import re
import subprocess
import sys
import tempfile
import uuid
import threading
import time
import atexit
from runtime_paths import DATA, PORT, VISION, find_cli, find_chrome
import urllib.parse
import urllib.request
from urllib.error import URLError
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

import websocket
import recipe_models
import storage_db


def amap_key_file():
    return str(DATA / 'amap-mcp-key')


def amap_mcp_key():
    try:
        with open(amap_key_file(), encoding='utf-8') as key_file:
            key = key_file.read(257).strip()
        if key:
            return key
    except OSError:
        pass
    key = os.environ.get('CHANNIAN_AMAP_MCP_KEY', '').strip()
    if key:
        return key
    return ''


def save_amap_mcp_key(value):
    key = value.strip() if isinstance(value, str) else ''
    if not re.fullmatch(r'[A-Za-z0-9_-]{8,256}', key):
        raise ValueError('请输入高德 MCP 的 Key。')
    search_amap_places({'keyword': '知味观', 'city': '杭州'}, key=key)
    path = amap_key_file()
    directory = os.path.dirname(path)
    temporary_path = None
    try:
        os.makedirs(directory, mode=0o700, exist_ok=True)
        with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=directory, delete=False) as key_file:
            temporary_path = key_file.name
            key_file.write(key)
        os.replace(temporary_path, path)
    except OSError as error:
        raise RuntimeError('高德验证成功，但本机无法保存密钥。') from error
    finally:
        if temporary_path and os.path.exists(temporary_path):
            os.unlink(temporary_path)


def search_amap_places(data, *, key=None):
    keyword = str(data.get('keyword') or '').strip()[:100]
    city = str(data.get('city') or '').strip()[:40]
    if not keyword:
        raise ValueError('请输入店名或地址')
    key = key if key is not None else amap_mcp_key()
    if not key:
        raise ValueError('馋念服务尚未配置高德 MCP 密钥，可先去高德网页搜索。')
    endpoint = 'https://mcp.amap.com/mcp?' + urllib.parse.urlencode({'key': key})
    headers = {'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream'}

    def request(method, params, request_id=None):
        payload = {'jsonrpc': '2.0', 'method': method, 'params': params}
        if request_id is not None:
            payload['id'] = request_id
        req = urllib.request.Request(endpoint, json.dumps(payload).encode(), headers, method='POST')
        with urllib.request.urlopen(req, timeout=12) as response:
            session = response.headers.get('Mcp-Session-Id')
            if session:
                headers['Mcp-Session-Id'] = session
            if request_id is None:
                return {}
            if response.headers.get_content_type() == 'text/event-stream':
                parts = []
                for line in response:
                    if line.startswith(b'data:'):
                        parts.append(line[5:].strip())
                    if line.strip() or not parts:
                        continue
                    message = json.loads(b'\n'.join(parts))
                    if message.get('id') == request_id:
                        return message
                    parts.clear()
                raise ValueError('MCP response ended early')
            return json.load(response)

    try:
        initialized = request('initialize', {
            'protocolVersion': '2025-03-26', 'capabilities': {},
            'clientInfo': {'name': 'channian', 'version': '1.0'},
        }, 1)
        if initialized.get('info') == 'INVALID_USER_KEY':
            raise RuntimeError('高德拒绝了此 MCP 密钥，请检查密钥是否有效。')
        headers['MCP-Protocol-Version'] = initialized['result']['protocolVersion']
        request('notifications/initialized', {})
        arguments = {'keywords': keyword}
        if city:
            arguments['city'] = city
        result = request('tools/call', {'name': 'maps_text_search', 'arguments': arguments}, 2)['result']
        if result.get('isError'):
            raise ValueError('MCP search failed')
        payload = result.get('structuredContent')
        if payload is None:
            payload = json.loads(next(item['text'] for item in result['content'] if item['type'] == 'text'))
        places = {}
        for poi in payload['pois']:
            poi_id = str(poi.get('id') or '').upper()
            if re.fullmatch(r'[A-Z0-9]{10}', poi_id) and poi.get('name'):
                places.setdefault(poi_id, {
                    'id': poi_id, 'name': poi['name'],
                    'address': poi.get('address') if isinstance(poi.get('address'), str) else '',
                })
        return list(places.values())[:10]
    except (URLError, OSError, ValueError, KeyError, TypeError, AttributeError, StopIteration) as error:
        raise RuntimeError('高德查询暂时不可用，可先去高德网页搜索。') from error

BASE = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.join(BASE, 'dist')
BIND_ADDRESS = '127.0.0.1'
CHROME = find_chrome()
CLI = find_cli()
CITIES = json.load(open(os.path.join(BASE, 'public', 'cities.json'), encoding='utf-8'))

CITY_NAMES = sorted(
    {item['name'].replace('市', '') for item in CITIES if item.get('name')},
    key=len,
    reverse=True,
)
CITY_INDEX = {item['name'].replace('市', ''): item for item in CITIES if item.get('name')}
PROVINCES = sorted({item.get('province') for item in CITIES if item.get('province')}, key=len, reverse=True)


class Resolver:
    def __init__(self):
        self.lock = threading.Lock()
        self.proc = None

    def shutdown(self):
        if self.proc and self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                self.proc.kill()
                self.proc.wait()
        if getattr(self, 'profile', None):
            self.profile.cleanup()
            self.profile = None

    def ensure_browser(self):
        if not CHROME:
            raise RuntimeError('请安装 Google Chrome 或设置 CHANNIAN_CHROME。')
        if self.proc and self.proc.poll() is None:
            return
        self.shutdown()
        self.profile = tempfile.TemporaryDirectory(prefix='channian-chrome-')
        self.proc = subprocess.Popen([
            CHROME, '--headless=new', '--disable-gpu', '--lang=zh-CN',
            '--remote-debugging-port=0', '--user-data-dir=' + self.profile.name,
            '--window-size=1280,900', 'about:blank',
        ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        deadline = time.monotonic() + 12
        while self.proc.poll() is None and time.monotonic() < deadline:
            try:
                with open(os.path.join(self.profile.name, 'DevToolsActivePort')) as port_file:
                    self.port = int(port_file.readline())
                return
            except (OSError, ValueError):
                time.sleep(0.25)
        self.shutdown()
        raise RuntimeError('无法启动用于视频分析的 Chrome。')

    def new_tab(self, url):
        endpoint = f'http://127.0.0.1:{self.port}/json/new?{urllib.parse.quote(url, safe="")}'
        request = urllib.request.Request(endpoint, method='PUT')
        with urllib.request.urlopen(request, timeout=10) as response:
            return json.loads(response.read().decode('utf-8'))

    def close_tab(self, tab_id):
        try:
            urllib.request.urlopen(
                urllib.request.Request(f'http://127.0.0.1:{self.port}/json/close/{tab_id}', method='GET'),
                timeout=5,
            )
        except Exception:
            pass

    def evaluate(self, ws, expression, await_promise=False):
        ws.send(json.dumps({
            'id': 1,
            'method': 'Runtime.evaluate',
            'params': {
                'expression': expression,
                'returnByValue': True,
                'awaitPromise': await_promise,
            },
        }))
        while True:
            message = json.loads(ws.recv())
            if message.get('id') == 1:
                if 'error' in message:
                    raise RuntimeError(message['error'])
                result = message.get('result', {}).get('result', {})
                return result.get('value')

    def sample_food_frames(self, video_id, fractions=(0.18, 0.5, 0.82)):
        url = f'https://www.douyin.com/video/{video_id}'
        with self.lock:
            self.ensure_browser()
            tab = self.new_tab(url)
            ws = None
            try:
                ws = websocket.create_connection(tab['webSocketDebuggerUrl'], timeout=25, suppress_origin=True)
                ready = """(() => {
                  const videos = [...document.querySelectorAll('video')].filter(v =>
                    v.videoWidth && v.readyState >= 2 && Number.isFinite(v.duration) && v.duration > 0 &&
                    v.getBoundingClientRect().width > 0 && v.getBoundingClientRect().height > 0);
                  if (videos.length !== 1 || location.pathname !== '/video/VIDEO_ID') return false;
                  window.channianSampleVideo = videos[0];
                  return true;
                })()""".replace('VIDEO_ID', video_id)
                deadline = time.monotonic() + 15
                while not self.evaluate(ws, ready):
                    if time.monotonic() >= deadline:
                        raise RuntimeError('作品页没有可读取的视频')
                    time.sleep(0.4)
                frames = []
                for fraction in fractions:
                    expression = """(async () => {
                      const v = window.channianSampleVideo;
                      if (!v?.isConnected) return '';
                      v.pause();
                      const seek = new Promise(resolve => {
                        v.addEventListener('seeked', () => resolve(true), {once:true});
                        setTimeout(() => resolve(false), 3500);
                      });
                      v.currentTime = v.duration * FRACTION;
                      if (!await seek) return '';
                      const canvas = document.createElement('canvas');
                      const scale = Math.min(1, 480 / Math.max(v.videoWidth,v.videoHeight));
                      canvas.width = Math.max(1, Math.round(v.videoWidth * scale));
                      canvas.height = Math.max(1, Math.round(v.videoHeight * scale));
                      canvas.getContext('2d').drawImage(v,0,0,canvas.width,canvas.height);
                      return canvas.toDataURL('image/jpeg',0.8);
                    })()""".replace('FRACTION', str(fraction))
                    frame = self.evaluate(ws, expression, await_promise=True)
                    if not isinstance(frame, str) or not frame.startswith('data:image/jpeg;base64,'):
                        raise RuntimeError('作品画面不可读取')
                    frames.append(frame)
                return frames
            finally:
                if ws:
                    ws.close()
                self.close_tab(tab['id'])

    def resolve(self, url):
        with self.lock:
            self.ensure_browser()
            tab = self.new_tab(url)
            ws = websocket.create_connection(tab['webSocketDebuggerUrl'], timeout=30, suppress_origin=True)
            try:
                deadline = time.time() + 26
                title = ''
                while time.time() < deadline:
                    raw = self.evaluate(
                        ws,
                        "JSON.stringify({title:document.title,ready:document.readyState,video:!!document.querySelector('video')})",
                    )
                    data = json.loads(raw or '{}')
                    title = (data.get('title') or '').strip()
                    if data.get('video') and data.get('ready') in ('interactive', 'complete') and title:
                        if '抖音' not in title or len(title) > 8:
                            break
                    time.sleep(0.5)

                expression = """(async () => {
                  const v = document.querySelector('video');
                  let cover = '';
                  if (v) {
                    try {
                      v.pause();
                      if (v.readyState < 2) await new Promise((resolve) => {
                        const done = () => resolve();
                        v.addEventListener('loadeddata', done, { once: true });
                        setTimeout(done, 3000);
                      });
                      v.currentTime = Math.min(1, (v.duration || 2) / 3);
                      await new Promise((resolve) => setTimeout(resolve, 900));
                      const canvas = document.createElement('canvas');
                      canvas.width = 300;
                      canvas.height = 400;
                      canvas.getContext('2d').drawImage(v, 0, 0, canvas.width, canvas.height);
                      cover = canvas.toDataURL('image/jpeg', 0.7);
                    } catch (error) {
                      cover = '';
                    }
                  }
                  return JSON.stringify({
                    title: document.title || '',
                    desc: document.querySelector('meta[name="description"]')?.content || '',
                    cover,
                    href: location.href,
                  });
                })()"""
                raw = self.evaluate(ws, expression, await_promise=True)
                data = json.loads(raw or '{}')
                title = clean_title(data.get('title') or title)
                desc = (data.get('desc') or '').strip()
                cover = data.get('cover') or ''
                city, province, coord = detect_place(f'{title} {desc}')
                return {
                    'ok': bool(title and title not in ('抖音', '抖音-记录美好生活')),
                    'title': title,
                    'description': desc,
                    'city': city,
                    'province': province,
                    'coord': coord,
                    'cover': cover,
                    'url': data.get('href') or url,
                }
            finally:
                try:
                    ws.close()
                except Exception:
                    pass
                self.close_tab(tab.get('id', ''))


def clean_title(value):
    text = (value or '').strip()
    text = re.sub(r'\s*-\s*抖音.*$', '', text).strip()
    text = re.sub(r'^抖音\s*[-—]\s*', '', text).strip()
    return text[:180]


def detect_place(text):
    for name in CITY_NAMES:
        if name and name in text:
            item = CITY_INDEX.get(name) or {}
            return name, item.get('province') or '', item.get('center') or None
    for province in PROVINCES:
        if province and province in text:
            return '', province, None
    return '', '', None


RESOLVER = Resolver()
atexit.register(RESOLVER.shutdown)
STORE = storage_db.ChannianStore()


def douyin_cli(*args):
    if not CLI:
        raise RuntimeError('请运行 python3 install.py --with-douyin 并重启本地服务。')
    try:
        command = subprocess.run([CLI, *args], capture_output=True, timeout=90)
        result = json.loads(command.stdout)
    except (OSError, ValueError, subprocess.TimeoutExpired):
        raise RuntimeError('抖音 CLI 暂时无法使用，请检查本机安装和网络。') from None
    if not result.get('ok'):
        if (result.get('error') or {}).get('code') == 'AUTH_REQUIRED':
            raise ValueError('请先连接抖音并完成扫码授权。')
        raise RuntimeError('抖音请求未完成，请稍后重试。')
    return result.get('data') or {}


def _extract_favorite_author(entry):
    related = entry.get('RelatedUserInfo')
    if isinstance(related, dict):
        for value in related.values():
            if isinstance(value, dict):
                base = value.get('BaseInfo') or {}
                if not isinstance(base, dict):
                    continue
                nick = str(base.get('Nickname') or '').strip()
                if nick:
                    return nick[:60]
    return ''


def _extract_favorite_cover_url(info):
    video = info.get('VideoInfo')
    cover = video.get('Cover') if isinstance(video, dict) else None
    urls = cover.get('UrlList') if isinstance(cover, dict) else None
    if not isinstance(urls, list):
        return ''
    for url in urls:
        if isinstance(url, str) and url.startswith('https://'):
            return url
    return ''


ALLOWED_COVER_HOST_SUFFIXES = (
    'douyinpic.com', 'byteimg.com', 'ibytedtos.com', 'snssdk.com', 'pstatp.com', 'iesdouyin.com',
)


def _allowed_cover_url(cover_url):
    url = str(cover_url or '').strip()
    if not url or len(url) > 8192 or re.search(r'[\s\\\x00-\x1f]', url):
        return ''
    try:
        parsed = urllib.parse.urlsplit(url)
    except ValueError:
        return ''
    host = (parsed.hostname or '').lower()
    if parsed.scheme != 'https' or parsed.netloc.lower() not in (host, host + ':443'):
        return ''
    if not any(host == suffix or host.endswith('.' + suffix) for suffix in ALLOWED_COVER_HOST_SUFFIXES):
        return ''
    return url


def fetch_cover_data_url(cover_url):
    url = _allowed_cover_url(cover_url)
    if not url:
        return ''
    try:
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'})
        with urllib.request.urlopen(req, timeout=8) as resp:
            raw = resp.read(3_145_728)
            if not raw:
                return ''
            ctype = (resp.headers.get_content_type() or 'image/jpeg').lower()
            if ctype not in ('image/jpeg', 'image/png', 'image/webp'):
                ctype = 'image/jpeg'
            return f'data:{ctype};base64,' + base64.b64encode(raw).decode('ascii')
    except (URLError, OSError, ValueError):
        return ''


RECIPE_HINT = re.compile(
    r'食谱|菜谱|食材用量|下锅|翻炒|焖煮|烘焙教程|家常做法|做菜教程|美食教程|调料配比'
    r'|做法|教程|攻略|秘制|复刻|手把手|零失败|电饭锅|空气炸锅|腌制|焯水|家常菜|一学就会'
)
PLACE_HINT = re.compile(
    r'探店|分店|餐厅|这家店|人均.{0,3}\d|店址|餐馆|打卡.{0,5}(?:店|美食)'
    r'|小破店|老店|苍蝇馆|大排档|夜市|小吃街|美食街|私房菜|面馆|火锅店|烧烤店'
    r'|咖啡店|甜品店|面包店|酒楼|茶楼|茶餐厅|排队|必吃|藏在|巷子|胡同|本地人推荐|小店'
)
CATEGORY_PATTERNS = [
    ('火锅', re.compile(r'火锅|涮肉|串串|麻辣烫|冒菜|牛油|潮汕牛肉')),
    ('烧烤', re.compile(r'烧烤|烤肉|烤串|烤鱼|铁板烧|夜宵|撸串')),
    ('粉面', re.compile(r'面馆|拉面|拌面|米线|螺[蛳狮]粉|米粉|河粉|炒粉|牛肉面|小面|饺子|馄饨|包子')),
    ('甜品烘焙', re.compile(r'甜品|蛋糕|面包|烘焙|吐司|可颂|布丁|冰淇淋|糖水|酥|饼干')),
    ('咖啡茶饮', re.compile(r'咖啡|奶茶|茶饮|拿铁|美式|特调|茶馆|早茶')),
    ('海鲜', re.compile(r'海鲜|小龙虾|生蚝|大闸蟹|刺身|日料|寿司|鱼生')),
    ('西餐轻食', re.compile(r'西餐|牛排|披萨|汉堡|意面|沙拉|轻食|brunch', re.I)),
    ('小吃夜市', re.compile(r'小吃|夜市|排档|卤味|炸鸡|煎饼|抓饭|锅巴|臭豆腐|烧麦')),
    ('家常中餐', re.compile(r'家常菜|川菜|湘菜|粤菜|杭帮菜|本帮菜|东北菜|下饭|炒菜|炖菜|焖|红烧')),
]
GENERIC_PLACE_WORDS = {
    '小破店', '这家店', '本地老店', '宝藏小店', '路边小店', '网红店', '老店', '小店',
    '这家小店', '这家老店', '必吃店', '神仙小店', '探店', '美食店', '苍蝇馆',
}


def extract_hashtags(title):
    tags = []
    for match in re.findall(r'#([\u4e00-\u9fa5A-Za-z0-9_]{2,20})', title or ''):
        tag = match.strip()
        if tag and tag not in tags:
            tags.append(tag)
    return tags[:6]


def detect_category(title):
    for label, pattern in CATEGORY_PATTERNS:
        if pattern.search(title or ''):
            return label
    return ''


def extract_shop_name(title):
    text = str(title or '')
    for m in re.findall(r'[「《【]([^」》】]{2,18})[」》】]', text):
        candidate = m.strip()
        if candidate and candidate not in GENERIC_PLACE_WORDS and not re.search(r'美食|探店|合集|推荐|必吃|攻略|教程|打卡', candidate):
            return candidate
    shop_suffix = r'(?:面馆|火锅店|烧烤店|烤肉店|大排档|苍蝇馆|酒楼|茶楼|茶餐厅|私房菜|饭店|餐厅|餐馆|食堂|咖啡馆|咖啡店|烘焙坊|面包店|甜品店|小厨|料理|排档|烧烤|火锅)'
    explicit = re.search(r'(?:叫|名叫|店名[:：]?|打卡|推荐一家)\s*([\u4e00-\u9fa5A-Za-z0-9·]{2,14}?' + shop_suffix + r')', text)
    if explicit:
        cand = explicit.group(1).strip()
        if cand not in GENERIC_PLACE_WORDS:
            return cand
    direct = re.search(r'([\u4e00-\u9fa5A-Za-z0-9·]{2,10}' + shop_suffix + r')', text)
    if direct:
        cand = re.sub(r'^(?:这家|那家|一家|去吃|打卡|推荐|杭州|上海|北京|成都|广州|深圳|武汉|南京|重庆|西安|苏州|长沙)', '', direct.group(1)).strip()
        if len(cand) >= 3 and cand not in GENERIC_PLACE_WORDS:
            return cand
    return ''


def favorite_record(video_id, title, *, author='', cover=''):
    recipe = RECIPE_HINT.search(title)
    place_hit = PLACE_HINT.search(title)
    city, province, coord = detect_place(title)
    shop_name = extract_shop_name(title)
    tags = extract_hashtags(title)
    category = detect_category(title)

    if recipe and not place_hit and not shop_name:
        destination = 'recipe'
        reason = f'文案包含「{recipe[0]}」'
    elif place_hit or shop_name or (city and not recipe):
        destination = 'place'
        clues = [c for c in (city, shop_name, place_hit[0] if place_hit else '') if c]
        reason = f'文案包含「{" / ".join(dict.fromkeys(clues))}」'
    elif recipe and place_hit:
        destination = 'pending'
        reason = f'同时包含菜谱与探店线索（{recipe[0]} / {place_hit[0]}），待确认'
    else:
        destination = 'pending'
        reason = '线索不足，待确认'

    analysis = {
        'destination': destination,
        'mode': 'text',
        'reason': reason,
    }
    if category:
        analysis['category'] = category
    if tags:
        analysis['tags'] = tags

    return {
        'id': video_id,
        'title': title,
        'author': author[:60] if isinstance(author, str) else '',
        'url': f'https://www.douyin.com/video/{video_id}',
        'cover': cover or '',
        'city': city,
        'province': province,
        'coord': coord,
        'place': shop_name if destination == 'place' else '',
        'source': '抖音收藏',
        'kind': 'recipe' if destination == 'recipe' else 'place',
        'analysis': analysis,
    }


def enrich_favorite_record(record, *, reason_prefix=''):
    """Optionally refine classification with DeepSeek and attach Amap POI when configured."""
    analysis = dict(record.get('analysis') or {})
    if recipe_models.status()['classification']['configured']:
        try:
            cls = recipe_models.classify_record({
                'title': record.get('title') or '',
                'source': '抖音收藏',
                'place': record.get('place') or '',
                'city': record.get('city') or '',
            })
            if cls.get('destination') in ('recipe', 'place', 'inspiration', 'pending'):
                analysis['destination'] = cls['destination']
                if cls['destination'] == 'recipe' and not record.get('place'):
                    record['kind'] = 'recipe'
                elif cls['destination'] == 'place':
                    record['kind'] = 'place'
            if cls.get('category'):
                analysis['category'] = cls['category']
            if cls.get('tags'):
                existing_tags = analysis.get('tags') or []
                analysis['tags'] = list(dict.fromkeys([*cls['tags'], *existing_tags]))[:8]
            if cls.get('reason'):
                analysis['reason'] = f'{reason_prefix}；{cls["reason"]}' if reason_prefix else cls['reason']
            analysis['updatedAt'] = storage_db.now_iso()
        except (RuntimeError, ValueError):
            if reason_prefix:
                analysis['reason'] = reason_prefix
    elif reason_prefix:
        base_reason = analysis.get('reason') or ''
        analysis['reason'] = f'{reason_prefix}（{base_reason}）' if base_reason and base_reason != reason_prefix else reason_prefix

    if analysis.get('destination') == 'place' and record.get('place') and amap_mcp_key():
        try:
            places = search_amap_places({'keyword': record['place'], 'city': record.get('city') or ''})
            if places:
                analysis['amapCandidates'] = places[:3]
                if len(places) == 1:
                    record['amapPoiId'] = places[0]['id']
        except (RuntimeError, ValueError):
            pass

    record['analysis'] = analysis
    return record


FOOD_HINT = re.compile(r'美食|探店|餐厅|菜谱|下厨|做饭|吃播|小吃|家常菜|食谱|烘焙|火锅|烧烤|食堂|甜品|面馆|料理|下饭|大排档|餐馆|咖啡|奶茶|蛋糕|烤肉|早餐|午餐|晚餐|米线|炒饭|饺子|厨房|做菜|面包|抓饭|拌面|烤鱼|螺[蛳狮]粉|小破店|苍蝇馆|私房菜|早茶|宵夜|夜宵')
SCAN_LOCK = threading.Lock()


def food_tag_match(title):
    return bool(FOOD_HINT.search(title))


def favorite_screening_route(title):
    # Unrelated or inconclusive text cannot rule out a food scene.
    if not food_tag_match(title) or re.search(r'饮料|啤酒|聚餐|好吃的|喝一杯|喝酒|运镜|剪辑教程|拍摄教程|健身打卡', title):
        return 'frames'
    return 'cover'


def score_food_frames(frames):
    executable = VISION
    try:
        check = subprocess.run([executable], input=json.dumps([f.split(',', 1)[1] for f in frames]),
                               text=True, capture_output=True, timeout=40, check=True)
        hits, supported = map(int, check.stdout.split())
        return hits, supported
    except (OSError, ValueError, subprocess.SubprocessError):
        raise RuntimeError('本机视觉分类器不可用，请检查馋念服务。') from None


def _build_candidate_payload(video_id, title, author, cover_data, cover_url, record, note=''):
    analysis = record.get('analysis') or {}
    return {
        'id': video_id,
        'title': title,
        'author': author,
        'url': f'https://www.douyin.com/video/{video_id}',
        'cover': cover_data or '',
        'coverUrl': cover_url or '',
        'city': record.get('city') or '',
        'place': record.get('place') or '',
        'destination': analysis.get('destination') or 'pending',
        'category': analysis.get('category') or '',
        'tags': analysis.get('tags') or [],
        'note': note,
    }


def analyze_food_favorite(data):
    video_id = str(data.get('id') or '')
    title = str(data.get('title') or '')[:500]
    author = str(data.get('author') or '')[:60]
    cover_url = str(data.get('coverUrl') or '').strip()
    route = favorite_screening_route(title)
    if not re.fullmatch(r'\d{15,22}', video_id):
        return {'outcome': 'filtered'}
    with SCAN_LOCK:
        if STORE.contains_record(video_id):
            # Already collected, e.g. from a chat. Attach provenance without reclassifying it.
            return _save_import_item({**data, 'id': video_id, 'source': '抖音收藏'})

        cover_data = fetch_cover_data_url(cover_url) if cover_url else ''
        cover_hits, cover_supported = (0, 0)
        if cover_data and route == 'cover':
            try:
                cover_hits, cover_supported = score_food_frames([cover_data])
            except RuntimeError:
                cover_hits, cover_supported = (0, 0)

        # Fast path: cover image already has strong food evidence -> skip slow browser frame extraction.
        if cover_hits >= 1:
            record = favorite_record(video_id, title, author=author, cover=cover_data)
            enrich_favorite_record(record, reason_prefix='封面视觉强识别到食物，快速入库')
            saved, skipped = STORE.upsert_record(record, skip_existing=True)
            return {'outcome': 'existing' if skipped else 'added', 'fastTrack': True, 'record': saved}

        # Deep path: sample 3 (and optionally +4) frames from video player.
        try:
            frames = RESOLVER.sample_food_frames(video_id)
        except (OSError, RuntimeError, ValueError, websocket.WebSocketException):
            # Fallback: if video cannot be read, cover tableware/food evidence still rescues it.
            if cover_data and cover_supported >= 1:
                record = favorite_record(video_id, title, author=author, cover=cover_data)
                enrich_favorite_record(record, reason_prefix='视频不可读，封面视觉佐证兜底入库')
                saved, skipped = STORE.upsert_record(record, skip_existing=True)
                return {'outcome': 'existing' if skipped else 'added', 'fallback': True, 'record': saved}
            preview = favorite_record(video_id, title, author=author, cover=cover_data)
            return {
                'outcome': 'unavailable',
                'candidate': _build_candidate_payload(video_id, title, author, cover_data, cover_url, preview, '视频画面不可读'),
            }

        hits, supported = score_food_frames(frames)
        reason = f'初筛通过，{hits}/3 帧强识别到食物'
        if hits < 2:
            if not supported and not cover_supported:
                preview = favorite_record(video_id, title, author=author, cover=cover_data or frames[1])
                return {
                    'outcome': 'unconfirmed',
                    'candidate': _build_candidate_payload(video_id, title, author, cover_data or frames[1], cover_url, preview, '画面未识别到明显食物'),
                }
            try:
                extra = RESOLVER.sample_food_frames(video_id, (0.08, 0.32, 0.68, 0.93))
            except (OSError, RuntimeError, ValueError, websocket.WebSocketException):
                if cover_data and cover_supported >= 1:
                    record = favorite_record(video_id, title, author=author, cover=cover_data)
                    enrich_favorite_record(record, reason_prefix='补帧受阻，封面视觉佐证兜底入库')
                    saved, skipped = STORE.upsert_record(record, skip_existing=True)
                    return {'outcome': 'existing' if skipped else 'added', 'fallback': True, 'record': saved}
                preview = favorite_record(video_id, title, author=author, cover=cover_data or frames[1])
                return {
                    'outcome': 'unavailable',
                    'candidate': _build_candidate_payload(video_id, title, author, cover_data or frames[1], cover_url, preview, '补帧时视频不可读'),
                }
            extra_hits, extra_supported = score_food_frames(extra)
            if hits + extra_hits < 2 and (extra_supported < 1 or supported + extra_supported < 3):
                preview = favorite_record(video_id, title, author=author, cover=cover_data or frames[1])
                return {
                    'outcome': 'unconfirmed',
                    'candidate': _build_candidate_payload(video_id, title, author, cover_data or frames[1], cover_url, preview, '多帧复核未达食物阈值'),
                }
            reason = f'补帧复核，{supported + extra_supported}/7 帧有食物视觉证据'

        record = favorite_record(video_id, title, author=author, cover=frames[1] or cover_data)
        enrich_favorite_record(record, reason_prefix=reason)
        saved, skipped = STORE.upsert_record(record, skip_existing=True)
        return {'outcome': 'existing' if skipped else 'added', 'record': saved}


def manual_import_favorite(data):
    video_id = str(data.get('id') or '')
    title = str(data.get('title') or '')[:500] or '无标题作品'
    author = str(data.get('author') or '')[:60]
    cover = str(data.get('cover') or '')
    cover_url = str(data.get('coverUrl') or '').strip()
    if not re.fullmatch(r'\d{15,22}', video_id):
        raise ValueError('作品 ID 无效')
    if not cover.startswith('data:image/') and cover_url:
        cover = fetch_cover_data_url(cover_url)
    record = favorite_record(video_id, title, author=author, cover=cover)
    override_dest = str(data.get('destination') or '').strip()
    if override_dest in ('place', 'recipe', 'inspiration', 'pending'):
        record['analysis']['destination'] = override_dest
        record['kind'] = 'recipe' if override_dest == 'recipe' else 'place'
    enrich_favorite_record(record, reason_prefix='人工确认补录')
    saved, skipped = STORE.upsert_record(record, skip_existing=True)
    return {'outcome': 'existing' if skipped else 'added', 'record': saved}


def _valid_cursor(cursor):
    return (isinstance(cursor, str) and bool(re.fullmatch(r'[0-9]{1,19}', cursor))
            and 0 < int(cursor) <= 2**63 - 1)


def _favorite_page(count, cursor):
    """Read one CLI page. No analysis, stored progress, or local exclusions."""
    if type(count) is not int or not 1 <= count <= 30:
        raise ValueError('每页收藏条数应为 1 到 30 之间的整数')
    args = ['user', 'favorites', '--count', str(count)]
    if cursor != '':
        if not _valid_cursor(cursor):
            raise ValueError('收藏分页参数无效')
        args.extend(['--max-time', cursor])
    result = douyin_cli(*args)
    if not isinstance(result, dict) or str(result.get('err_no')) != '0' or not isinstance(result.get('data'), dict):
        raise RuntimeError('抖音未返回收藏列表')
    page = result['data']
    entries = page.get('Items')
    if entries is None:
        entries = []
    if not isinstance(entries, list) or len(entries) > count:
        raise RuntimeError('抖音返回的收藏分页格式异常，请重试。')
    items = []
    seen = set()
    for entry in entries:
        info = entry.get('ItemInfo') if isinstance(entry, dict) else None
        meta = info.get('BaseInfo') if isinstance(info, dict) else None
        if not isinstance(meta, dict):
            continue
        video_id = str(meta.get('Id') or '')
        if not re.fullmatch(r'[0-9]{15,22}', video_id) or video_id in seen:
            continue
        seen.add(video_id)
        parts = [v.strip() for v in (meta.get('ItemTitle'), meta.get('Desc'), meta.get('Caption'))
                 if isinstance(v, str) and v.strip()]
        title = ' '.join(dict.fromkeys(parts))[:500] or '无标题作品'
        author = _extract_favorite_author(entry)
        rec = favorite_record(video_id, title, author=author)
        items.append({
            'id': video_id, 'title': title, 'author': author,
            'coverUrl': _extract_favorite_cover_url(info),
            'city': rec['city'], 'place': rec['place'],
            'category': rec['analysis'].get('category', ''),
            'destination': rec['analysis']['destination'],
        })
    following = str(page.get('Cursor') or '')
    has_more = page.get('HasMore') in (True, 1, '1', 'true')
    if has_more and (not _valid_cursor(following) or following == cursor):
        raise RuntimeError('抖音收藏翻页未能继续，请稍后重试或减少读取数量。')
    return items, following if has_more else ''


def _chat_identity(url, title, supplied_id):
    """Use Douyin work IDs where available, otherwise deduplicate locally without resolving URLs."""
    if url:
        if len(url) > 1000 or re.search(r'[\s\\\x00-\x1f]', url):
            raise ValueError('聊天分享链接无效')
        parsed = urllib.parse.urlsplit(url)
        host = parsed.netloc.lower()
        if parsed.scheme not in ('http', 'https') or not re.fullmatch(
            r'(?:[a-z0-9-]+\.)*(?:douyin|iesdouyin|xiaohongshu|xhslink)\.com', host
        ):
            raise ValueError('仅支持抖音或小红书的 HTTP/HTTPS 分享链接')
        video_id = ''
        url = urllib.parse.urlunsplit((parsed.scheme, host, parsed.path, '', ''))
        if host.split('.')[-2] in ('douyin', 'iesdouyin'):
            match = re.search(r'/(?:video|note)/([0-9]{15,22})(?:/|$)', parsed.path)
            query = urllib.parse.parse_qs(parsed.query)
            candidate = (query.get('modal_id') or query.get('aweme_id') or [''])[0]
            if match:
                video_id = match[1]
            elif re.fullmatch(r'[0-9]{15,22}', candidate):
                video_id = candidate
                url = f'https://www.douyin.com/video/{video_id}'
        if supplied_id and video_id != supplied_id:
            raise ValueError('聊天分享链接与作品 ID 不一致')
        if video_id:
            return video_id, url
        # Keep short-link codes case sensitive. Tracking fields do not identify a work.
        if not parsed.path.rstrip('/'):
            raise ValueError('请输入具体作品的分享链接')
        identity = 'url:' + host + parsed.path.rstrip('/')
    elif supplied_id:
        return supplied_id, f'https://www.douyin.com/video/{supplied_id}'
    elif title:
        identity = 'text:' + ' '.join(title.split())
    else:
        raise ValueError('聊天分享缺少内容')
    return 'chat-' + hashlib.sha256(identity.encode()).hexdigest(), url


def _save_import_item(data):
    source = data.get('source')
    if source not in ('抖音收藏', '聊天分享'):
        raise ValueError('请选择抖音收藏或聊天分享')
    work_id = str(data.get('id') or '').strip()
    if (source == '抖音收藏' or work_id) and not re.fullmatch(r'[0-9]{15,22}', work_id):
        raise ValueError('作品 ID 无效')
    if any(data.get(key) is not None and not isinstance(data[key], str) for key in ('title', 'url')):
        raise ValueError('作品标题和链接应为文字')
    title = (data.get('title') or '').strip()
    if source == '聊天分享':
        work_id, url = _chat_identity((data.get('url') or '').strip(), title, work_id)
    else:
        url = f'https://www.douyin.com/video/{work_id}'
    record = favorite_record(work_id, title[:500] or '无标题作品', author=data.get('author'),
                             cover=_allowed_cover_url(data.get('coverUrl')))
    record.update(url=url, source=source, kind='place')
    # A text match can suggest a place, but an explicit import does not verify that it is food.
    record['analysis'].update(destination='pending', reason='按选择收录，尚未确认分类')
    saved, outcome = STORE.import_record(record)
    return {'outcome': outcome, 'record': saved} if saved else {'outcome': outcome}


# Only commit the latest batch once the client has processed every candidate.
# Interrupted scans are safe to repeat because saved videos are deduplicated by ID.
SYNC_LOCK = threading.Lock()
PENDING_BATCH = {}


def douyin_favorites(data):
    action = data.get('action')
    if action == 'list_page':
        items, cursor = _favorite_page(data.get('count'), data.get('cursor', ''))
        existing = STORE.imported_sources([item['id'] for item in items])
        for item in items:
            item['existing'] = item['id'] in existing
        return {'items': items, 'total': len(items), 'cursor': cursor}
    if action == 'save_item':
        return _save_import_item(data)
    if action == 'finish':
        with SYNC_LOCK:
            if not PENDING_BATCH or PENDING_BATCH['id'] != data.get('batchId'):
                raise ValueError('本批次已失效，请重新同步。')
            state = PENDING_BATCH['state']
            STORE.set_setting('douyin_sync_state', state)
            PENDING_BATCH.clear()
            return {'syncState': state}
    if action == 'status':
        sync_state = STORE.get_setting('douyin_sync_state') or {}
        return {
            'syncState': sync_state,
            'cliReady': bool(CLI),
            'visionReady': bool(CHROME and os.access(VISION, os.X_OK)),
            'amapConfigured': bool(amap_mcp_key()),
            'deepseekConfigured': bool(recipe_models.status()['classification']['configured']),
        }
    if action in ('authorize', 'complete'):
        state = douyin_cli('auth', 'login', '--begin' if action == 'authorize' else '--complete')
        if state.get('status') == 'success':
            return {'authorized': True}
        if state.get('status') == 'pending':
            if action == 'complete':
                return {'pending': True}
            try:
                with open(state['qr_image_path'], 'rb') as image:
                    encoded = base64.b64encode(image.read()).decode('ascii')
            except (KeyError, OSError):
                raise RuntimeError('未能读取授权二维码，请重新连接。') from None
            return {'qr': 'data:image/png;base64,' + encoded}
        raise RuntimeError('授权未完成，请重新连接。')
    if action == 'analyze':
        return analyze_food_favorite(data)
    if action == 'manual_import':
        return manual_import_favorite(data)
    if action not in ('preview', 'sync'):
        raise ValueError('不支持的收藏操作')

    if not CHROME or not os.access(VISION, os.X_OK):
        raise ValueError('自动筛选需要 Chrome 和 macOS 视觉工具，请检查安装。')
    cursor = str(data.get('cursor') or '')

    incremental = bool(data.get('incremental', action == 'sync' and not cursor))
    max_pages = int(data.get('maxPages') or (5 if incremental else 1))
    max_pages = max(1, min(max_pages, 8))

    prev_state = STORE.get_setting('douyin_sync_state') or {}
    watermark_id = str(prev_state.get('newestVideoId') or '') if incremental else ''

    seen_ids = set()
    candidates = []
    total_scanned = 0
    existing_skipped = 0
    pages_fetched = 0
    reached_watermark = False
    newest_video_id = ''
    next_cursor = cursor

    for _ in range(max_pages):
        items, next_cursor = _favorite_page(30, next_cursor)
        existing = STORE.imported_sources([item['id'] for item in items])
        pages_fetched += 1
        for item in items:
            video_id = item['id']
            if video_id in seen_ids:
                continue
            seen_ids.add(video_id)
            if not newest_video_id and not cursor:
                newest_video_id = video_id
            if watermark_id and video_id == watermark_id:
                reached_watermark = True
                break
            total_scanned += 1
            if video_id in existing:
                sources = existing[video_id]
                if '聊天分享' not in sources or '抖音收藏' in sources:
                    existing_skipped += 1
                    continue
                item['existing'] = True
            candidates.append(item)
        if reached_watermark or not next_cursor:
            break

    sync_state = dict(prev_state)
    batch_id = None
    if action == 'sync' and not cursor:
        if newest_video_id:
            sync_state['newestVideoId'] = newest_video_id
        sync_state['lastSyncAt'] = storage_db.now_iso()
        sync_state['lastScanned'] = total_scanned
        sync_state['lastCandidates'] = len(candidates)
        batch_id = uuid.uuid4().hex
        with SYNC_LOCK:
            PENDING_BATCH.update(id=batch_id, state=sync_state)

    return {
        'batchId': batch_id,
        'items': candidates,
        'total': total_scanned,
        'existingSkipped': existing_skipped,
        'pagesFetched': pages_fetched,
        'reachedWatermark': reached_watermark,
        'cursor': '' if reached_watermark else next_cursor,
        'syncState': sync_state,
    }


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=DIST, **kwargs)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Frame-Options', 'DENY')
        self.send_header('Referrer-Policy', 'no-referrer')
        super().end_headers()

    def allow_same_origin(self):
        host = self.headers.get('Host', '')
        origin = self.headers.get('Origin')
        if (host in {f'localhost:{PORT}', f'127.0.0.1:{PORT}'}
                and self.client_address[0] == '127.0.0.1'
                and self.headers.get('Sec-Fetch-Site') not in ('cross-site', 'same-site')
                and (self.command == 'GET' or origin == f'http://{host}')):
            return True
        self.send_json({'ok': False, 'error': '请从本机馋念页面访问'}, 403)
        return False

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path.startswith('/api/') and not self.allow_same_origin():
            return
        if parsed.path == '/api/health':
            self.send_json({'app': 'channian-local', 'ok': True, 'pid': os.getpid()}, 200)
        elif parsed.path == '/api/models':
            self.send_json({'ok': True, 'models': recipe_models.status(), 'presets': recipe_models.presets()}, 200)
        elif parsed.path == '/api/records':
            self.send_json({'ok': True, **STORE.get_snapshot()}, 200)
        elif parsed.path == '/api/resolve':
            self.handle_resolve(parsed)
        else:
            super().do_GET()

    def handle_inbox_ingest(self, data):
        item = data.get('item')
        if not isinstance(item, dict):
            raise ValueError('缺少待入库条目')
        url = str(item.get('url') or '').strip()
        title = str(item.get('title') or '').strip()
        context = str(item.get('context') or '').strip()
        source = str(item.get('source') or '聊天分享').strip() or '聊天分享'
        run_resolve = bool(data.get('runResolve', True))
        run_classify = bool(data.get('runClassify', True))

        resolved = {}
        resolve_error = ''
        if run_resolve and url and re.match(r'^https?://([a-z0-9-]+\.)*(douyin|iesdouyin|xiaohongshu|xhslink)\.com/', url, re.I):
            try:
                res = RESOLVER.resolve(url)
                if res.get('ok'):
                    resolved = res
                else:
                    resolve_error = str(res.get('error') or '链接未解析出封面')
            except Exception as exc:
                resolve_error = str(exc)

        final_url = resolved.get('url') or url
        id_match = storage_db.WORK_ID_RE.search(final_url) if final_url else None
        work_id = str(item.get('id') or (id_match.group(1) or id_match.group(2) if id_match else '') or '').strip()
        if not work_id:
            work_id = f'inbox-{int(time.time() * 1000)}-{abs(hash(final_url or title)) % 10000}'

        final_title = resolved.get('title') or title or context[:120] or '新念想'
        city = resolved.get('city') or item.get('city') or ''
        province = resolved.get('province') or item.get('province') or ''
        coord = resolved.get('coord') or item.get('coord') or None
        if not city and final_title:
            c2, p2, co2 = detect_place(f'{final_title} {context}')
            city = city or c2
            province = province or p2
            coord = coord or co2

        record, merged = STORE.upsert_record({
            'id': work_id,
            'title': final_title,
            'author': str(item.get('author') or ('自动识别' if url else '文本记录')),
            'url': final_url,
            'cover': resolved.get('cover') or item.get('cover') or '',
            'city': city,
            'province': province,
            'coord': coord,
            'kind': 'place',
            'source': source,
            'sources': [source],
            'place': str(item.get('place') or ''),
        })

        classified = False
        classify_error = ''
        if run_classify and recipe_models.status()['classification']['configured']:
            try:
                cls = recipe_models.classify_record({
                    'title': record['title'],
                    'description': context if context != record['title'] else '',
                    'source': record['source'],
                    'sources': record.get('sources') or [record['source']],
                    'place': record.get('place') or '',
                    'city': record.get('city') or '',
                })
                prev_manual = (record.get('analysis') or {}).get('manualDestination')
                analysis = {
                    'destination': cls['destination'],
                    'category': cls.get('category', ''),
                    'tags': cls.get('tags', []),
                    'reason': cls.get('reason', ''),
                    'classificationError': '',
                    'mode': 'text',
                    'updatedAt': storage_db.now_iso(),
                }
                if prev_manual:
                    analysis['manualDestination'] = prev_manual
                next_kind = record.get('kind', 'place')
                if not prev_manual and cls['destination'] == 'recipe' and not record.get('place'):
                    next_kind = 'recipe'
                record = STORE.patch_record(record['id'], {'analysis': analysis, 'kind': next_kind})
                classified = True
            except (RuntimeError, ValueError) as exc:
                classify_error = str(exc)

        return {
            'record': record,
            'merged': merged,
            'classified': classified,
            'classifyError': classify_error,
            'resolveError': resolve_error,
            'models': recipe_models.status(),
        }

    def do_POST(self):
        path = urllib.parse.urlparse(self.path).path
        allowed_paths = {
            '/api/models', '/api/recipe', '/api/classify',
            '/api/records', '/api/records/patch', '/api/records/batch-location',
            '/api/records/trash', '/api/user-location', '/api/sync/import',
            '/api/inbox/parse', '/api/inbox/ingest', '/api/amap/places', '/api/amap/config', '/api/douyin/favorites',
        }
        if path not in allowed_paths:
            self.send_json({'ok': False, 'error': '接口不存在'}, 404)
            return
        if not self.allow_same_origin():
            return
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if not 0 < length <= 6_000_000:
                raise ValueError('请求内容为空或超过 6 MB')
            data = json.loads(self.rfile.read(length))
            if not isinstance(data, dict):
                raise ValueError('请求格式无效')
            if path == '/api/models':
                recipe_models.configure(
                    data.get('role'),
                    data.get('key'),
                    preset=data.get('preset'),
                    model=data.get('model'),
                    base_url=data.get('baseUrl'),
                )
                result = {'models': recipe_models.status(), 'presets': recipe_models.presets()}
            elif path == '/api/douyin/favorites':
                result = douyin_favorites(data)
            elif path == '/api/amap/places':
                result = {'places': search_amap_places(data)}
            elif path == '/api/amap/config':
                save_amap_mcp_key(data.get('key'))
                result = {}
            elif path == '/api/classify':
                result = {**recipe_models.classify_record(data), 'models': recipe_models.status()}
            elif path == '/api/recipe':
                result = {**recipe_models.analyze(data), 'models': recipe_models.status()}
            elif path == '/api/records':
                rec = data.get('record') if isinstance(data.get('record'), dict) else data
                saved, merged = STORE.upsert_record(rec)
                result = {'record': saved, 'merged': merged}
            elif path == '/api/records/patch':
                rid = str(data.get('id') or '').strip()
                fields = data.get('fields') if isinstance(data.get('fields'), dict) else {}
                if not rid:
                    raise ValueError('缺少记录 ID')
                saved = STORE.patch_record(rid, fields)
                result = {'record': saved}
            elif path == '/api/records/batch-location':
                ids = data.get('ids') or []
                location = data.get('location') or {}
                if not isinstance(ids, list) or not isinstance(location, dict):
                    raise ValueError('批量定位参数无效')
                STORE.batch_locations(ids, location)
                result = {'updated': len(ids)}
            elif path == '/api/records/trash':
                STORE.trash_action(data.get('action'), data.get('ids'))
                result = {'action': data.get('action')}
            elif path == '/api/user-location':
                STORE.set_user_location(data.get('userLocation'))
                result = {'userLocation': data.get('userLocation')}
            elif path == '/api/sync/import':
                STORE.sync_from_browser(data)
                result = STORE.get_snapshot()
            elif path == '/api/inbox/parse':
                items = storage_db.parse_inbox_text(
                    data.get('text', ''),
                    default_source=str(data.get('source') or '聊天分享'),
                    existing_map=STORE.get_existing_ids(),
                    detect_place_fn=detect_place,
                )
                result = {'items': items}
            elif path == '/api/inbox/ingest':
                result = self.handle_inbox_ingest(data)
            self.send_json({'ok': True, **result}, 200)
        except (UnicodeError, json.JSONDecodeError):
            self.send_json({'ok': False, 'error': '请求格式无效'}, 400)
        except (ValueError, KeyError) as error:
            self.send_json({'ok': False, 'error': str(error)}, 400)
        except RuntimeError as error:
            self.send_json({'ok': False, 'error': str(error)}, 502)

    def handle_resolve(self, parsed):
        url = urllib.parse.parse_qs(parsed.query).get('url', [''])[0]
        if not re.match(r'^https://([a-z0-9-]+\.)*(douyin|xiaohongshu)\.com/', url):
            self.send_json({'ok': False, 'error': '只支持抖音或小红书链接'}, 400)
            return
        try:
            result = RESOLVER.resolve(url)
            self.send_json(result, 200 if result.get('ok') else 502)
        except Exception as exc:
            self.send_json({'ok': False, 'error': f'识别失败：{exc}'}, 502)

    def send_json(self, payload, status):
        body = json.dumps(payload, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, fmt, *args):
        pass  # Do not log private links or request details.


if __name__ == '__main__':
    os.chdir(BASE)
    server = ThreadingHTTPServer((BIND_ADDRESS, PORT), Handler)
    print(f'Serving {DIST} on http://{BIND_ADDRESS}:{PORT}', flush=True)
    server.serve_forever()
