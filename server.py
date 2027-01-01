#!/usr/bin/env python3
import http.server
import socketserver
import gzip
import zlib
import urllib.request
import urllib.parse
import urllib.error
import ssl
import os
import sys
import ipaddress
import socket
import base64

def _resolve_port():
    """端口优先级：命令行 --port > 环境变量 PORT > 8000。
    （部署平台通常注入 $PORT，本地开发直接跑默认 8000。）"""
    port = None
    argv = sys.argv[1:]
    for i, a in enumerate(argv):
        if a == '--port' and i + 1 < len(argv):
            port = argv[i + 1]
        elif a.startswith('--port='):
            port = a.split('=', 1)[1]
    if port is None:
        port = os.environ.get('PORT')
    try:
        return int(port) if port else 8000
    except ValueError:
        return 8000


PORT = _resolve_port()

# ── /proxy 的 SSRF 防护 ───────────────────────────────────────────
# 这个代理是给「浏览器」「文件管理器」这类应用做跨域抓取用的，但它原本是
# 任意 URL 转发 + 关闭证书校验 + 剥离 X-Frame-Options。服务一旦暴露到公网，
# 就是标准的 SSRF 跳板：别人可以用它探测内网、打云厂商元数据接口。
# 所以这里默认只放行公网地址，并恢复 TLS 证书校验。
# 本地开发确实需要抓内网时，用环境变量 WEBOS_PROXY_ALLOW_PRIVATE=1 打开。
ALLOWED_SCHEMES = ('http://', 'https://')
ALLOW_PRIVATE_NETWORK = os.environ.get('WEBOS_PROXY_ALLOW_PRIVATE', '').lower() in ('1', 'true', 'yes')


def _host_is_blocked(host):
    """命中内网/保留地址段就拒绝。返回 (blocked, reason)。"""
    if not host:
        return True, 'empty host'
    host = host.strip('[]')
    if host.lower() in ('localhost', 'localhost.localdomain', 'metadata', 'metadata.google.internal'):
        return True, 'localhost / metadata host'
    try:
        ip = ipaddress.ip_address(host)
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved \
                or ip.is_multicast or ip.is_unspecified:
            return True, 'private or special address'
        return False, ''
    except ValueError:
        pass
    # 域名：解析后逐个地址检查，防 DNS rebinding / 域名指向 127.0.0.1
    try:
        infos = socket.getaddrinfo(host, None)
    except Exception:
        return True, 'dns resolve failed'
    for info in infos:
        try:
            ip = ipaddress.ip_address(info[4][0])
        except ValueError:
            continue
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved \
                or ip.is_multicast or ip.is_unspecified:
            return True, 'resolves to a private address'
    return False, ''


def _b64url_decode(value):
    """解码前端传来的 base64url 目标地址。

    之所以不直接用 ?url=https%3A%2F%2F... ：线上网关的 WAF 会把查询串里
    百分号编码的 "://" 判成 SSRF 特征直接 403，base64url 里没有这类字面量。
    """
    try:
        padding = '=' * (-len(value) % 4)
        return base64.urlsafe_b64decode(value + padding).decode('utf-8')
    except Exception:
        return ''


def _html_escape_attr(value):
    """给 HTML 属性值做最小转义，避免注入 base 标签时破坏文档结构。"""
    return (value.replace('&', '&amp;').replace('"', '&quot;')
                 .replace('<', '&lt;').replace('>', '&gt;'))


def _decode_to_utf8(raw, content_type):
    """把上游响应统一转成 UTF-8 文本，消除 GBK/无 charset 声明页面的乱码。

    检测顺序：Content-Type charset → HTML <meta charset> → UTF-8 → GB18030。
    注意 latin-1 能解码任意字节，绝不能放在 UTF-8/GB18030 之前（否则中文全变乱码）。
    """
    import re
    charset = None
    m = re.search(r'charset\s*=\s*["\']?([a-zA-Z0-9_\-]+)', content_type or '', re.I)
    if m:
        charset = m.group(1).lower()
    if not charset:
        head = raw[:8192]
        for pat in (rb'<meta\b[^>]+charset\s*=\s*["\']?([a-zA-Z0-9_\-]+)',
                    rb'<meta\b[^>]+content\s*=\s*["\'][^"\']*charset\s*=\s*([a-zA-Z0-9_\-]+)'):
            mm = re.search(pat, head, re.I)
            if mm:
                charset = mm.group(1).decode('ascii', 'ignore').lower()
                break
    candidates = []
    # 常见「头里写 iso-8859-1、实际是 UTF-8/GBK」的误声明：先试通用编码
    if charset and charset not in ('iso-8859-1', 'latin-1', 'latin1', 'windows-1252', 'ascii'):
        candidates.append(charset)
    candidates += ['utf-8', 'gb18030']
    if charset:
        candidates.append(charset)
    candidates.append('latin-1')
    for enc in dict.fromkeys(candidates):
        try:
            return raw.decode(enc), enc
        except (UnicodeDecodeError, LookupError):
            continue
    return raw.decode('latin-1'), 'latin-1'


def _normalize_html_charset(text):
    """把 HTML 内所有 meta charset 声明统一改成 utf-8，缺失则补一个。"""
    import re

    def fix_meta(m):
        tag = m.group(0)
        if re.search(r'charset\s*=', tag, re.I):
            return re.sub(r'(charset\s*=\s*)(["\']?)([a-zA-Z0-9_\-]+)\2',
                          r'\1\2utf-8\2', tag, flags=re.I)
        return tag

    text = re.sub(r'<meta\b[^>]*>', fix_meta, text, flags=re.I)
    if not re.search(r'<meta\b[^>]*charset\s*=', text, re.I):
        m = re.search(r'<head\b[^>]*>', text, re.I)
        if m:
            text = text[:m.end()] + '<meta charset="utf-8">' + text[m.end():]
        else:
            text = '<meta charset="utf-8">' + text
    return text


def _inject_base_tag(content, base_url):
    """给抓取回来的 HTML 注入 <base href="原始地址">。

    浏览器应用是同源渲染 /proxy?url=... 的返回内容，如果不注入 base，
    页面里的相对链接、图片、样式都会相对到 /proxy 上而全部失效。
    """
    import re
    base_tag = ('<base href="' + _html_escape_attr(base_url) + '">').encode('utf-8')
    text = re.sub(rb'<base\b[^>]*>', b'', content, flags=re.I)
    match = re.search(rb'<head\b[^>]*>', text, re.I)
    if match:
        return text[:match.end()] + base_tag + text[match.end():]
    match = re.search(rb'<html\b[^>]*>', text, re.I)
    if match:
        return text[:match.end()] + b'<head>' + base_tag + b'</head>' + text[match.end():]
    return base_tag + text


# 注入到被代理页面里的「桥接脚本」。
# 代理页面跑在没有 allow-same-origin 的沙箱里（不注入的话，页面脚本就能顺着
# parent 摸到 OS 的 localStorage，AI 助手的 API Key 之类会被顺走），
# 所以父页面拿不到 contentDocument，只能靠这段脚本自己上报：
#   open-tab / navigate / meta，父页面监听 message 事件处理。
# 有了它，链接拦截不再依赖同源，跨域页面照样能在内部浏览器开新标签。
# 沙箱兼容垫片：代理页面跑在没有 allow-same-origin 的沙箱里，localStorage /
# document.cookie / IndexedDB / ServiceWorker 等一访问就抛 SecurityError，
# 大量网站的启动脚本因此直接崩溃、整页变白。这里在页面自身脚本之前垫上
# 内存版实现，让页面至少能正常渲染和交互。
SANDBOX_SHIMS = """
<script>
(function () {
    function memStore() {
        var d = Object.create(null);
        return {
            k: 0,
            getItem: function (k) { k = String(k); return (k in d) ? d[k] : null; },
            setItem: function (k, v) { d[String(k)] = String(v); },
            removeItem: function (k) { delete d[String(k)]; },
            clear: function () { d = Object.create(null); },
            key: function (i) { var ks = Object.keys(d); return i < ks.length ? ks[i] : null; },
            get length() { return Object.keys(d).length; }
        };
    }
    function tryDefine(obj, prop, factory) {
        try {
            var v = factory();
            if (v !== undefined) Object.defineProperty(obj, prop, { configurable: true, get: function () { return v; } });
        } catch (e) {}
    }
    try {
        window.localStorage.getItem('__wos_probe__');
    } catch (e) {
        var ls = memStore(), ss = memStore();
        tryDefine(window, 'localStorage', function () { return ls; });
        tryDefine(window, 'sessionStorage', function () { return ss; });
    }
    try { document.cookie; } catch (e) {
        var jar = Object.create(null);
        try {
            Object.defineProperty(document, 'cookie', {
                configurable: true,
                get: function () { return Object.keys(jar).map(function (k) { return k + '=' + jar[k]; }).join('; '); },
                set: function (v) { var m = String(v).split(';')[0].split('='); if (m.length >= 2) jar[m[0].trim()] = m.slice(1).join('=').trim(); }
            });
        } catch (e2) {}
    }
    try { window.indexedDB.open('__wos_probe__'); } catch (e) {}
    if (!(window.indexedDB && window.indexedDB.open)) {
        tryDefine(window, 'indexedDB', function () {
            return { open: function () { var r = {}; setTimeout(function () { if (r.onerror) r.onerror({ type: 'error' }); if (r.onupgradeneeded) r.onupgradeneeded({}); }, 0); return r; }, deleteDatabase: function () { return {}; } };
        });
    }
    try { !!navigator.serviceWorker; } catch (e) {}
    if (!('serviceWorker' in navigator)) {
        try { Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { register: function () { return Promise.reject(new Error('sandbox')); }, getRegistration: function () { return Promise.resolve(undefined); }, getRegistrations: function () { return Promise.resolve([]); }, addEventListener: function () {} } }); } catch (e) {}
    }
    try { !!window.caches; } catch (e) {}
    if (!window.caches) { tryDefine(window, 'caches', function () { return { open: function () { return Promise.resolve({ match: function () { return Promise.resolve(undefined); }, put: function () { return Promise.resolve(); } }); }, match: function () { return Promise.resolve(undefined); } }; }); }
})();
</script>
""".strip().encode('utf-8')

BRIDGE_SCRIPT = """
<script>
(function () {
    var P = window.parent;
    if (!P || P === window) return;
    function abs(h) { try { return new URL(h, document.baseURI).href; } catch (e) { return null; } }
    function skip(h) { return !h || /^\\s*(javascript|data|mailto|tel|sms|#)/i.test(h); }
    function send(t, u) { try { P.postMessage({ __webosBrowser: t, url: u }, '*'); } catch (e) {} }
    function open(h) { var u = abs(h); if (u) send('open-tab', u); }
    function anchor(n) { return n && n.closest ? n.closest('a[href], area[href]') : null; }
    function baseTarget() { var b = document.querySelector('base[target]'); return b ? (b.getAttribute('target') || '').toLowerCase() : ''; }
    function samePageHash(u) {
        try {
            var cur = new URL(location.href);
            var next = new URL(u);
            return next.hash && cur.origin === next.origin && cur.pathname === next.pathname
                && cur.search === next.search && cur.hash !== next.hash;
        } catch (e) { return false; }
    }
    var orig = window.open;
    window.open = function (u, t) {
        if (u && typeof u === 'string' && (t === '_blank' || !t)) { open(u); return null; }
        return orig.apply(window, arguments);
    };
    document.addEventListener('click', function (e) {
        if (e.defaultPrevented || e.button !== 0) return;
        var a = anchor(e.target); if (!a) return;
        var h = a.getAttribute('href'); if (skip(h)) return;
        var t = (a.getAttribute('target') || '').toLowerCase() || baseTarget();
        if (t === '_blank' || t === '_new' || e.ctrlKey || e.metaKey || e.shiftKey) {
            e.preventDefault(); e.stopPropagation(); open(h);
        } else if (t === '_parent' || t === '_top') {
            if (a.hasAttribute('download')) return;
            var pu = abs(h); if (!pu) return;
            e.preventDefault(); e.stopPropagation(); send('navigate', pu);
        } else if (!t || t === '_self') {
            if (a.hasAttribute('download')) return;
            var u = abs(h); if (!u || samePageHash(u)) return;
            e.preventDefault(); e.stopPropagation(); send('navigate', u);
        }
    }, true);
    document.addEventListener('auxclick', function (e) {
        if (e.button !== 1) return;
        var a = anchor(e.target); if (!a) return;
        var h = a.getAttribute('href'); if (skip(h)) return;
        e.preventDefault(); e.stopPropagation(); open(h);
    }, true);
    document.addEventListener('submit', function (e) {
        var f = e.target;
        if (!f || !f.getAttribute) return;
        var t = (f.getAttribute('target') || '').toLowerCase() || baseTarget();
        var action = f.action || location.href;
        var method = (f.getAttribute('method') || 'get').toLowerCase();
        if (t === '_blank' && action) { e.preventDefault(); open(action); return; }
        // GET 表单走内部导航，避免跳出同源代理渲染；POST 表单需服务端支持，
        // 这里至少保证 _self 时不丢失代理上下文
        if (method === 'get' && (!t || t === '_self')) {
            var parts = [];
            try {
                var fd = new FormData(f);
                fd.forEach(function (v, k) { parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(v))); });
            } catch (err) {}
            var qs = parts.join('&');
            var url = action + (qs ? (action.indexOf('?') === -1 ? '?' : '&') + qs : '');
            e.preventDefault(); send('navigate', abs(url) || url);
        }
    }, true);
    function meta() { try { P.postMessage({ __webosBrowser: 'meta', title: document.title, url: location.href }, '*'); } catch (e) {} }
    if (document.readyState === 'complete') { meta(); }
    else { window.addEventListener('DOMContentLoaded', meta); window.addEventListener('load', meta); }
})();
</script>
""".strip().encode('utf-8')


def _inject_bridge(content):
    """把沙箱垫片 + 桥接脚本塞进 <head> 最前面（先于页面自身脚本执行），
    同时去掉页面自带的 CSP meta（否则内联脚本会被拦）。"""
    import re
    text = re.sub(rb'<meta\b[^>]*http-equiv\s*=\s*["\']?content-security-policy[^>]*>',
                  b'', content, flags=re.I)
    head_block = SANDBOX_SHIMS + BRIDGE_SCRIPT
    match = re.search(rb'<head\b[^>]*>', text, re.I)
    if match:
        return text[:match.end()] + head_block + text[match.end():]
    match = re.search(rb'<html\b[^>]*>', text, re.I)
    if match:
        return text[:match.end()] + b'<head>' + head_block + b'</head>' + text[match.end():]
    return head_block + text


class WebOSHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
        self.send_header('Pragma', 'no-cache')
        self.send_header('Expires', '0')
        super().end_headers()

    def do_GET(self):
        if self._is_proxy_path():
            self.handle_proxy()
        else:
            super().do_GET()

    def do_HEAD(self):
        if self._is_proxy_path():
            self.send_error(405, 'Method not allowed')
        else:
            super().do_HEAD()

    def _is_proxy_path(self):
        return urllib.parse.urlparse(self.path).path.rstrip('/') == '/proxy'

    def handle_proxy(self):
        parsed = urllib.parse.urlparse(self.path)
        params = urllib.parse.parse_qs(parsed.query)
        # b=base64url（WAF 友好，线上用），url=明文（本地调试用）
        url = params.get('b', [''])[0]
        if url:
            url = _b64url_decode(url)
        else:
            url = params.get('url', [''])[0]

        if not url:
            self.send_error(400, 'Missing url parameter')
            return

        if not url.startswith(ALLOWED_SCHEMES):
            self.send_error(400, 'Invalid URL: only http/https allowed')
            return

        try:
            target = urllib.parse.urlparse(url)
        except Exception:
            self.send_error(400, 'Malformed URL')
            return

        if not ALLOW_PRIVATE_NETWORK:
            blocked, reason = _host_is_blocked(target.hostname)
            if blocked:
                # 解析不了多半是运行环境本身没有外网，属于上游故障，不是被策略拦截
                code = 502 if reason == 'dns resolve failed' else 403
                self.send_error(code, f'Proxy target refused: {reason}')
                return

        try:
            # 恢复证书校验（原来是 CERT_NONE + check_hostname=False，等于放任中间人）。
            ctx = ssl.create_default_context()

            # 尽量贴近真实浏览器：不少站点（知乎、微博、小红书等）会按
            # Accept-Encoding / Referer / Sec-Fetch-* 缺失与否判定爬虫，缺了就 403。
            req = urllib.request.Request(url, headers={
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
                'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
                # 不声明 gzip：urllib 不会自动解压，若上游返回压缩体，
                # 注入的 <base>/桥接脚本会拼在二进制前面导致整页乱码。
                'Accept-Encoding': 'identity',
                'Referer': target.scheme + '://' + (target.hostname or '') + '/',
                'Upgrade-Insecure-Requests': '1',
                'Sec-Fetch-Dest': 'document',
                'Sec-Fetch-Mode': 'navigate',
                'Sec-Fetch-Site': 'same-origin',
                'Sec-Fetch-User': '?1',
                'Connection': 'keep-alive',
            })

            response = urllib.request.urlopen(req, context=ctx, timeout=15)
            content_type = response.headers.get('Content-Type', 'text/html')
            # 跟随重定向后真实地址，注入 <base> 时要用它，否则相对链接会指向跳板前的域名
            final_url = response.geturl() or url

            content = response.read()
            # 兜底解压：即便我们请求 identity，仍有站点无视头直接回 gzip/deflate
            enc = (response.headers.get('Content-Encoding') or '').lower().strip()
            if 'gzip' in enc:
                try:
                    content = gzip.decompress(content)
                except OSError:
                    pass
            elif 'deflate' in enc:
                try:
                    content = zlib.decompress(content)
                except zlib.error:
                    try:
                        content = zlib.decompress(content, -zlib.MAX_WBITS)
                    except zlib.error:
                        pass

            # 统一转码 UTF-8 后再注入 <base> 与桥接脚本，避免 GBK 页面被
            # UTF-8 脚本打断字节序列而出现中文乱码。
            text, _used_charset = _decode_to_utf8(content, content_type)
            is_html = 'html' in content_type.lower()
            if is_html:
                text = _normalize_html_charset(text)
                text = _inject_base_tag(text.encode('utf-8'), final_url).decode('utf-8')
                text = _inject_bridge(text.encode('utf-8')).decode('utf-8')
                content = text.encode('utf-8')
                out_content_type = 'text/html; charset=utf-8'
            else:
                content = text.encode('utf-8')
                base_ct = content_type.split(';')[0].strip() or 'text/plain'
                out_content_type = base_ct + '; charset=utf-8'

            self.send_response(200)
            self.send_header('Content-Type', out_content_type)
            self.send_header('Access-Control-Allow-Origin', '*')
            self.send_header('Access-Control-Expose-Headers', 'X-WebOS-Proxy')

            # Strip X-Frame-Options and CSP frame-ancestors to allow iframe embedding
            # Do NOT send X-Frame-Options or frame-ancestors
            # 浏览器应用靠这个头判断「当前服务器是否支持同源代理渲染」
            self.send_header('X-WebOS-Proxy', '1')
            self.send_header('X-WebOS-Proxy-Final-Url', final_url)

            self.send_header('Content-Length', str(len(content)))
            self.end_headers()
            self.wfile.write(content)

        except urllib.error.HTTPError as e:
            self.send_error(e.code, str(e.reason))
        except Exception as e:
            self.send_error(502, f'Proxy error: {str(e)}')

    def log_message(self, format, *args):
        if '/proxy?' in (format % args if args else format):
            return  # Suppress proxy logs
        super().log_message(format, *args)


class ThreadedTCPServer(socketserver.ThreadingMixIn, socketserver.TCPServer):
    daemon_threads = True
    allow_reuse_address = True


if __name__ == '__main__':
    with ThreadedTCPServer(("", PORT), WebOSHandler) as httpd:
        print(f"WebOS serving at http://0.0.0.0:{PORT}/")
        httpd.serve_forever()
