/**
 * WebOS Browser App
 * Storage: per-user, in VFS at /user/<username>/appinfo/browser.app/
 *   - history.json   : browsing history
 *   - bookmarks.json : bookmark tree (folders + bookmarks)
 */
class Browser {
    constructor() {
        this.backBtn = document.getElementById('back-btn');
        this.forwardBtn = document.getElementById('forward-btn');
        this.refreshBtn = document.getElementById('refresh-btn');
        this.newTabBtn = document.getElementById('new-tab-btn');
        this.historyBtn = document.getElementById('history-btn');
        this.bookmarkBtn = document.getElementById('bookmark-btn');
        this.addressInput = document.getElementById('address-input');
        this.goBtn = document.getElementById('go-btn');
        this.browserFrame = document.getElementById('browser-frame');
        this.statusText = document.getElementById('status-text');
        this.tabsContainer = document.getElementById('tabs-container');
        this.contentArea = document.getElementById('content-area');
        this.iframeError = document.getElementById('iframe-error');
        this.errorMessage = document.getElementById('error-message');
        this.retryBtn = document.getElementById('retry-btn');
        this.openExternalBtn = document.getElementById('open-external-btn');
        this.bookmarksBar = document.getElementById('bookmarks-bar');
        this.bookmarksSidebar = document.getElementById('bookmarks-sidebar');
        this.bookmarksList = document.getElementById('bookmarks-list');
        this.closeBookmarksBtn = document.getElementById('close-bookmarks');
        this.bookmarkCurrentBtn = document.getElementById('bookmark-current-btn');
        this.addFolderBtn = document.getElementById('add-folder-btn');
        this.historySidebar = document.getElementById('history-sidebar');
        this.historyList = document.getElementById('history-list');
        this.closeHistoryBtn = document.getElementById('close-history');
        this.clearHistoryBtn = document.getElementById('clear-history');
        this.tabs = [];
        this.currentTabIndex = 0;
        this.tabIdCounter = 1;
        this.lastUrl = null;
        this.proxyToggleBtn = document.getElementById('proxy-toggle-btn');
        this.loadProgressEl = document.getElementById('load-progress');
        this.loadProgressFill = document.getElementById('load-progress-fill');
        this.proxyRetryBtn = document.getElementById('proxy-retry-btn');
        // 同源代理渲染：跨域页面交给 /proxy 抓取后以「同源文档」渲染，
        // 链接拦截器才注入得进去（跨域 iframe 受同源策略限制根本无法注入）。
        this.proxyMode = localStorage.getItem('webos-browser-proxy-mode') !== 'off';
        this._proxyProbe = null;
        this._renderMode = 'direct';
        this.storage = null;
        this.userManager = null;
        this.currentUsername = null;
        this.strings = {};
        this.currentLang = localStorage.getItem('webos-language') || 'cmn';
        this.Dlg = (window.parent && window.parent.Dialogs) ? window.parent.Dialogs : null;
        this._initStorage();
        this.history = [];
        this.bookmarks = [];
        this._loadData();
        this.loadLanguage();
        this.init();
    }
    async loadLanguage() {
        const lang = this.currentLang || 'cmn';
        try {
            const res = await fetch('./language/browser_' + lang + '.json');
            const pack = await res.json();
            this.strings = (pack && pack.strings) ? pack.strings : {};
        } catch (e) {
            this.strings = {};
        }
        this.applyLanguage();
        this.refreshUiStrings();
        this.bindLanguageChange();
    }
    t(key, fallback, vars) {
        let str = this.strings[key] !== undefined ? this.strings[key] : (fallback || key);
        if (vars) { for (const k of Object.keys(vars)) { str = str.replace(new RegExp('\\{' + k + '\\}', 'g'), vars[k]); } }
        return str;
    }
    applyLanguage() {
        const setText = (id, key, fallback) => { const el = document.getElementById(id); if (el) el.textContent = this.t(key, fallback); };
        const setTitle = (id, key, fallback) => { const el = document.getElementById(id); if (el) el.title = this.t(key, fallback); };
        const setPlaceholder = (id, key, fallback) => { const el = document.getElementById(id); if (el) el.placeholder = this.t(key, fallback); };
        document.title = this.t('browser.txt_title', '浏览器');
        setTitle('back-btn', 'browser.back', '后退');
        setTitle('forward-btn', 'browser.forward', '前进');
        setTitle('refresh-btn', 'browser.refresh', '刷新');
        setTitle('new-tab-btn', 'browser.new_tab', '新标签页');
        setTitle('history-btn', 'browser.history', '历史记录');
        setTitle('bookmark-btn', 'browser.bookmark', '收藏');
        setPlaceholder('address-input', 'browser.url_placeholder', '输入网址或搜索...');
        setText('bookmarks-title', 'browser.bookmarks', '收藏夹');
        setTitle('bookmark-current-btn', 'browser.bookmark_current', '收藏当前页面');
        setTitle('close-bookmarks', 'browser.close', '关闭');
        setText('add-folder-btn', 'browser.new_folder_button', '+ 新建文件夹');
        setText('history-title', 'browser.history', '历史记录');
        setTitle('close-history', 'browser.close', '关闭');
        setText('clear-history', 'browser.clear_history', '清空历史');
        setText('status-text', 'browser.ready', '就绪');
        setText('error-title', 'browser.embed_error_title', '无法嵌入显示此页面');
        setText('error-message', 'browser.embed_error_message', '该网站不允许在嵌入式浏览器中显示');
        setText('error-hint', 'browser.embed_error_hint', '大多数主流网站（Apple、Google、GitHub 等）设置了 X-Frame-Options 或 CSP 安全策略，禁止被 iframe 嵌入。这是浏览器安全限制，纯前端无法绕过。');
        setText('retry-btn', 'browser.retry', '重试');
        setText('open-external-btn', 'browser.open_external', '在新窗口打开');
    }
    refreshUiStrings() {
        if (!this.tabs || this.tabs.length === 0) return;
        this.tabs.forEach(tab => { if (tab.url === 'about:blank' || tab.title === this.t('browser.new_tab') || tab.title === '新标签页') { tab.title = this.t('browser.new_tab', '新标签页'); } });
        this.updateTabsUI();
        this.renderBookmarks();
        this.renderBookmarkDrawer();
        this.renderHistory();
    }
    bindLanguageChange() {
        if (this._langBound) return;
        this._langBound = true;
        try {
            const scope = (window.parent && window.parent !== window) ? window.parent : window;
            scope.document.addEventListener('language-changed', (e) => {
                if (e.detail && e.detail.lang && e.detail.lang !== this.currentLang) {
                    this.currentLang = e.detail.lang;
                    localStorage.setItem('webos-language', e.detail.lang);
                    this.loadLanguage();
                }
            });
        } catch (e) {}
    }
    _initStorage() {
        try {
            this.storage = window.parent.StorageService.getInstance();
            this.userManager = window.parent.UserManager.getInstance();
            const user = this.userManager.getCurrentUser();
            this.currentUsername = user ? user.username : 'public';
        } catch (e) {
            console.warn('Browser: cannot access parent VFS, falling back to localStorage', e);
            this.storage = null; this.userManager = null; this.currentUsername = 'public';
        }
    }
    _getAppDir() { return `/user/${this.currentUsername}/appinfo/browser.app`; }
    _ensureAppDir() { if (!this.storage) return; this.storage.createPath(this._getAppDir()); }
    _loadData() { this._loadHistory(); this._loadBookmarks(); }
    _loadHistory() {
        if (this.storage) {
            this._ensureAppDir();
            const data = this.storage.loadJSON(`${this._getAppDir()}/history.json`);
            if (data && Array.isArray(data)) { this.history = data; return; }
        }
        try {
            const saved = localStorage.getItem('webos-browser-history');
            if (saved) { this.history = JSON.parse(saved); this._saveHistory(); localStorage.removeItem('webos-browser-history'); return; }
        } catch (e) {}
        this.history = [];
    }
    _saveHistory() {
        if (this.storage) { this._ensureAppDir(); this.storage.saveJSON(`${this._getAppDir()}/history.json`, this.history); }
        else { try { localStorage.setItem('webos-browser-history', JSON.stringify(this.history)); } catch (e) {} }
    }
    _loadBookmarks() {
        if (this.storage) {
            this._ensureAppDir();
            const data = this.storage.loadJSON(`${this._getAppDir()}/bookmarks.json`);
            if (data && Array.isArray(data)) { this.bookmarks = data; return; }
        }
        try {
            const saved = localStorage.getItem('webos-browser-bookmarks');
            if (saved) {
                const flat = JSON.parse(saved);
                this.bookmarks = flat.map(b => ({ id: 'bm_' + Math.random().toString(36).slice(2, 9), type: 'bookmark', name: b.name, url: b.url }));
                this._saveBookmarks(); localStorage.removeItem('webos-browser-bookmarks'); return;
            }
        } catch (e) {}
        this.bookmarks = [
            { id: 'bm_default_1', type: 'bookmark', name: 'Example', url: 'https://example.com' },
            { id: 'bm_default_2', type: 'bookmark', name: 'JSONPlaceholder', url: 'https://jsonplaceholder.typicode.com' },
            { id: 'bm_default_3', type: 'bookmark', name: 'HTTPBin', url: 'https://httpbin.org' }
        ];
        this._saveBookmarks();
    }
    _saveBookmarks() {
        if (this.storage) { this._ensureAppDir(); this.storage.saveJSON(`${this._getAppDir()}/bookmarks.json`, this.bookmarks); }
        else {
            const flat = [];
            const flatten = (nodes) => { nodes.forEach(n => { if (n.type === 'bookmark') flat.push({ name: n.name, url: n.url }); if (n.type === 'folder' && n.children) flatten(n.children); }); };
            flatten(this.bookmarks);
            try { localStorage.setItem('webos-browser-bookmarks', JSON.stringify(flat)); } catch (e) {}
        }
    }
    init() {
        this.backBtn.addEventListener('click', () => this.goBack());
        this.forwardBtn.addEventListener('click', () => this.goForward());
        this.refreshBtn.addEventListener('click', () => this.refresh());
        this.newTabBtn.addEventListener('click', () => this.openNewTab());
        this.historyBtn.addEventListener('click', () => this.toggleHistory());
        this.bookmarkBtn.addEventListener('click', () => this.toggleBookmarks());
        this.closeBookmarksBtn.addEventListener('click', () => this.toggleBookmarks());
        this.closeHistoryBtn.addEventListener('click', () => this.toggleHistory());
        this.clearHistoryBtn.addEventListener('click', () => this.clearHistory());
        this.bookmarkCurrentBtn.addEventListener('click', () => this.addCurrentPageToBookmarks());
        this.addFolderBtn.addEventListener('click', async () => { const Dlg = this.Dlg; const name = Dlg ? await Dlg.showPrompt(this.t('browser.folder_name_prompt', '文件夹名称：'), '') : prompt(this.t('browser.folder_name_prompt', '文件夹名称：')); if (name && name.trim()) { this._addFolder(name.trim()); this.renderBookmarks(); this.renderBookmarkDrawer(); } });
        this.goBtn.addEventListener('click', () => this.navigate());
        this.addressInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { this.navigate(); this.addressInput.blur(); }
            else if (e.key === 'Escape') { const t = this.tabs[this.currentTabIndex]; this.addressInput.value = (t && t.url !== 'about:blank') ? t.url : ''; this.addressInput.blur(); }
        });
        document.addEventListener('keydown', (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') { e.preventDefault(); this.addressInput.focus(); this.addressInput.select(); }
        });
        this._originalWindowOpen = window.open.bind(window);
        window.open = (url, target, features) => { if (url && typeof url === 'string' && (target === '_blank' || !target)) { this.openNewTabWithUrl(url); return null; } return this._originalWindowOpen(url, target, features); };
        this.browserFrame.addEventListener('load', () => this.onPageLoad());
        // 代理页面跑在沙箱里（无 allow-same-origin），靠注入的桥接脚本上报意图
        window.addEventListener('message', (e) => this._onBridgeMessage(e));
        this.retryBtn.addEventListener('click', () => { this.hideError(); this.refresh(); });
        if (this.proxyRetryBtn) this.proxyRetryBtn.addEventListener('click', () => { this.hideError(); const t = this.tabs[this.currentTabIndex]; if (t && t.url && t.url !== 'about:blank') this._forceProxyLoad(t.url); });
        this.openExternalBtn.addEventListener('click', () => { const currentTab = this.tabs[this.currentTabIndex]; if (currentTab && currentTab.url && currentTab.url !== 'about:blank') { this._originalWindowOpen(currentTab.url, '_blank', 'noopener,noreferrer'); } this.hideError(); });
        document.addEventListener('user-switched', (e) => { if (e.detail && e.detail.username) { this.currentUsername = e.detail.username; this._loadData(); this.renderBookmarks(); this.renderBookmarkDrawer(); this.renderHistory(); } });
        this.renderBookmarks();
        this.renderBookmarkDrawer();
        this.renderHistory();
        if (this.proxyToggleBtn) { this.proxyToggleBtn.addEventListener('click', () => this.toggleProxyMode()); }
        this.updateProxyToggle();
        this.addNewTab('about:blank', this.t('browser.new_tab', '新标签页'));
        this._openUrlFromLaunchParams();
        this.updateNavButtons();
    }
    _onBridgeMessage(e) {
        const d = e.data;
        if (!d || typeof d !== 'object') return;
        if (d.__webosStartPage === 'engine' && e.source === this.browserFrame.contentWindow) {
            try { localStorage.setItem('webos-browser-search-engine', String(d.engine || 'bing')); } catch (err) {}
            this.browserFrame.srcdoc = this._buildStartPageHtml();
            return;
        }
        if (!d.__webosBrowser) return;
        if (e.source !== this.browserFrame.contentWindow) return;   // 只认当前页面
        const url = typeof d.url === 'string' ? d.url : '';
        if (d.__webosBrowser === 'open-tab') {
            if (url) this.openNewTabWithUrl(url);
        } else if (d.__webosBrowser === 'navigate') {
            if (url) this.navigateTo(url);
        } else if (d.__webosBrowser === 'meta') {
            const tab = this.tabs[this.currentTabIndex];
            if (tab) {
                if (d.title) { tab.title = d.title; this.updateTabsUI(); }
                // 代理页 location.href 是 /proxy?b=...，不能覆盖地址栏；
                // 只有真实目标页（非代理跳板）上报的 URL 才用于同步重定向
                if (d.url && d.url.startsWith('http') && !d.url.includes('/proxy?') && tab.url !== d.url) {
                    tab.url = d.url;
                    this.addressInput.value = d.url;
                }
            }
            // DOMContentLoaded 即视为页面主体就绪：部分站点（如百度）子资源
            // 迟迟不结束导致 load 事件延迟，进度条与状态条不能一直转圈
            this._progressDone();
            this.statusText.textContent = this._modeHint();
        }
    }
    _modeHint() {
        const ready = this.t('browser.ready', '就绪');
        if (this._renderMode === 'proxy') return ready + this.t('browser.mode_proxy', ' · 内部渲染');
        if (this._renderMode === 'clientproxy') return ready + this.t('browser.mode_clientproxy', ' · 内部渲染(云端回退)');
        if (this._renderMode === 'direct') {
            return ready + (this._needFallbackHint
                ? this.t('browser.mode_blocked', ' · 该站拒绝代理，已改用直连（新窗口链接无法拦截）')
                : this.t('browser.mode_direct', ' · 直连（跨域站点无法拦截新窗口）'));
        }
        return ready;
    }
    _openUrlFromLaunchParams() {
        // 其他应用（如 AI 助手）通过 openAppByPath 传 ?url= 让浏览器直接打开
        try {
            const url = new URLSearchParams(location.search).get('url');
            if (url) { const target = this.validateUrl(url); if (target) { this.navigateTo(target); } }
        } catch (e) { /* 参数异常时保持空白新标签页 */ }
    }
    /**
     * 同源代理渲染。跨域站点直接塞进 iframe 时，受同源策略限制拿不到
     * contentDocument，链接拦截器注入不了，点 target=_blank 就成了「死点击」；
     * 去掉 allow-popups 后外部窗口也被掐掉，两端都没有新标签页。
     * 项目自带 /proxy（server.py）会把页面抓取回来并以同源文档返回，
     * 于是拦截器能注入，新窗口链接就能变成内部新标签。
     */
    _isProxyable(url) {
        if (!url || url === 'about:blank') return false;
        try {
            const u = new URL(url, location.href);
            if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
            return u.origin !== location.origin;
        } catch (e) { return false; }
    }
    async _probeProxyStatus(url) {
        // GET 只读响应头并立刻取消 body 下载；带 8 秒超时，代理无响应时自动回退
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 8000);
        try {
            const resp = await fetch(this._proxyUrl(url), { method: 'GET', cache: 'no-store', signal: ctrl.signal });
            if (resp.body && resp.body.cancel) { try { resp.body.cancel(); } catch (_) {} }
            return resp.status;
        } catch (e) { return null; }
        finally { clearTimeout(timer); }
    }
    _proxyUrl(url) {
        // 用 base64url 而不是 ?url=https%3A%2F%2F... ：查询串里百分号编码的 "://"
        // 会被线上网关的 WAF 当成 SSRF 特征直接 403。
        return '/proxy?b=' + this._b64url(url);
    }
    _b64url(str) {
        const bytes = new TextEncoder().encode(str);
        let bin = '';
        for (let i = 0; i < bytes.length; i++) { bin += String.fromCharCode(bytes[i]); }
        return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }
    _ensureProxy() {
        if (this._proxyProbe) return this._proxyProbe;
        this._proxyProbe = (async () => {
            try {
                const resp = await fetch(this._proxyUrl('https://example.com'), { method: 'GET', cache: 'no-store' });
                if (!resp.ok) return false;
                return resp.headers.get('X-WebOS-Proxy') === '1';
            } catch (e) { return false; }
        })();
        return this._proxyProbe;
    }
    toggleProxyMode() {
        this.proxyMode = !this.proxyMode;
        try { localStorage.setItem('webos-browser-proxy-mode', this.proxyMode ? 'on' : 'off'); } catch (e) {}
        this.updateProxyToggle();
        const currentTab = this.tabs[this.currentTabIndex];
        if (currentTab && currentTab.url && currentTab.url !== 'about:blank') { this.loadUrl(currentTab.url); }
    }
    updateProxyToggle() {
        if (!this.proxyToggleBtn) return;
        this.proxyToggleBtn.classList.toggle('active', this.proxyMode);
        this.proxyToggleBtn.title = this.proxyMode ? '内部渲染：开（跨域页面经同源代理渲染，链接在内部新标签打开）' : '内部渲染：关（跨域页面直连，无法拦截新窗口链接）';
    }
    toggleBookmarks() { if (this.historySidebar.style.display === 'block') { this.historySidebar.style.display = 'none'; } if (this.bookmarksSidebar.style.display === 'block') { this.bookmarksSidebar.style.display = 'none'; } else { this.bookmarksSidebar.style.display = 'block'; this.renderBookmarkDrawer(); } }
    renderBookmarkDrawer() {
        if (!this.bookmarksList) return;
        this.bookmarksList.innerHTML = '';
        if (!this.bookmarks || this.bookmarks.length === 0) { this.bookmarksList.innerHTML = '<div style="padding:20px;color:#888;text-align:center;">' + this.t('browser.no_bookmarks', '暂无收藏') + '</div>'; return; }
        this.bookmarks.forEach(node => this._renderBookmarkDrawerNode(node, this.bookmarksList, 0));
    }
    _renderBookmarkDrawerNode(node, container, depth) {
        const isFolder = node.type === 'folder';
        const row = document.createElement('div');
        row.className = 'bookmark-tree-item' + (isFolder ? ' bookmark-tree-folder' : ' bookmark-tree-link');
        row.style.paddingLeft = (10 + Math.min(depth, 6) * 12) + 'px';
        row.title = node.url || node.name;
        const icon = document.createElement('span'); icon.className = 'bookmark-tree-icon';
        if (isFolder) {
            const childWrap = document.createElement('div');
            childWrap.className = 'bookmark-tree-children';
            childWrap.style.display = 'block';
            icon.textContent = '▾';
            row.addEventListener('click', (e) => { e.stopPropagation(); if (childWrap.style.display === 'none') { childWrap.style.display = 'block'; icon.textContent = '▾'; } else { childWrap.style.display = 'none'; icon.textContent = '▸'; } });
            const label = document.createElement('span'); label.className = 'bookmark-tree-name'; label.textContent = node.name;
            row.appendChild(icon); row.appendChild(label);
            container.appendChild(row);
            if (node.children && node.children.length) { node.children.forEach(c => this._renderBookmarkDrawerNode(c, childWrap, depth + 1)); } else { const empty = document.createElement('div'); empty.className = 'bookmark-tree-empty'; empty.style.paddingLeft = (10 + (Math.min(depth, 6) + 1) * 12) + 'px'; empty.textContent = this.t('browser.empty_folder', '（空文件夹）'); childWrap.appendChild(empty); }
            container.appendChild(childWrap);
            row.addEventListener('contextmenu', async (e) => { e.preventDefault(); e.stopPropagation(); const Dlg = this.Dlg; if (Dlg ? await Dlg.showConfirm(this.t('browser.delete_folder_confirm', '删除文件夹 "{name}" 及其所有收藏？', { name: node.name })) : confirm(this.t('browser.delete_folder_confirm', '删除文件夹 "{name}" 及其所有收藏？', { name: node.name }))) { this._removeBookmark(node.id); this.renderBookmarks(); this.renderBookmarkDrawer(); } });
        } else {
            icon.textContent = '›';
            const label = document.createElement('span'); label.className = 'bookmark-tree-name'; label.textContent = node.name;
            row.appendChild(icon); row.appendChild(label);
            row.addEventListener('click', () => { this.addressInput.value = node.url; this.navigate(); });
            row.addEventListener('contextmenu', async (e) => { e.preventDefault(); e.stopPropagation(); const Dlg = this.Dlg; if (Dlg ? await Dlg.showConfirm(this.t('browser.delete_bookmark_confirm', '删除收藏 "{name}"？', { name: node.name })) : confirm(this.t('browser.delete_bookmark_confirm', '删除收藏 "{name}"？', { name: node.name }))) { this._removeBookmark(node.id); this.renderBookmarks(); this.renderBookmarkDrawer(); } });
            container.appendChild(row);
        }
    }
    async addCurrentPageToBookmarks() {
        const currentTab = this.tabs[this.currentTabIndex];
        if (!currentTab || !currentTab.url || currentTab.url === 'about:blank') return;
        const existing = this._findBookmark(currentTab.url);
        if (existing) { const Dlg = this.Dlg; if (Dlg ? await Dlg.showConfirm(this.t('browser.already_bookmarked', '已收藏 "{name}"，是否移除？', { name: existing.name })) : confirm(this.t('browser.already_bookmarked', '已收藏 "{name}"，是否移除？', { name: existing.name }))) { this._removeBookmark(existing.id); this.renderBookmarks(); this.renderBookmarkDrawer(); } }
        else { const name = currentTab.title || currentTab.url; this.showBookmarkFolderDialog(name, currentTab.url); }
    }
    toggleHistory() { if (this.historySidebar.style.display === 'block') { this.historySidebar.style.display = 'none'; } else { this.historySidebar.style.display = 'block'; this.renderHistory(); } }
    async clearHistory() { const Dlg = this.Dlg; if (Dlg ? await Dlg.showConfirm(this.t('browser.clear_history_confirm', '确定要清空所有历史记录吗？')) : confirm(this.t('browser.clear_history_confirm', '确定要清空所有历史记录吗？'))) { this.history = []; this._saveHistory(); this.renderHistory(); } }
    renderHistory() {
        if (!this.historyList) return;
        this.historyList.innerHTML = '';
        if (this.history.length === 0) { this.historyList.innerHTML = '<div style="padding:20px;color:#888;text-align:center;">' + this.t('browser.no_history', '暂无历史记录') + '</div>'; return; }
        const MAX = 100; const recent = this.history.slice(0, MAX);
        const groups = {};
        recent.forEach(item => { const date = item.timestamp ? new Date(item.timestamp).toLocaleDateString('zh-CN') : this.t('browser.earlier', '更早'); if (!groups[date]) groups[date] = []; groups[date].push(item); });
        for (const [date, items] of Object.entries(groups)) {
            const dateHeader = document.createElement('div'); dateHeader.className = 'history-date-header'; dateHeader.textContent = date; this.historyList.appendChild(dateHeader);
            items.forEach((item) => {
                const el = document.createElement('div'); el.className = 'history-item';
                const title = document.createElement('div'); title.className = 'history-title'; title.textContent = item.title || item.url; title.title = item.url;
                const url = document.createElement('div'); url.className = 'history-url'; url.textContent = item.url; url.title = item.url;
                el.appendChild(title); el.appendChild(url);
                el.addEventListener('click', () => { this.addressInput.value = item.url; this.navigate(); this.toggleHistory(); });
                this.historyList.appendChild(el);
            });
        }
    }
    _addToHistory(url, title) {
        if (!url || url === 'about:blank') return;
        let displayTitle = title;
        if (!displayTitle || displayTitle === url) { try { const u = new URL(url); displayTitle = u.hostname.replace(/^www\./, ''); } catch { displayTitle = url; } }
        this.history = this.history.filter(h => h.url !== url);
        this.history.unshift({ url: url, title: displayTitle, timestamp: Date.now() });
        if (this.history.length > 500) { this.history = this.history.slice(0, 500); }
        this._saveHistory();
    }
    showBookmarkFolderDialog(name, url) {
        const overlay = document.createElement('div');
        overlay.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.7);display:flex;align-items:center;justify-content:center;z-index:1000;';
        const dialog = document.createElement('div');
        dialog.style.cssText = 'background:#2d2d2d;border:1px solid #3d3d3d;border-radius:8px;padding:20px;width:360px;color:#ddd;font-family:inherit;';
        const title = document.createElement('div'); title.style.cssText = 'font-size:16px;font-weight:500;margin-bottom:4px;color:#eee;'; title.textContent = this.t('browser.add_to_bookmarks', '添加到收藏夹'); dialog.appendChild(title);
        const nameLabel = document.createElement('div'); nameLabel.style.cssText = 'font-size:12px;color:#888;margin-bottom:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;'; nameLabel.textContent = name; dialog.appendChild(nameLabel);
        const folderLabel = document.createElement('div'); folderLabel.style.cssText = 'font-size:13px;color:#ccc;margin-bottom:8px;'; folderLabel.textContent = this.t('browser.select_folder', '选择文件夹：'); dialog.appendChild(folderLabel);
        const folderList = document.createElement('div'); folderList.style.cssText = 'max-height:200px;overflow-y:auto;background:#1e1e1e;border-radius:4px;margin-bottom:12px;';
        const rootOption = document.createElement('div'); rootOption.style.cssText = 'padding:10px 12px;cursor:pointer;color:#ccc;font-size:13px;background:color-mix(in srgb, var(--accent-color,#3498db) 20%, transparent);border-bottom:1px solid #333;'; rootOption.innerHTML = '<img src="../../icons/folder.svg" alt="" style="width:14px;height:14px;vertical-align:middle;filter:var(--icon-filter)"> ' + this.t('browser.bookmark_root', '收藏夹根目录');
        rootOption.addEventListener('click', () => { this._addBookmark(name, url, null); this.renderBookmarks(); this.renderBookmarkDrawer(); document.body.removeChild(overlay); });
        folderList.appendChild(rootOption);
        const folders = this._getAllFolders();
        if (folders.length === 0) { const empty = document.createElement('div'); empty.style.cssText = 'padding:10px 12px;color:#666;font-size:12px;'; empty.textContent = this.t('browser.no_folders_hint', '暂无文件夹，可在收藏栏点击"+ 文件夹"创建'); folderList.appendChild(empty); }
        else {
            folders.forEach(folder => {
                const item = document.createElement('div'); item.style.cssText = 'padding:10px 12px;cursor:pointer;color:#ccc;font-size:13px;border-bottom:1px solid #333;'; item.innerHTML = '<img src="../../icons/folder.svg" alt="" style="width:14px;height:14px;vertical-align:middle;filter:var(--icon-filter)"> ' + folder.name;
                item.addEventListener('mouseenter', () => { item.style.background = '#3d3d3d'; });
                item.addEventListener('mouseleave', () => { item.style.background = ''; });
                item.addEventListener('click', () => { this._addBookmark(name, url, folder.id); this.renderBookmarks(); this.renderBookmarkDrawer(); document.body.removeChild(overlay); });
                folderList.appendChild(item);
            });
        }
        dialog.appendChild(folderList);
        const btnRow = document.createElement('div'); btnRow.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;';
        const cancelBtn = document.createElement('button'); cancelBtn.textContent = this.t('browser.cancel', '取消'); cancelBtn.style.cssText = 'padding:8px 16px;background:#3d3d3d;border:none;border-radius:4px;color:#ccc;font-size:13px;cursor:pointer;'; cancelBtn.addEventListener('click', () => document.body.removeChild(overlay));
        btnRow.appendChild(cancelBtn); dialog.appendChild(btnRow); overlay.appendChild(dialog); document.body.appendChild(overlay);
        overlay.addEventListener('click', (e) => { if (e.target === overlay) document.body.removeChild(overlay); });
    }
    _getAllFolders() { const folders = []; const traverse = (nodes) => { nodes.forEach(n => { if (n.type === 'folder') { folders.push(n); if (n.children) traverse(n.children); } }); }; traverse(this.bookmarks); return folders; }
    _findBookmark(url) { const search = (nodes) => { for (const n of nodes) { if (n.type === 'bookmark' && n.url === url) return n; if (n.type === 'folder' && n.children) { const found = search(n.children); if (found) return found; } } return null; }; return search(this.bookmarks); }
    _addBookmark(name, url, parentId = null) {
        const node = { id: 'bm_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), type: 'bookmark', name, url };
        if (parentId) { const parent = this._findNode(parentId); if (parent && parent.type === 'folder') { if (!parent.children) parent.children = []; parent.children.push(node); } }
        else { this.bookmarks.push(node); }
        this._saveBookmarks();
    }
    _addFolder(name) { this.bookmarks.push({ id: 'bm_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), type: 'folder', name, children: [] }); this._saveBookmarks(); }
    _removeBookmark(id) { const remove = (nodes) => { const idx = nodes.findIndex(n => n.id === id); if (idx !== -1) { nodes.splice(idx, 1); return true; } for (const n of nodes) { if (n.type === 'folder' && n.children && remove(n.children)) return true; } return false; }; remove(this.bookmarks); this._saveBookmarks(); }
    _findNode(id) { const search = (nodes) => { for (const n of nodes) { if (n.id === id) return n; if (n.type === 'folder' && n.children) { const found = search(n.children); if (found) return found; } } return null; }; return search(this.bookmarks); }
    renderBookmarks() {
        if (!this.bookmarksBar) return;
        this.bookmarksBar.innerHTML = '';
        this.bookmarks.forEach(node => { if (node.type === 'folder') { this._renderBookmarkFolder(node, this.bookmarksBar); } else { this._renderBookmarkLink(node, this.bookmarksBar); } });
        const addFolderBtn = document.createElement('button'); addFolderBtn.className = 'bookmark-link bookmark-add-folder'; addFolderBtn.textContent = this.t('browser.add_folder', '+ 文件夹'); addFolderBtn.title = this.t('browser.new_folder_title', '新建收藏夹');
        addFolderBtn.addEventListener('click', async () => { const Dlg = this.Dlg; const name = Dlg ? await Dlg.showPrompt(this.t('browser.folder_name_prompt', '文件夹名称：'), '') : prompt(this.t('browser.folder_name_prompt', '文件夹名称：')); if (name && name.trim()) { this._addFolder(name.trim()); this.renderBookmarks(); } });
        this.bookmarksBar.appendChild(addFolderBtn);
    }
    _renderBookmarkLink(node, container) {
        const link = document.createElement('button'); link.className = 'bookmark-link'; link.textContent = node.name; link.title = node.url;
        link.addEventListener('click', () => { this.addressInput.value = node.url; this.navigate(); });
        link.addEventListener('contextmenu', async (e) => { e.preventDefault(); const Dlg = this.Dlg; if (Dlg ? await Dlg.showConfirm(this.t('browser.delete_bookmark_confirm', '删除收藏 "{name}"？', { name: node.name })) : confirm(this.t('browser.delete_bookmark_confirm', '删除收藏 "{name}"？', { name: node.name }))) { this._removeBookmark(node.id); this.renderBookmarks(); } });
        container.appendChild(link);
    }
    _renderBookmarkFolder(folder, container) {
        const wrapper = document.createElement('div'); wrapper.className = 'bookmark-folder-wrapper'; wrapper.style.position = 'relative'; wrapper.style.display = 'inline-block';
        const btn = document.createElement('button'); btn.className = 'bookmark-link bookmark-folder'; btn.innerHTML = '<img src="../../icons/folder.svg" alt="" style="width:14px;height:14px;vertical-align:middle;filter:var(--icon-filter)"> ' + folder.name; btn.title = folder.name;
        const dropdown = document.createElement('div'); dropdown.className = 'bookmark-folder-dropdown'; dropdown.style.display = 'none';
        if (folder.children && folder.children.length > 0) {
            folder.children.forEach(child => {
                if (child.type === 'bookmark') {
                    const item = document.createElement('div'); item.className = 'bookmark-dropdown-item'; item.textContent = child.name; item.title = child.url;
                    item.addEventListener('click', () => { this.addressInput.value = child.url; this.navigate(); dropdown.style.display = 'none'; });
                    item.addEventListener('contextmenu', async (e) => { e.preventDefault(); e.stopPropagation(); const Dlg = this.Dlg; if (Dlg ? await Dlg.showConfirm(this.t('browser.delete_bookmark_confirm', '删除收藏 "{name}"？', { name: child.name })) : confirm(this.t('browser.delete_bookmark_confirm', '删除收藏 "{name}"？', { name: child.name }))) { this._removeBookmark(child.id); this.renderBookmarks(); } });
                    dropdown.appendChild(item);
                }
            });
        } else { const empty = document.createElement('div'); empty.className = 'bookmark-dropdown-item'; empty.style.color = '#666'; empty.textContent = this.t('browser.empty_folder', '（空文件夹）'); dropdown.appendChild(empty); }
        const delItem = document.createElement('div'); delItem.className = 'bookmark-dropdown-item'; delItem.style.color = '#e74c3c'; delItem.style.borderTop = '1px solid #3d3d5c'; delItem.textContent = this.t('browser.delete_folder', '删除文件夹');
        delItem.addEventListener('click', async () => { const Dlg = this.Dlg; if (Dlg ? await Dlg.showConfirm(this.t('browser.delete_folder_confirm', '删除文件夹 "{name}" 及其所有收藏？', { name: folder.name })) : confirm(this.t('browser.delete_folder_confirm', '删除文件夹 "{name}" 及其所有收藏？', { name: folder.name }))) { this._removeBookmark(folder.id); this.renderBookmarks(); } });
        dropdown.appendChild(delItem);
        btn.addEventListener('click', (e) => { e.stopPropagation(); const isOpen = dropdown.style.display === 'block'; document.querySelectorAll('.bookmark-folder-dropdown').forEach(d => d.style.display = 'none'); dropdown.style.display = isOpen ? 'none' : 'block'; });
        wrapper.appendChild(btn); wrapper.appendChild(dropdown); container.appendChild(wrapper);
    }
    openNewTabWithUrl(url) { const validatedUrl = this.validateUrl(url); if (!validatedUrl) return; this.addNewTab(validatedUrl, validatedUrl); }
    addNewTab(url, title) {
        const tabId = this.tabIdCounter++;
        const tab = { id: tabId, url: url, title: title, history: [], historyIndex: -1 };
        this.tabs.push(tab); this.currentTabIndex = this.tabs.length - 1;
        const tabElement = document.createElement('div'); tabElement.className = 'tab active'; tabElement.dataset.tab = tabId;
        tabElement.innerHTML = `<span class="tab-title">${title}</span><button class="tab-close" data-tab="${tabId}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>`;
        tabElement.addEventListener('click', (e) => { if (!e.target.closest('.tab-close')) { this.switchTab(tabId); } });
        tabElement.querySelector('.tab-close').addEventListener('click', (e) => { e.stopPropagation(); this.closeTab(tabId); });
        this.tabsContainer.appendChild(tabElement); this.updateTabsUI();
        if (url !== 'about:blank') { this.navigateTo(url); }
        else { this._showStartPage(); }
    }
    /** 显示内置起始页（替代空白 about:blank），提供搜索、常用站点与最近访问 */
    _showStartPage() {
        this._renderMode = 'local';
        this.browserFrame.setAttribute('sandbox', 'allow-forms allow-scripts allow-same-origin');
        this.browserFrame.removeAttribute('src');
        this.browserFrame.srcdoc = this._buildStartPageHtml();
    }
    _buildStartPageHtml() {
        const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        const engines = { bing: 'Bing', google: 'Google', duckduckgo: 'DuckDuckGo', baidu: '百度' };
        const actions = { bing: 'https://www.bing.com/search?q=', google: 'https://www.google.com/search?q=', duckduckgo: 'https://duckduckgo.com/?q=', baidu: 'https://www.baidu.com/s?wd=' };
        let engine = 'bing';
        try { engine = localStorage.getItem('webos-browser-search-engine') || 'bing'; } catch (e) {}
        if (!engines[engine]) engine = 'bing';
        const sites = [
            ['example.com', 'https://example.com'], ['百度', 'https://www.baidu.com'],
            ['Bing', 'https://www.bing.com'], ['GitHub', 'https://github.com'],
            ['MDN', 'https://developer.mozilla.org/zh-CN/'], ['维基百科', 'https://zh.wikipedia.org']
        ];
        const recent = (this.history || []).slice(0, 6);
        const engineBtns = Object.keys(engines).map(k =>
            `<button type="button" class="eng${k === engine ? ' active' : ''}" data-engine="${k}">${engines[k]}</button>`).join('');
        const siteCards = sites.map(([name, url]) =>
            `<a class="site" href="${esc(url)}"><span class="dot"></span><span>${esc(name)}</span></a>`).join('');
        const recentHtml = recent.length
            ? recent.map(h => `<a class="recent" href="${esc(h.url)}"><span>${esc(h.title || h.url)}</span><small>${esc(h.url)}</small></a>`).join('')
            : '<div class="empty">暂无访问记录</div>';
        return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>新标签页</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#e8edf2;background:radial-gradient(circle at 50% 0%,#1b3b4b,#0e1b24 62%,#0a141b);display:flex;flex-direction:column;align-items:center;padding:28px 24px 24px}
h1{font-size:22px;font-weight:600;letter-spacing:.5px;margin:0 0 16px;color:#fff}
h1 span{color:#4fd1c5}
.search{width:min(560px,100%);display:flex;gap:8px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.16);border-radius:12px;padding:6px 6px 6px 16px;backdrop-filter:blur(8px)}
.search input{flex:1;min-width:0;border:0;outline:0;background:transparent;color:#fff;font-size:15px}
.search input::placeholder{color:#9fb3c0}
.search button{border:0;border-radius:8px;background:#14a085;color:#fff;padding:9px 20px;font-size:14px;cursor:pointer}
.engines{display:flex;gap:8px;margin:12px 0 20px}.engines button{border:1px solid rgba(255,255,255,.15);background:rgba(255,255,255,.05);color:#9fb3c0;border-radius:20px;padding:4px 12px;font-size:12px;cursor:pointer}
.engines button.active{background:rgba(20,160,133,.25);border-color:#14a085;color:#7ee8d6}
.sec{width:min(680px,100%);margin-top:18px}.sec h2{font-size:12px;text-transform:uppercase;letter-spacing:1.4px;color:#8fa6b4;margin:0 0 12px;font-weight:600}
.sites{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px}
.site,.recent{display:flex;align-items:center;gap:9px;padding:11px 13px;border-radius:10px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.09);color:#e8edf2;text-decoration:none;font-size:13px;transition:background .15s,border-color .15s}
.site:hover,.recent:hover{background:rgba(255,255,255,.12);border-color:rgba(79,209,197,.5)}
.dot{width:8px;height:8px;border-radius:50%;background:#4fd1c5;flex:none}
.recent{flex-direction:column;align-items:flex-start;gap:3px}.recent small{color:#7f97a5;font-size:11px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.empty{color:#7f97a5;font-size:13px;padding:8px 2px}
</style></head><body>
<h1>navore <span>浏览器</span></h1>
<form class="search" action="${esc(actions[engine])}" method="get" target="_blank"><input name="q" placeholder="搜索或输入网址…" autofocus><button type="submit">搜索</button></form>
<div class="engines">${engineBtns}</div>
<div class="sec"><h2>常用网站</h2><div class="sites">${siteCards}</div></div>
<div class="sec"><h2>最近访问</h2><div class="sites">${recentHtml}</div></div>
<script>document.querySelectorAll('[data-engine]').forEach(b=>b.addEventListener('click',()=>{try{parent.postMessage({__webosStartPage:'engine',engine:b.dataset.engine},'*')}catch(e){}}));<\/script>
</body></html>`;
    }
    switchTab(tabId) {
        const index = this.tabs.findIndex(t => t.id === tabId); if (index === -1) return;
        this.currentTabIndex = index; const tab = this.tabs[index];
        this.addressInput.value = tab.url === 'about:blank' ? '' : tab.url;
        if (tab.url && tab.url !== 'about:blank') { this.loadUrl(tab.url); } else { this._showStartPage(); }
        this.updateTabsUI(); this.updateNavButtons();
    }
    closeTab(tabId) {
        const index = this.tabs.findIndex(t => t.id === tabId); if (index === -1) return;
        if (this.tabs.length === 1) { this.tabs[0].url = 'about:blank'; this.tabs[0].title = this.t('browser.new_tab', '新标签页'); this.tabs[0].history = []; this.tabs[0].historyIndex = -1; this.addressInput.value = ''; this._showStartPage(); this.updateTabsUI(); this.updateNavButtons(); return; }
        this.tabs.splice(index, 1);
        if (this.currentTabIndex >= this.tabs.length) { this.currentTabIndex = this.tabs.length - 1; }
        const tabElements = this.tabsContainer.querySelectorAll('.tab'); if (tabElements[index]) tabElements[index].remove();
        this.switchTab(this.tabs[this.currentTabIndex].id);
    }
    updateTabsUI() { const tabElements = this.tabsContainer.querySelectorAll('.tab'); tabElements.forEach((el, index) => { const tab = this.tabs[index]; if (index === this.currentTabIndex) { el.classList.add('active'); } else { el.classList.remove('active'); } el.querySelector('.tab-title').textContent = tab.title; }); }
    openNewTab() { this.addNewTab('about:blank', this.t('browser.new_tab', '新标签页')); this.addressInput.value = ''; this.addressInput.focus(); }
    _searchEngine() {
        const engines = {
            bing: 'https://www.bing.com/search?q=',
            google: 'https://www.google.com/search?q=',
            duckduckgo: 'https://duckduckgo.com/?q=',
            baidu: 'https://www.baidu.com/s?wd='
        };
        let cur = 'bing';
        try { cur = localStorage.getItem('webos-browser-search-engine') || 'bing'; } catch (e) {}
        return engines[cur] || engines.bing;
    }
    validateUrl(url) {
        if (!url || url.trim() === '') return null;
        let s = url.trim();
        if (/^(https?:\/\/)/i.test(s)) return s;
        if (/^\/\//.test(s)) return 'https:' + s;
        // 本地开发地址（localhost / 127.0.0.1 / IPv6 本机）默认走 http
        if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$|\?)/i.test(s)) return 'http://' + s;
        // 域名（含端口、路径、查询串）
        if (/^[a-z0-9.-]+\.[a-z]{2,}(:\d+)?(\/.*|\?.*)?$/i.test(s)) return 'https://' + s;
        return this._searchEngine() + encodeURIComponent(s);
    }
    navigate() { const url = this.validateUrl(this.addressInput.value); if (!url) { this.statusText.textContent = this.t('browser.invalid_url', '请输入有效的网址'); return; } this.hideError(); this.navigateTo(url); }
    navigateTo(url) {
        this.statusText.textContent = this.t('browser.loading', '正在加载...');
        const currentTab = this.tabs[this.currentTabIndex];
        if (currentTab.historyIndex < currentTab.history.length - 1) { currentTab.history = currentTab.history.slice(0, currentTab.historyIndex + 1); }
        currentTab.history.push(url); currentTab.historyIndex = currentTab.history.length - 1; currentTab.url = url; this.addressInput.value = url;
        try { const u = new URL(url); currentTab.title = u.hostname.replace(/^www\./, ''); } catch { currentTab.title = url; }
        this.updateTabsUI(); this.loadUrl(url); this.updateNavButtons();
    }
    async loadUrl(url) {
        if (this._loadCheckTimeout) { clearTimeout(this._loadCheckTimeout); this._loadCheckTimeout = null; }
        this.hideError(); this.statusText.textContent = this.t('browser.loading', '正在加载...'); this.lastUrl = url;
        this.browserFrame.removeAttribute('srcdoc');
        this._progressStart();
        let useProxy = false;
        if (this.proxyMode && this._isProxyable(url)) { useProxy = await this._ensureProxy(); }
        if (useProxy) {
            // 先探一下代理能不能抓到：超时 / >=400（反爬风控、404 等）一律自动回退
            const status = await this._probeProxyStatus(url);
            if (!status || status >= 400) { useProxy = false; this._proxyFailedFor = url; }
        }
        if (useProxy) {
            this._renderMode = 'proxy';
            this._needFallbackHint = false;
            // 代理页面不给 allow-same-origin：它现在和 OS 同源，一旦放开，
            // 页面脚本就能顺着 parent 摸到 localStorage（AI 助手的 API Key 等）。
            // 沙箱隔离后父页面拿不到 contentDocument，改由服务端注入的桥接脚本
            // 用 postMessage 上报「开新标签 / 跳转 / 标题」。
            this.browserFrame.setAttribute('sandbox', 'allow-forms allow-scripts');
            this.browserFrame.src = this._proxyUrl(url);
        } else if (this.proxyMode && this._isProxyable(url) && await this._loadViaClientProxy(url)) {
            // 服务器代理不可用（如纯静态托管 GitHub Pages）：用公共 CORS 代理
            // 抓回 HTML 后在前端补 <base> / 沙箱垫片 / 桥接脚本，再以 srcdoc 渲染
            this._renderMode = 'clientproxy';
            this._needFallbackHint = false;
        } else {
            if (this._isProxyable(url)) {
                this._renderMode = 'direct';
                this._needFallbackHint = this.proxyMode;
            } else {
                this._renderMode = 'local';
                this._needFallbackHint = false;
            }
            this.browserFrame.setAttribute('sandbox', 'allow-forms allow-scripts allow-same-origin');
            this.browserFrame.src = url;
        }
    }
    /** 强制经代理（服务器代理 → 客户端代理）重新加载当前页，用于直连被 XFO 拦截后的手动回退 */
    async _forceProxyLoad(url) {
        this._progressStart();
        this.statusText.textContent = this.t('browser.loading', '正在加载...');
        const ok = (await this._ensureProxy())
            && ((await this._probeProxyStatus(url)) || 0) < 400;
        if (ok) {
            this._renderMode = 'proxy';
            this.browserFrame.setAttribute('sandbox', 'allow-forms allow-scripts');
            this.browserFrame.removeAttribute('srcdoc');
            this.browserFrame.src = this._proxyUrl(url);
            return;
        }
        if (await this._loadViaClientProxy(url)) { this._renderMode = 'clientproxy'; return; }
        this.showError(this.t('browser.security_policy_message', '该网站设置了安全策略，且当前没有可用的代理服务。'), url);
        this._progressDone();
    }
    /* ── 顶部加载进度条 ── */
    _progressStart() {
        if (!this.loadProgressEl || !this.loadProgressFill) return;
        clearTimeout(this._progressTimer);
        this.loadProgressEl.classList.remove('done');
        this.loadProgressEl.classList.add('active');
        this.loadProgressFill.style.transition = 'none';
        this.loadProgressFill.style.width = '4%';
        requestAnimationFrame(() => {
            this.loadProgressFill.style.transition = '';
            this.loadProgressFill.style.width = '30%';
            this._progressTimer = setTimeout(() => { this.loadProgressFill.style.width = '65%'; }, 600);
            this._progressTimer = setTimeout(() => { this.loadProgressFill.style.width = '85%'; }, 2500);
        });
    }
    _progressDone() {
        if (!this.loadProgressEl || !this.loadProgressFill) return;
        clearTimeout(this._progressTimer);
        this.loadProgressFill.style.width = '100%';
        this.loadProgressEl.classList.add('done');
        this._progressTimer = setTimeout(() => { this.loadProgressEl.classList.remove('active', 'done'); this.loadProgressFill.style.width = '0%'; }, 500);
    }
    /* ── 客户端代理回退（纯静态托管 / 服务器代理不可用时） ── */
    static get CLIENT_PROXY_ENDPOINTS() {
        return [
            u => ({ url: 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u) }),
            u => ({ url: 'https://api.allorigins.win/get?url=' + encodeURIComponent(u), jsonPath: 'contents' }),
            u => ({ url: 'https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(u) }),
            u => ({ url: 'https://test.cors.workers.dev/?' + u })
        ];
    }
    async _loadViaClientProxy(url) {
        for (const ep of Browser.CLIENT_PROXY_ENDPOINTS) {
            const spec = ep(url);
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 20000);
            try {
                const resp = await fetch(spec.url, { signal: ctrl.signal, cache: 'no-store' });
                if (!resp.ok) continue;
                let body = await resp.text();
                if (spec.jsonPath) {
                    try { body = String((JSON.parse(body) || {})[spec.jsonPath] || ''); } catch (e) { continue; }
                    if (!body) continue;
                }
                const ct = resp.headers.get('content-type') || '';
                if (/html|text\/plain|json/i.test(ct) || /^\s*<(!doctype|html)/i.test(body)) {
                    this.browserFrame.setAttribute('sandbox', 'allow-forms allow-scripts');
                    this.browserFrame.removeAttribute('src');
                    this.browserFrame.srcdoc = Browser.rewriteProxiedHtml(body, url);
                } else {
                    // 非文本资源：直接把代理地址交给 iframe
                    this.browserFrame.setAttribute('sandbox', 'allow-forms allow-scripts allow-same-origin');
                    this.browserFrame.removeAttribute('srcdoc');
                    this.browserFrame.src = spec.url;
                }
                return true;
            } catch (e) { /* 换下一个端点 */ }
            finally { clearTimeout(timer); }
        }
        return false;
    }
    /**
     * 前端版代理改写：注入 <base>、统一 charset、沙箱兼容垫片与桥接脚本。
     * 与 server.py 注入的内容保持一致（垫片让被沙箱禁用的 localStorage /
     * cookie / IndexedDB / ServiceWorker 退化为内存实现，避免页面脚本崩溃）。
     */
    static rewriteProxiedHtml(html, baseUrl) {
        const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const baseTag = '<base href="' + esc(baseUrl) + '">';
        html = html.replace(/<meta\b[^>]*http-equiv\s*=\s*["']?content-security-policy[^>]*>/gi, '');
        const head = baseTag + Browser.SANDBOX_SHIMS + Browser.BRIDGE_SCRIPT;
        if (/<head\b[^>]*>/i.test(html)) return html.replace(/<head\b[^>]*>/i, m => m + head);
        if (/<html\b[^>]*>/i.test(html)) return html.replace(/<html\b[^>]*>/i, m => m + '<head>' + head + '</head>');
        return head + html;
    }
    goBack() { const currentTab = this.tabs[this.currentTabIndex]; if (currentTab.historyIndex > 0) { currentTab.historyIndex--; const url = currentTab.history[currentTab.historyIndex]; currentTab.url = url; this.addressInput.value = url; this.loadUrl(url); this.updateNavButtons(); } }
    goForward() { const currentTab = this.tabs[this.currentTabIndex]; if (currentTab.historyIndex < currentTab.history.length - 1) { currentTab.historyIndex++; const url = currentTab.history[currentTab.historyIndex]; currentTab.url = url; this.addressInput.value = url; this.loadUrl(url); this.updateNavButtons(); } }
    refresh() { const currentTab = this.tabs[this.currentTabIndex]; if (currentTab.history.length > 0) { const url = currentTab.history[currentTab.historyIndex]; this.loadUrl(url); } }
    onPageLoad() {
        const currentTab = this.tabs[this.currentTabIndex]; const url = currentTab ? currentTab.url : null;
        if (this._loadCheckTimeout) { clearTimeout(this._loadCheckTimeout); }
        this._progressDone();
        this._injectLinkInterceptor();
        let pageTitle = null;
        try { if (this.browserFrame.contentDocument && this.browserFrame.contentDocument.title) { pageTitle = this.browserFrame.contentDocument.title; currentTab.title = pageTitle; this.updateTabsUI(); } } catch (e) { pageTitle = null; }
        this._addToHistory(url, pageTitle);
        this._loadCheckTimeout = setTimeout(() => {
            if (this.lastUrl !== url) return;
            let blocked = false;
            try { const doc = this.browserFrame.contentDocument; if (doc && (!doc.body || doc.body.innerHTML.trim() === '')) { blocked = true; } } catch (e) { blocked = false; }
            if (blocked && url && url !== 'about:blank') { this.showError(this.t('browser.security_policy_message', '该网站设置了安全策略（X-Frame-Options / CSP frame-ancestors），禁止在嵌入式浏览器中显示。'), url); this.statusText.textContent = this.t('browser.load_failed', '加载失败'); }
            else { this.hideError(); this.statusText.textContent = this._modeHint(); }
            this.updateNavButtons();
        }, 2500);
        this.statusText.textContent = this.t('browser.loading', '正在加载...');
    }
    /**
     * 在可访问的页面（about:blank / srcdoc / 同源）里注入链接拦截，
     * 把「新窗口打开」改成「内部浏览器新标签打开」。
     * 跨域页面受同源策略限制无法注入，此时由 iframe 沙箱去掉 allow-popups 兜底：
     * 页面再也无法弹出真实浏览器窗口（该链接会被浏览器直接拦截）。
     */
    _injectLinkInterceptor() {
        try {
            const win = this.browserFrame.contentWindow;
            const doc = this.browserFrame.contentDocument;
            if (!win || !doc) return;
            if (doc.__webosLinkHooked) return;   // 每个新文档都是新对象，天然只注入一次
            doc.__webosLinkHooked = true;
            const self = this;
            const absolutize = (href) => { try { return new URL(href, doc.baseURI).href; } catch (_) { return null; } };
            const skippable = (href) => !href || /^\s*(javascript|data|mailto|tel|sms|#)/i.test(href);
            const openInternal = (href) => { const abs = absolutize(href); if (abs) self.openNewTabWithUrl(abs); };
            const anchorFrom = (node) => (node && node.closest) ? node.closest('a[href]') : null;

            // 1) window.open(...)
            const origOpen = typeof win.open === 'function' ? win.open.bind(win) : null;
            win.open = function (url, target, features) {
                if (url && typeof url === 'string' && (target === '_blank' || !target)) { openInternal(url); return null; }
                return origOpen ? origOpen(url, target, features) : null;
            };

            // 2) <a> 左键点击：target=_blank 或 Ctrl/Cmd/Shift+点击 → 内部新标签
            doc.addEventListener('click', function (e) {
                if (e.defaultPrevented || e.button !== 0) return;
                const a = anchorFrom(e.target);
                if (!a) return;
                const href = a.getAttribute('href');
                if (skippable(href)) return;
                const target = (a.getAttribute('target') || '').toLowerCase();
                if (target === '_blank' || e.ctrlKey || e.metaKey || e.shiftKey) {
                    e.preventDefault(); e.stopPropagation();
                    openInternal(href);
                } else if (self._renderMode === 'proxy') {
                    // 代理渲染下普通跳转也要绕回代理：否则浏览器会直接去抓原站，
                    // 页面重新变回跨域文档，拦截器就又失效了。
                    if (a.hasAttribute('download')) return;
                    if (target && target !== '_self') return;
                    const abs = absolutize(href);
                    if (!abs) return;
                    e.preventDefault(); e.stopPropagation();
                    self.navigateTo(abs);
                } else {
                    const abs = absolutize(href);   // 普通跳转留在当前标签，仅同步地址栏
                    if (abs) self.addressInput.value = abs;
                }
            }, true);

            // 3) 中键点击
            doc.addEventListener('auxclick', function (e) {
                if (e.button !== 1) return;
                const a = anchorFrom(e.target);
                if (!a) return;
                const href = a.getAttribute('href');
                if (skippable(href)) return;
                e.preventDefault(); e.stopPropagation();
                openInternal(href);
            }, true);

            // 4) 表单提交：GET 参数必须一起带上，target=_blank 在内部新标签打开；
            //    代理渲染下的 GET 表单留在当前标签，避免跳出同源代理
            doc.addEventListener('submit', function (e) {
                const f = e.target;
                if (!f || !f.getAttribute) return;
                const method = (f.getAttribute('method') || 'get').toLowerCase();
                const t = (f.getAttribute('target') || '').toLowerCase();
                let url = f.action || location.href;
                if (method === 'get') {
                    try {
                        const parts = [];
                        new FormData(f).forEach((v, k) => parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(v))));
                        const qs = parts.join('&');
                        if (qs) url += (url.includes('?') ? '&' : '?') + qs;
                    } catch (_) {}
                }
                if (t === '_blank') {
                    e.preventDefault();
                    openInternal(url);
                } else if (self._renderMode === 'proxy' && method === 'get') {
                    e.preventDefault();
                    const abs = absolutize(url);
                    if (abs) self.navigateTo(abs);
                }
            }, true);
        } catch (e) { /* 跨域页面无法注入，由沙箱兜底 */ }
    }
    showError(message, url) { this.errorMessage.textContent = message; this.openExternalBtn.dataset.url = url || ''; this.iframeError.classList.add('show'); this.statusText.textContent = this.t('browser.load_failed', '加载失败'); }    hideError() { this.iframeError.classList.remove('show'); }
    updateNavButtons() { const currentTab = this.tabs[this.currentTabIndex]; this.backBtn.disabled = !currentTab || currentTab.historyIndex <= 0; this.forwardBtn.disabled = !currentTab || currentTab.historyIndex >= currentTab.history.length - 1; }

    /* ── 客户端代理注入脚本：沙箱兼容垫片 + 桥接脚本（与 server.py 保持一致） ── */
    static get SANDBOX_SHIMS() {
        return `<script>
(function () {
    function memStore() {
        var d = Object.create(null);
        return { getItem: function (k) { k = String(k); return (k in d) ? d[k] : null; },
            setItem: function (k, v) { d[String(k)] = String(v); }, removeItem: function (k) { delete d[String(k)]; },
            clear: function () { d = Object.create(null); },
            key: function (i) { var ks = Object.keys(d); return i < ks.length ? ks[i] : null; },
            get length() { return Object.keys(d).length; } };
    }
    function tryDefine(obj, prop, v) { try { Object.defineProperty(obj, prop, { configurable: true, get: function () { return v; } }); } catch (e) {} }
    try { window.localStorage.getItem('__wos_probe__'); } catch (e) {
        var ls = memStore(), ss = memStore();
        tryDefine(window, 'localStorage', ls); tryDefine(window, 'sessionStorage', ss);
    }
    try { document.cookie; } catch (e) {
        var jar = Object.create(null);
        try { Object.defineProperty(document, 'cookie', { configurable: true,
            get: function () { return Object.keys(jar).map(function (k) { return k + '=' + jar[k]; }).join('; '); },
            set: function (v) { var m = String(v).split(';')[0].split('='); if (m.length >= 2) jar[m[0].trim()] = m.slice(1).join('=').trim(); } }); } catch (e2) {}
    }
    try { !!navigator.serviceWorker; } catch (e) {}
    if (!('serviceWorker' in navigator)) {
        try { Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { register: function () { return Promise.reject(new Error('sandbox')); }, getRegistration: function () { return Promise.resolve(undefined); }, getRegistrations: function () { return Promise.resolve([]); }, addEventListener: function () {} } }); } catch (e) {}
    }
    if (!window.caches) { tryDefine(window, 'caches', { open: function () { return Promise.resolve({ match: function () { return Promise.resolve(undefined); }, put: function () { return Promise.resolve(); } }); }, match: function () { return Promise.resolve(undefined); } }); }
})();
<\/script>`;
    }
    static get BRIDGE_SCRIPT() {
        return `<script>
(function () {
    var P = window.parent;
    if (!P || P === window) return;
    function abs(h) { try { return new URL(h, document.baseURI).href; } catch (e) { return null; } }
    function skip(h) { return !h || /^\\s*(javascript|data|mailto|tel|sms|#)/i.test(h); }
    function send(t, u) { try { P.postMessage({ __webosBrowser: t, url: u }, '*'); } catch (e) {} }
    function open(h) { var u = abs(h); if (u) send('open-tab', u); }
    function anchor(n) { return n && n.closest ? n.closest('a[href], area[href]') : null; }
    function samePageHash(u) {
        try { var cur = new URL(location.href), next = new URL(u);
            return next.hash && cur.origin === next.origin && cur.pathname === next.pathname && cur.search === next.search && cur.hash !== next.hash;
        } catch (e) { return false; }
    }
    var orig = window.open;
    window.open = function (u, t) { if (u && typeof u === 'string' && (t === '_blank' || !t)) { open(u); return null; } return orig.apply(window, arguments); };
    document.addEventListener('click', function (e) {
        if (e.defaultPrevented || e.button !== 0) return;
        var a = anchor(e.target); if (!a) return;
        var h = a.getAttribute('href'); if (skip(h)) return;
        var t = (a.getAttribute('target') || '').toLowerCase();
        if (t === '_blank' || t === '_new' || e.ctrlKey || e.metaKey || e.shiftKey) { e.preventDefault(); e.stopPropagation(); open(h); }
        else if (!t || t === '_self') {
            if (a.hasAttribute('download')) return;
            var u = abs(h); if (!u || samePageHash(u)) return;
            e.preventDefault(); e.stopPropagation(); send('navigate', u);
        }
    }, true);
    document.addEventListener('submit', function (e) {
        var f = e.target; if (!f || !f.getAttribute) return;
        var action = f.action || location.href;
        var method = (f.getAttribute('method') || 'get').toLowerCase();
        if (method !== 'get') return;
        var parts = [];
        try { new FormData(f).forEach(function (v, k) { parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(v))); }); } catch (err) {}
        var qs = parts.join('&');
        var url = action + (qs ? (action.indexOf('?') === -1 ? '?' : '&') + qs : '');
        e.preventDefault(); send('navigate', abs(url) || url);
    }, true);
    function meta() { try { P.postMessage({ __webosBrowser: 'meta', title: document.title, url: document.baseURI }, '*'); } catch (e) {} }
    if (document.readyState === 'complete') meta();
    else { window.addEventListener('DOMContentLoaded', meta); window.addEventListener('load', meta); }
})();
<\/script>`;
    }
}
document.addEventListener('click', () => { document.querySelectorAll('.bookmark-folder-dropdown').forEach(d => d.style.display = 'none'); });
document.addEventListener('DOMContentLoaded', () => { window.browserApp = new Browser(); });