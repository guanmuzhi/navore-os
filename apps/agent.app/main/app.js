function cleanHeaderString(str){return str.replace(/[\u00A0\u2000-\u200F\u3000] /g,'').trim();}
function trunc(str,len=26){if(str.length<=len)return str;return str.slice(0,len)+'…';}
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
let md={render:t=>t,renderInline:t=>t};
function initMarkdown(){try{md=window.markdownit({html:false,linkify:true,typographer:true});}catch(e){md={render:t=>t,renderInline:t=>t};}}
initMarkdown();window.addEventListener('load',initMarkdown);
const Dlg=(window.parent&&window.parent.Dialogs)?window.parent.Dialogs:null;
const CFG_KEY="chat_app_config";const CONVS_KEY="chat_conversations";const FOLDER_KEY="chat_folders";
const _memStore={};
const safeStorage={getItem(k){try{return window.localStorage.getItem(k);}catch(e){return(k in _memStore)?_memStore[k]:null;}},setItem(k,v){try{window.localStorage.setItem(k,v);}catch(e){_memStore[k]=v;}},removeItem(k){try{window.localStorage.removeItem(k);}catch(e){delete _memStore[k];}}};
let conversations=[];let folders=[];let currentConvId=null;let pendingAttachments=[];let abortController=null;let isBusy=false;let selectedFolderId=null;let pendingUploadType=null;
// VFS 存储：对话/文件夹/配置保存到 localStorage 的 appinfo 目录（/user/<用户名>/appinfo/agent.app/），与浏览器应用一致；父窗口不可访问时回退到本地键
function parentFS(){try{return(window.parent&&window.parent.StorageService)?window.parent.StorageService.getInstance():null;}catch(e){return null;}}
function parentVFS(){try{const bm=window.parent&&window.parent._bootManager;if(bm&&bm.terminal&&bm.terminal.fs&&typeof bm.terminal.fs.getNodeByAbsPath==='function')return bm.terminal.fs;}catch(e){}try{const dm=window.parent&&window.parent._bootManager&&window.parent._bootManager.desktopManager;return(dm&&dm.fs)?dm.fs:null;}catch(e){return null;}}
function parentUsername(){try{const UM=(window.parent&&window.parent.UserManager)?window.parent.UserManager.getInstance():null;const u=UM?UM.getCurrentUser():null;return(u&&u.username)?u.username:'public';}catch(e){return'public';}}
function appDir(){return'/user/'+parentUsername()+'/appinfo/agent.app';}
function flatKeyFor(k){return k==='config'?CFG_KEY:k==='conversations'?CONVS_KEY:FOLDER_KEY;}
function loadData(k,def){const fs=parentFS();const path=appDir()+'/'+k+'.json';if(fs){try{fs.createPath(appDir());const v=fs.loadJSON(path);if(v!==null&&v!==undefined)return v;}catch(e){}}
    try{const s=safeStorage.getItem(flatKeyFor(k));if(s){const v=JSON.parse(s);const fs2=parentFS();if(fs2){try{fs2.createPath(appDir());fs2.saveJSON(path,v);}catch(e){}}return v;}}catch(e){}
    return def;}
function saveData(k,v){const fs=parentFS();if(fs){try{fs.createPath(appDir());fs.saveJSON(appDir()+'/'+k+'.json',v);return;}catch(e){}}try{safeStorage.setItem(flatKeyFor(k),JSON.stringify(v));}catch(e){}}
let languagePack={strings:{}};let currentLang=localStorage.getItem('webos-language')||'cmn';
async function loadLanguage(){const langFiles={cmn:'./language/agent_cmn.json',eng:'./language/agent_eng.json',jpn:'./language/agent_jpn.json'};try{const res=await fetch(langFiles[currentLang]||langFiles.cmn);languagePack=await res.json();localStorage.setItem('webos-language',currentLang);}catch(e){languagePack={strings:{}};}}
function t(key,fallback){const s=languagePack.strings||{};return s[key]!==undefined?s[key]:(fallback||key);}
function fmt(key,vars){let s=t(key);if(vars){for(const k in vars){s=s.split('{'+k+'}').join(String(vars[k]));}}return s;}
function applyLanguage(){const strings=languagePack.strings||{};document.querySelectorAll('[data-i18n]').forEach(el=>{const key=el.getAttribute('data-i18n');if(strings[key]!==undefined){if(el.classList&&el.classList.contains('media-btn')){const emojis={file:'<img src="../../icons/file.svg" alt="" style="width:18px;height:18px;vertical-align:middle;filter:var(--icon-filter)">',image:'<img src="../../icons/image.svg" alt="" style="width:18px;height:18px;vertical-align:middle;filter:var(--icon-filter)">',video:'<img src="../../icons/type-video.svg" alt="" style="width:18px;height:18px;vertical-align:middle;filter:var(--icon-filter)">'};el.innerHTML=(emojis[el.dataset.type]||'')+' '+strings[key];}else{el.textContent=strings[key];}}});document.querySelectorAll('[data-i18n-placeholder]').forEach(el=>{const key=el.getAttribute('data-i18n-placeholder');if(strings[key]!==undefined)el.placeholder=strings[key];});document.querySelectorAll('[data-i18n-title]').forEach(el=>{const key=el.getAttribute('data-i18n-title');if(strings[key]!==undefined)el.title=strings[key];});updateNewChatBtn();if(strings['app.agent'])document.title=strings['app.agent'];}
window.addEventListener('language-changed',(e)=>{currentLang=(e&&e.detail&&e.detail.lang)||localStorage.getItem('webos-language')||'cmn';loadLanguage().then(()=>{applyLanguage();updateTopBar();renderConvList();});});
const $=s=>document.querySelector(s);
const localModeToggle=$("#localModeToggle");const localModelStatus=$("#localModelStatus");const localModelBtn=$("#localModelBtn");
const localModelSelect=$("#localModelSelect");const uploadModelBtn=$("#uploadModelBtn");const modelUploadInput=$("#modelUploadInput");const uploadModelStatus=$("#uploadModelStatus");
const workspacePath=$("#workspacePath");const ctxBtn=$("#ctxBtn");const compressBtn=$("#compressBtn");const retryBtn=$("#retryBtn");const exportBtn=$("#exportBtn");
const menuBtn=$('#menuBtn');const settingBtn=$('#settingBtn');
const drawerOverlay=$('#drawerOverlay');const drawerClose=$('#drawerClose');const convListEl=$('#convList');const newChatBtn=$('#newChatBtn');const newFolderBtn=$('#newFolderBtn');
const settingModal=$('#settingModal');const modalClose=$('#modalClose');const saveSettingBtn=$('#saveSetting');
const configSelect=$('#configSelect');const addConfigBtn=$('#addConfigBtn');const copyConfigBtn=$('#copyConfigBtn');const renameConfigBtn=$('#renameConfigBtn');const delConfigBtn=$('#delConfigBtn');
const baseUrlInput=$('#baseUrl');const apiKeyInput=$('#apiKey');const modelIdInput=$('#modelId');const tempInput=$('#temp');const maxCtxLenInput=$('#maxCtxLen');const streamToggle=$('#streamToggle');const optFile=$('#optFile');const optImage=$('#optImage');const optVideo=$('#optVideo');
const toolCallingEnabled=$('#toolCallingEnabled');const maxToolRoundsInput=$('#maxToolRounds');const autoExecuteTools=$('#autoExecuteTools');
const webSearchEnabled=$('#webSearchEnabled');const configNoteInput=$('#configNote');const systemPromptInput=$('#systemPrompt');const customSearchApiInput=$('#customSearchApi');const searxTimeoutInput=$('#searxTimeout');
const toolResultModal=$('#toolResultModal');const toolResultClose=$('#toolResultClose');const toolResultName=$('#toolResultName');const toolResultArgs=$('#toolResultArgs');const toolResultInput=$('#toolResultInput');const toolResultSubmit=$('#toolResultSubmit');
let toolResultCancel=null;
const chatBox=$('#chatContainer');const userInput=$('#userInput');const sendBtn=$('#sendBtn');
const mediaBar=$('#mediaBar');const mediaBtns=[...mediaBar.querySelectorAll('.media-btn')];const attachListEl=$('#attachList');
function makeEmptyConfig(id,name){return{id,name,baseUrl:'',apiKey:'',model:'',temp:0.7,maxCtx:5,stream:true,media:{file:false,image:false,video:false},toolCallingEnabled:true,maxToolRounds:5,autoExecuteTools:true,tools:[],note:'',systemPrompt:'',localMode:false,localModel:'builtin',workspace:''};}
// 常见 OpenAI 兼容服务预设：降低首次配置门槛，填入 Base-URL 与模型 ID（不覆盖已有 API Key）
const MODEL_PRESETS=[
    {id:'deepseek',name:'DeepSeek',baseUrl:'https://api.deepseek.com/v1/chat/completions',model:'deepseek-chat'},
    {id:'qwen',name:'通义千问 DashScope',baseUrl:'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',model:'qwen-plus'},
    {id:'moonshot',name:'Moonshot Kimi',baseUrl:'https://api.moonshot.cn/v1/chat/completions',model:'moonshot-v1-8k'},
    {id:'glm',name:'智谱 GLM',baseUrl:'https://open.bigmodel.cn/api/paas/v4/chat/completions',model:'glm-4-flash'},
    {id:'openrouter',name:'OpenRouter',baseUrl:'https://openrouter.ai/api/v1/chat/completions',model:'openai/gpt-4o-mini'},
    {id:'openai',name:'OpenAI',baseUrl:'https://api.openai.com/v1/chat/completions',model:'gpt-4o-mini'},
    {id:'ollama',name:'本地 Ollama',baseUrl:'http://localhost:11434/v1/chat/completions',model:'qwen2.5:7b',apiKey:'ollama'}
];
const DEFAULT_PROMPT_TOOL_SUFFIX='\n\n你具备调用工具（函数）的能力。'+
'当需要执行命令、操作文件或查询系统信息时，请调用 run_terminal_command 工具。'+
'命令通过父窗口的终端事件派发执行，命令语法请以 help 命令的输出为准。'+
'工具返回的是命令的标准输出和错误文本，请根据真实输出进行分析，不要臆测结果。'+
'你可以进行多轮推理与多次工具调用：分析上一次的结果后，可以再次调用工具继续排查或验证，直到获得充分信息后再给出最终答案。'+
'回答时基于工具返回的真实数据作答，必要时说明你执行的命令与结论。'+
'还可直接调用 vfs_list 查看目录、vfs_read 读取 WebOS 虚拟文件系统中的文件内容（路径以 / 开头，如 /user/public/）。';
const DEFAULT_BASE_PROMPT='你是一个运行在 WebOS 系统中的 AI 助手。请根据用户需求给出准确、有帮助的回答。';
function buildDefaultSystemPrompt(toolCallingEnabled){return DEFAULT_BASE_PROMPT+(toolCallingEnabled?DEFAULT_PROMPT_TOOL_SUFFIX:'');}
function getEffectiveSystemPrompt(activeCfg){if(activeCfg&&typeof activeCfg.systemPrompt==='string'&&activeCfg.systemPrompt.trim()){return activeCfg.systemPrompt;}return buildDefaultSystemPrompt(!!(activeCfg&&activeCfg.toolCallingEnabled));}
const toolHandlers={
get_weather:async(args)=>{const city=args.city||'北京';try{const geoRes=await fetch('https://geocoding-api.open-meteo.com/v1/search?name='+encodeURIComponent(city)+'&count=1&language=zh');const geo=await geoRes.json();if(!geo.results||!geo.results.length)return JSON.stringify({error:t('city_not_found_prefix')+city});const g=geo.results[0];const wRes=await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${g.latitude}&longitude=${g.longitude}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code`);const w=await wRes.json();const c=w.current;return JSON.stringify({city:g.name,country:g.country,temperature_c:c.temperature_2m,humidity:c.relative_humidity_2m,wind_kmh:c.wind_speed_10m,weather_code:c.weather_code});}catch(e){return JSON.stringify({error:t('weather_query_failed_prefix')+e.message});}},
get_current_time:async()=>new Date().toLocaleString('zh-CN'),
web_search:async(args)=>{const query=args.query;if(!query||!String(query).trim())return t('missing_search_keyword');const full=loadConfig();const ws=full.webSearch||{};const max=Number(ws.maxResults)||3;const timeout=Number(ws.timeout)||25000;const apiUrl=(ws.customSearchApi||'').trim();if(!apiUrl)return t('search_api_not_configured');try{const cRes=await runCustomSearch(query,max,apiUrl,timeout);if(cRes&&cRes.length){const top=cRes.slice(0,3);const lines=top.map(r=>`- [${r.title||t('no_title')}](${r.url||'#'})\n  ${(r.content||'').trim().slice(0,140)}`).join('\n\n');return fmt('web_search_results_summary',{found:cRes.length,query,top:top.length})+'\n\n'+lines;}return fmt('no_search_results',{query});}catch(e){return t('search_failed_prefix')+(e&&e.message?e.message:t('unknown_error'));}},
run_terminal_command:async(args)=>{const command=args.command||args.cmd||'';if(!command.trim())return t('missing_command_param');try{const _full0=loadConfig();const _ws=(getActiveConfig(_full0).workspace||'').trim();const finalCmd=(_ws&&!/^cd\b/.test(command))?('cd '+_ws+' && '+command):command;return await new Promise((resolve)=>{const callbackId='tc_'+Date.now()+'_'+Math.random().toString(36).slice(2,8);const handler=(e)=>{if(e.detail&&e.detail.callbackId===callbackId){window.removeEventListener('terminal-command-result',handler);resolve(e.detail.output||t('no_output'));}};window.addEventListener('terminal-command-result',handler);try{window.parent.document.dispatchEvent(new CustomEvent('run-terminal-command',{detail:{command:finalCmd,callbackId,target:window}}));}catch(e){resolve(t('terminal_connect_failed_prefix')+e.message);}setTimeout(()=>{window.removeEventListener('terminal-command-result',handler);resolve(t('terminal_timeout'));},30000);});}catch(e){return t('terminal_exec_failed_prefix')+e.message;}},
vfs_list:async(args)=>{const p=String(args.path||'/').trim()||'/';try{const fs=parentVFS();if(!fs)return JSON.stringify({error:'VFS unavailable'});const node=fs.getNodeByAbsPath(p);if(!node)return JSON.stringify({error:'path not found',path:p});if(node.type!=='folder')return JSON.stringify({error:'not a folder',path:p});return JSON.stringify({path:p,items:(node.children||[]).map(c=>({name:c.name,type:c.type,size:c.type==='file'?String(c.content==null?'':c.content).length:undefined}))});}catch(e){return JSON.stringify({error:String(e.message||e)});}},
vfs_read:async(args)=>{const p=String(args.path||'').trim();if(!p)return JSON.stringify({error:'missing path'});try{const fs=parentVFS();if(!fs)return JSON.stringify({error:'VFS unavailable'});const node=fs.getNodeByAbsPath(p);if(!node)return JSON.stringify({error:'path not found',path:p});if(node.type!=='file')return JSON.stringify({error:'not a file',path:p});const content=String(node.content==null?'':node.content);return content.length>20000?content.slice(0,20000)+'\n...[truncated]':content;}catch(e){return JSON.stringify({error:String(e.message||e)});}}
};
async function runCustomSearch(query,max,apiUrl,timeout){const url=apiUrl.trim();if(!url)throw new Error(t('search_api_not_configured'));const ctrl=new AbortController();const t=setTimeout(()=>ctrl.abort(),timeout||15000);try{const resp=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query:String(query),max_results:Number(max)||5}),signal:ctrl.signal});if(!resp.ok)throw new Error('HTTP '+resp.status);const data=await resp.json();const results=Array.isArray(data&&data.data&&data.data.results)?data.data.results:[];return results.map(item=>({title:item.title||'',url:item.url||'',content:item.snippet||item.content||''}));}finally{clearTimeout(t);}}
function loadConfig(){const raw=loadData('config',null);const defaultWebSearch={enabled:true,customSearchApi:'',timeout:25000,maxResults:3};const defaultCfg={activeConfigId:'cfg_local',configs:[makeEmptyConfig('cfg_local',t('new_config_name'))],webSearch:defaultWebSearch};if(!raw)return defaultCfg;try{const parsed=typeof raw==='string'?JSON.parse(raw):raw;let cfg;if(!Array.isArray(parsed.configs)){const legacy={id:'cfg_legacy',name:t('legacy_config_name'),baseUrl:parsed.baseUrl||'',apiKey:parsed.apiKey||'',model:parsed.model||'',temp:Number(parsed.temp??0.7),maxCtx:Number(parsed.maxCtx??3),stream:parsed.stream!==false,media:{file:false,image:false,video:false,...(parsed.media||{})},toolCallingEnabled:!!parsed.toolCallingEnabled,maxToolRounds:Number(parsed.maxToolRounds||5),autoExecuteTools:parsed.autoExecuteTools!==false,tools:Array.isArray(parsed.tools)?parsed.tools:[]};cfg={activeConfigId:legacy.id,configs:[legacy],webSearch:{...defaultWebSearch,...(parsed.webSearch||{})}};}else{cfg={activeConfigId:parsed.activeConfigId||(parsed.configs[0]&&parsed.configs[0].id)||'cfg_local',configs:parsed.configs.filter(c=>!isDefaultConfig(c.id)),webSearch:{...defaultWebSearch,...(parsed.webSearch||{})}};}
if(cfg.configs.length===0){cfg.configs=[makeEmptyConfig('cfg_local',t('new_config_name'))];cfg.activeConfigId=cfg.configs[0].id;}
if(!cfg.configs.some(c=>c.id===cfg.activeConfigId)){cfg.activeConfigId=cfg.configs[0].id;}
cfg.configs=cfg.configs.map(c=>{const cc={...makeEmptyConfig(c.id,c.name),...c,media:{file:false,image:false,video:false,...(c.media||{})},tools:Array.isArray(c.tools)?c.tools:[]};if(typeof cc.systemPrompt!=='string')cc.systemPrompt='';cc.localMode=!!c.localMode;cc.localModel=typeof c.localModel==='string'?c.localModel:'builtin';cc.workspace=typeof c.workspace==='string'?c.workspace:'';return cc;});return cfg;}catch{return defaultCfg;}}
function saveConfig(cfg){saveData('config',cfg);}
function getActiveConfig(cfg){return cfg.configs.find(c=>c.id===cfg.activeConfigId)||cfg.configs[0];}
function loadConversations(){const v=loadData('conversations',[]);return Array.isArray(v)?v:[];}
function saveConversations(){saveData('conversations',conversations);}
function loadFolders(){const v=loadData('folders',[]);return Array.isArray(v)?v:[];}
function saveFolders(){saveData('folders',folders);}
async function createFolder(){const name=await Dlg.showPrompt(t("new_folder_name_prompt"),'');if(!name?.trim())return;const f={id:Date.now().toString(),name:name.trim(),collapsed:false};folders.push(f);saveFolders();renderConvList();}
function deleteFolder(fid){folders=folders.filter(f=>f.id!==fid);conversations.forEach(c=>{if(c.folderId===fid)c.folderId=null;});saveFolders();saveConversations();renderConvList();}
async function renameFolder(fid){const f=folders.find(x=>x.id===fid);if(!f)return;const newname=await Dlg.showPrompt(t("rename_folder_prompt"),f.name);if(newname?.trim()){f.name=newname.trim();saveFolders();renderConvList();}}
function toggleFolder(fid){const f=folders.find(x=>x.id===fid);if(f){f.collapsed=!f.collapsed;saveFolders();renderConvList();}}
function newConversation(fid){const id=Date.now().toString();const conv={id,title:t("new_conversation_title"),folderId:fid||null,history:[]};conversations.push(conv);saveConversations();switchConversation(id);renderConvList();updateTopBar();}
function switchConversation(cid){currentConvId=cid;const conv=conversations.find(x=>x.id===cid);if(!conv)return;pendingAttachments=[];renderAttachUI();renderChat(conv.history);updateTopBar();closeDrawer();}
function getCurrentConv(){return conversations.find(x=>x.id===currentConvId);}
function autoUpdateTitle(conv){const firstUser=conv.history.find(m=>m.role==="user");if(firstUser){if(Array.isArray(firstUser.content)){const txtPart=firstUser.content.find(p=>p.type==="text");conv.title=trunc(txtPart?.text||t("multimedia_message"),30);}else{conv.title=trunc(firstUser.content,30);}updateTopBar();}}
function deleteConversation(cid){conversations=conversations.filter(x=>x.id!==cid);saveConversations();if(currentConvId===cid){pendingAttachments=[];renderAttachUI();if(conversations.length>0){switchConversation(conversations[0].id);}else{currentConvId=null;chatBox.innerHTML="";updateTopBar();}}renderConvList();}
async function exportConversation(cid){const conv=conversations.find(x=>x.id===cid);if(!conv||conv.history.length===0){await Dlg.showAlert(t("no_conversation_content"));return;}const blob=new Blob([JSON.stringify(conv,null,2)],{type:"application/json"});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`chat_${conv.id}.json`;a.click();URL.revokeObjectURL(a.href);}
async function renameConversation(cid){const conv=conversations.find(x=>x.id===cid);if(!conv)return;const newName=await Dlg.showPrompt(t("rename_conversation_prompt"),conv.title);if(newName&&newName.trim()!==''){conv.title=newName.trim();saveConversations();renderConvList();if(currentConvId===cid)updateTopBar();}}
function renderConvList(){convListEl.innerHTML="";updateNewChatBtn();const rootConvs=conversations.filter(c=>!c.folderId);rootConvs.forEach(conv=>{convListEl.appendChild(buildConvDom(conv));});folders.forEach(folder=>{const wrap=document.createElement('div');wrap.className='folder-wrap';if(selectedFolderId===folder.id)wrap.classList.add('folder-selected');const head=document.createElement('div');head.className='folder-head';if(selectedFolderId===folder.id)head.classList.add('active');head.innerHTML=`<span class="folder-toggle" data-toggle="${folder.id}">${folder.collapsed?"▶":"▼"}</span><img class="folder-ic" src="../../icons/folder.svg" alt="folder" style="filter:var(--icon-filter)"><span class="folder-name">${escapeHtml(folder.name)}</span><div class="folder-actions"><button data-fact="rename" title="${t('rename')}"><img src="../../icons/edit.svg" alt="rename" style="filter:var(--icon-filter)"></button><button data-fact="del" title="${t('delete')}"><img src="../../icons/delete.svg" alt="delete" style="filter:var(--icon-filter)"></button></div>`;head.onclick=(e)=>{if(e.target.closest('.folder-actions'))return;if(e.target.closest('.folder-toggle')){toggleFolder(folder.id);return;}if(selectedFolderId===folder.id){selectedFolderId=null;}else{selectedFolderId=folder.id;}renderConvList();};head.querySelectorAll("button").forEach(btn=>{btn.onclick=(ev)=>{ev.stopPropagation();const act=btn.dataset.fact;if(act==="rename")renameFolder(folder.id);if(act==="del"){if(selectedFolderId===folder.id)selectedFolderId=null;deleteFolder(folder.id);}};});wrap.appendChild(head);if(!folder.collapsed){const childDiv=document.createElement("div");childDiv.className="folder-child";const inside=conversations.filter(c=>c.folderId===folder.id);inside.forEach(c=>childDiv.appendChild(buildConvDom(c)));wrap.appendChild(childDiv);}convListEl.appendChild(wrap);});}
function updateNewChatBtn(){const btn=document.getElementById('newChatBtn');if(!btn)return;if(selectedFolderId){const f=folders.find(x=>x.id===selectedFolderId);if(f){btn.querySelector('span').textContent=fmt('new_chat_to_folder',{name:f.name});return;}}btn.querySelector('span').textContent=t('new_chat');}
function buildConvDom(conv){const div=document.createElement('div');div.className="conv-item";div.innerHTML=`<img class="conv-file-ic" src="../../icons/file.svg" alt="conversation" style="filter:var(--icon-filter)"><span class="conv-title">${escapeHtml(conv.title)}</span><div class="conv-actions"><button data-act="rename" title="${t('rename')}"><img src="../../icons/edit.svg" alt="rename" style="filter:var(--icon-filter)"></button><button data-act="export" title="${t('export')}"><img src="../../icons/download.svg" alt="export" style="filter:var(--icon-filter)"></button><button data-act="del" title="${t('delete')}"><img src="../../icons/delete.svg" alt="delete" style="filter:var(--icon-filter)"></button></div>`;div.addEventListener('click',e=>{if(e.target.closest('.conv-actions'))return;switchConversation(conv.id);});div.querySelectorAll('button').forEach(btn=>{btn.onclick=(ev)=>{ev.stopPropagation();const act=btn.dataset.act;if(act==='del')deleteConversation(conv.id);if(act==='export')exportConversation(conv.id);if(act==='rename')renameConversation(conv.id);};});return div;}
const DEFAULT_CONFIG_IDS=['cfg_default','cfg_glm'];
function isDefaultConfig(id){return DEFAULT_CONFIG_IDS.includes(id);}
function renderConfigSelect(cfg){const activeId=cfg.activeConfigId;configSelect.innerHTML='';cfg.configs.forEach(c=>{const opt=document.createElement('option');opt.value=c.id;opt.textContent=c.name;if(c.id===activeId)opt.selected=true;configSelect.appendChild(opt);});}
function switchActiveConfig(newId){const full=loadConfig();saveFormToActiveConfig(full);full.activeConfigId=newId;saveConfig(full);const cfg=getActiveConfig(full);populateConfigForm(cfg);}
function saveFormToActiveConfig(fullCfg){const cfg=getActiveConfig(fullCfg);if(!cfg)return;cfg.localMode=!!(localModeToggle&&localModeToggle.checked);cfg.baseUrl=baseUrlInput.value.trim();cfg.apiKey=cleanHeaderString(apiKeyInput.value);cfg.model=modelIdInput.value.trim();cfg.temp=Number(tempInput.value);cfg.maxCtx=Number(maxCtxLenInput.value);cfg.stream=streamToggle.checked;cfg.media={file:optFile.checked,image:optImage.checked,video:optVideo.checked};cfg.toolCallingEnabled=toolCallingEnabled.checked;cfg.maxToolRounds=Number(maxToolRoundsInput.value)||5;cfg.autoExecuteTools=autoExecuteTools.checked;cfg.note=configNoteInput.value.trim();cfg.systemPrompt=systemPromptInput.value;cfg.localModel=localModelSelect?localModelSelect.value:'builtin';cfg.workspace=workspacePath?workspacePath.value.trim():'';}
function populateConfigForm(cfg){if(localModeToggle)localModeToggle.checked=!!cfg.localMode;updateLocalModeUI(!!cfg.localMode);baseUrlInput.value=cfg.baseUrl;apiKeyInput.value=cfg.apiKey;modelIdInput.value=cfg.model;tempInput.value=cfg.temp;maxCtxLenInput.value=cfg.maxCtx;streamToggle.checked=cfg.stream;optFile.checked=cfg.media.file;optImage.checked=cfg.media.image;optVideo.checked=cfg.media.video;toolCallingEnabled.checked=cfg.toolCallingEnabled;maxToolRoundsInput.value=cfg.maxToolRounds;autoExecuteTools.checked=cfg.autoExecuteTools;configNoteInput.value=cfg.note||'';systemPromptInput.value=cfg.systemPrompt||'';if(localModelSelect)localModelSelect.value=cfg.localModel||'builtin';if(workspacePath)workspacePath.value=cfg.workspace||'';refreshLocalModelOptions();systemPromptInput.placeholder=buildDefaultSystemPrompt(cfg.toolCallingEnabled).slice(0,200)+'…';[configNoteInput,baseUrlInput,apiKeyInput,modelIdInput,tempInput,maxCtxLenInput,systemPromptInput].forEach(el=>{el.readOnly=false;el.style.opacity='';});streamToggle.disabled=false;optFile.disabled=false;optImage.disabled=false;optVideo.disabled=false;toolCallingEnabled.disabled=false;autoExecuteTools.disabled=false;updateConfigActionButtons(cfg.id);}
function updateConfigActionButtons(id){copyConfigBtn.style.display='';renameConfigBtn.style.display='';delConfigBtn.style.display='';}
function updateTopBar(){const titleEl=document.getElementById('topConvTitle');const subEl=document.getElementById('topConfigSub');if(!titleEl||!subEl)return;const conv=getCurrentConv();const full=loadConfig();const cfg=getActiveConfig(full);titleEl.textContent=conv?conv.title:t('ai_chat');subEl.textContent=cfg?(cfg.localMode?'本地模型 · '+String(cfg.localModel||'builtin').replace('online:','').replace('upload:','上传:'):cfg.name):'';}
async function createNewConfig(){const full=loadConfig();const id='cfg_'+Date.now()+'_'+Math.floor(Math.random()*1000);const base=makeEmptyConfig(id,t('new_config_name'));const name=await Dlg.showPrompt(t('new_config_name_prompt'),base.name);if(!name?.trim())return;base.name=name.trim();full.configs.push(base);full.activeConfigId=id;saveConfig(full);renderConfigSelect(full);populateConfigForm(base);updateTopBar();}
function copyActiveConfig(){const full=loadConfig();const cur=getActiveConfig(full);if(!cur){return;}const id='cfg_'+Date.now();const copy=JSON.parse(JSON.stringify(cur));copy.id=id;copy.name=cur.name+' '+t('config_copy_suffix');copy.note='';full.configs.push(copy);full.activeConfigId=id;saveConfig(full);renderConfigSelect(full);populateConfigForm(copy);}
async function renameActiveConfig(){const full=loadConfig();const cur=getActiveConfig(full);if(!cur){return;}const name=await Dlg.showPrompt(t('rename_config_prompt'),cur.name);if(name&&name.trim()){cur.name=name.trim();saveConfig(full);renderConfigSelect(full);updateTopBar();}}
async function deleteActiveConfig(){const full=loadConfig();const idx=full.configs.findIndex(c=>c.id===full.activeConfigId);if(idx===-1)return;if(full.configs.length<=1){await Dlg.showAlert(t('keep_one_config'));return;}if(!(await Dlg.showConfirm(fmt('confirm_delete_config',{name:full.configs[idx].name}))))return;full.configs.splice(idx,1);full.activeConfigId=full.configs[Math.min(idx,full.configs.length-1)].id;saveConfig(full);const cfg=getActiveConfig(full);renderConfigSelect(full);populateConfigForm(cfg);}
function askUserToolResult(name,args){return new Promise(resolve=>{toolResultName.textContent=name;toolResultArgs.textContent=JSON.stringify(args,null,2);toolResultInput.value='';toolResultModal.style.display="flex";const cleanup=()=>{toolResultSubmit.onclick=null;toolResultCancel=null;toolResultClose.onclick=null;};const submit=()=>{toolResultModal.style.display="none";cleanup();resolve(toolResultInput.value);};const cancel=()=>{toolResultModal.style.display="none";cleanup();resolve(t('user_no_result'));};toolResultSubmit.onclick=submit;toolResultCancel=cancel;toolResultClose.onclick=cancel;});}
function openDrawer(){drawerOverlay.style.display="block";}
function closeDrawer(){drawerOverlay.style.display="none";}
function initModelPresets(){const sel=document.getElementById('modelPreset');if(!sel||sel.dataset.ready)return;sel.dataset.ready='1';MODEL_PRESETS.forEach(p=>{const o=document.createElement('option');o.value=p.id;o.textContent=p.name;sel.appendChild(o);});sel.addEventListener('change',()=>{const p=MODEL_PRESETS.find(x=>x.id===sel.value);if(!p)return;baseUrlInput.value=p.baseUrl;modelIdInput.value=p.model;if(p.apiKey&&!apiKeyInput.value)apiKeyInput.value=p.apiKey;sel.value='';});}
function openSetting(){initModelPresets();const full=loadConfig();const cfg=getActiveConfig(full);renderConfigSelect(full);populateConfigForm(cfg);const ws=full.webSearch||{};webSearchEnabled.checked=!!ws.enabled;customSearchApiInput.value=ws.customSearchApi||'';searxTimeoutInput.value=Number(ws.timeout)||25000;syncMediaButtons(cfg.media);settingModal.style.display="flex";}
function closeSetting(){settingModal.style.display="none";}
function saveSettingForm(){const full=loadConfig();saveFormToActiveConfig(full);full.webSearch={enabled:webSearchEnabled.checked,customSearchApi:customSearchApiInput.value.trim(),timeout:Number(searxTimeoutInput.value)||25000,maxResults:3};saveConfig(full);const updated=getActiveConfig(full);syncMediaButtons(updated.media);updateTopBar();closeSetting();Dlg.showAlert(t("settings_saved"));}
function syncMediaButtons(mediaOpt){mediaBtns.forEach(b=>{const t=b.dataset.type;b.style.display=mediaOpt[t]?"inline-block":"none";});}
function renderAttachUI(){attachListEl.innerHTML="";pendingAttachments.forEach((item,idx)=>{const tag=document.createElement("div");tag.className="attach-tag";if(item.__placeholder){const pct=Math.round(item.uploadPct||0);tag.style.opacity='0.75';tag.innerHTML=`<span>${escapeHtml(item.name||'file')}</span><span class="attach-progress">${t('uploading')} ${pct}%</span><button data-i="${idx}">×</button>`;}else{const label=item.type?item.type.replace('_url',''):'attach';tag.innerHTML=`<span>${label}</span><button data-i="${idx}">×</button>`;}tag.querySelector("button").onclick=()=>{pendingAttachments.splice(idx,1);renderAttachUI();};attachListEl.appendChild(tag);});}
const filePicker=$('#filePicker');
mediaBtns.forEach(btn=>{btn.onclick=()=>{const typeKey=btn.dataset.type;pendingUploadType=typeKey;if(typeKey==='image')filePicker.accept='image/*';else if(typeKey==='video')filePicker.accept='video/*';else filePicker.accept='*/*';filePicker.value='';filePicker.click();};});
filePicker.addEventListener('change',async ()=>{const files=filePicker.files;if(!files||files.length===0)return;const typeKey=pendingUploadType||'file';pendingUploadType=null;for(const file of files){await uploadAndAttach(file,typeKey);}filePicker.value='';});
async function uploadAndAttach(file,typeKey){const placeholder={__placeholder:true,name:file.name,size:file.size,uploadPct:0};pendingAttachments.push(placeholder);renderAttachUI();try{const url=await uploadToTempfile(file,(pct)=>{placeholder.uploadPct=pct;renderAttachUI();});const urlObj={url};let payloadItem;if(typeKey==="image"){payloadItem={type:"image_url",image_url:urlObj,__name:file.name};}else if(typeKey==="video"){payloadItem={type:"video_url",video_url:urlObj,__name:file.name};}else{payloadItem={type:"file_url",file_url:urlObj,__name:file.name};}const idx=pendingAttachments.indexOf(placeholder);if(idx!==-1)pendingAttachments[idx]=payloadItem;else pendingAttachments.push(payloadItem);}catch(err){const idx=pendingAttachments.indexOf(placeholder);if(idx!==-1)pendingAttachments.splice(idx,1);Dlg.showAlert(t('upload_failed')+': '+err.message);}renderAttachUI();}
async function uploadToTempfile(file,onProgress){const formData=new FormData();formData.append('files',file,file.name);formData.append('expiryHours','24');return await new Promise((resolve,reject)=>{const xhr=new XMLHttpRequest();xhr.open('POST','https://tempfile.org/api/upload/local',true);xhr.withCredentials=false;xhr.upload.onprogress=(e)=>{if(e.lengthComputable&&onProgress)onProgress((e.loaded/e.total)*100);};xhr.onload=()=>{if(xhr.status>=200&&xhr.status<300){try{const res=JSON.parse(xhr.responseText);if(res.success&&res.files&&res.files.length>0){const rawUrl=res.files[0].url;const directUrl=rawUrl.endsWith('/')?rawUrl+'download':(rawUrl.endsWith('/download')?rawUrl:rawUrl.replace(/\/$/,'')+'/download');resolve(directUrl);}else{reject(new Error(res.message||'Upload failed'));}}catch(e){reject(new Error('Invalid response'));}}else{reject(new Error('HTTP '+xhr.status));}};xhr.onerror=()=>reject(new Error('Network error'));xhr.send(formData);});}
function renderWelcomeCard(){const wrap=document.createElement('div');wrap.className='welcome-card';const qs=[t('welcome_q1'),t('welcome_q2'),t('welcome_q3'),t('welcome_q4')];let localOn=false;try{localOn=!!getActiveConfig(loadConfig()).localMode;}catch(e){}wrap.innerHTML=`<div class="welcome-logo">navore <span>AI</span></div><div class="welcome-title">${escapeHtml(t('welcome_title'))}</div><div class="welcome-desc">${escapeHtml(t('welcome_desc'))}</div><button type="button" class="welcome-local${localOn?' active':''}" id="welcomeLocalBtn">${localOn?'✓ 已启用':'⚡'} 网页本地小模型 · SmolLM2-135M（离线，优先 WebGPU / 自动降级 WASM）</button><div class="welcome-prompts">${qs.map(q=>`<button type="button" class="welcome-prompt">${escapeHtml(q)}</button>`).join('')}</div>`;const wl=wrap.querySelector('#welcomeLocalBtn');if(wl)wl.addEventListener('click',()=>toggleLocalMode());wrap.querySelectorAll('.welcome-prompt').forEach(b=>b.addEventListener('click',()=>{userInput.value=b.textContent;userInput.focus();}));chatBox.appendChild(wrap);}
function renderChat(history){chatBox.innerHTML="";if(!history||history.length===0){renderWelcomeCard();scrollBottom();return;}history.forEach(item=>{appendMessageDom(item,false);});scrollBottom();}
function renderToolCalls(container,toolCalls){container.innerHTML="";(toolCalls||[]).forEach(tc=>{const fn=tc.function||{};let argsStr=fn.arguments||'';try{argsStr=JSON.stringify(JSON.parse(fn.arguments||'{}'),null,2);}catch(e){}const div=document.createElement('div');div.className="tool-call";const resultHtml=(tc.result!==undefined&&tc.result!==null)?`<div class="tool-call-result">→ ${escapeHtml(typeof tc.result==='string'?tc.result:JSON.stringify(tc.result))}</div>`:'';div.innerHTML=`<div class="tool-call-head"><span title="tools" aria-hidden="true" style="display:inline-block;width:14px;height:14px;vertical-align:middle;margin-right:4px;"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="var(--primary-color)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg></span><b>${escapeHtml(fn.name||'')}</b>(${escapeHtml(argsStr)})</div>${resultHtml}`;container.appendChild(div);});}
function appendMessageDom(msg,isTemp=false){const wrap=document.createElement('div');wrap.className=`msg-item ${msg.role==='user'?'msg-user':'msg-assist'}`;if(isTemp)wrap.dataset.temp="1";let html='<div class="msg-bubble">';if(msg.role==='assistant'){const hasReasoning=!!(msg.reasoning||'').trim();html+=`<div class="reasoning-box" style="${hasReasoning?'':'display:none;'}"><div class="reasoning-toggle" onclick="const r=this.nextElementSibling;r.classList.toggle('open');this.textContent=r.classList.contains('open')?'${t('hide_reasoning')}':'${t('show_reasoning')}';">${t('show_reasoning')}</div><div class="reasoning-text ${hasReasoning?'open':''}">${md.renderInline(msg.reasoning||'')}</div></div>`;html+=`<div class="tool-calls"></div>`;html+=`<div class="answer-text">${md.render(msg.content||'')}</div>`;html+=buildAssistantMetaHtml(msg);html+=`<div class="ai-disclaimer">${t('ai_disclaimer')}</div>`;}else if(msg.role==='tool'){html+=`<div class="tool-result"><span class="tool-result-name"><span title="tool" aria-hidden="true" style="display:inline-block;width:14px;height:14px;vertical-align:middle;margin-right:4px;"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="var(--primary-color)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg></span>${escapeHtml(msg.name||t('tool'))}</span><div class="tool-result-body">${md.render(msg.content||'')}</div></div>`;}else{if(Array.isArray(msg.content)){const textPart=msg.content.find(x=>x.type==="text");const htmlAttachments=msg.content.filter(x=>x&&(x.type==='image_url'||x.type==='video_url'||x.type==='file_url')).map(x=>{let typeLabel='file',url='';if(x.type==='image_url'){typeLabel='image';url=x.image_url&&x.image_url.url?x.image_url.url:'';}else if(x.type==='video_url'){typeLabel='video';url=x.video_url&&x.video_url.url?x.video_url.url:'';}else{typeLabel='file';url=x.file_url&&x.file_url.url?x.file_url.url:'';}let name=x.__name;if(!name){const parts=url.split('/').filter(Boolean);name=parts.length>=2?parts[parts.length-2]:(parts.pop()||typeLabel);name=decodeURIComponent(name).replace(/\/download$/,'');}const iconSvg=typeLabel==='image'?'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="#9b59b6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>':typeLabel==='video'?'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="#e67e22" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="14" height="12" rx="2"/><path d="M22 8l-6 4 6 4V8z"/></svg>':'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="var(--text-muted)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>';return `<span class="attach-inline"><span aria-hidden="true" style="display:inline-block;width:14px;height:14px;vertical-align:middle;margin-right:4px;">${iconSvg}</span><a href="${escapeHtml(url)}" target="_blank" rel="noopener" style="color:var(--primary-color);text-decoration:none;">${escapeHtml(name)}</a></span>`;}).join('');html+=(textPart?md.renderInline(textPart.text):'')+'<div class="attachments-line">'+htmlAttachments+'</div>';}else{html+=md.renderInline(msg.content);}}html+='</div>';wrap.innerHTML=html;chatBox.appendChild(wrap);if(msg.role==='assistant'&&msg.tool_calls&&msg.tool_calls.length){renderToolCalls(wrap.querySelector('.tool-calls'),msg.tool_calls);}scrollBottom();return wrap;}
// ── AI 回复底部的“耗时 / token 数 / 轮次”元信息 HTML ──
// 数据来源：
//   - durationMs, durationRounds: 由 sendMessage/processTurn 累积到 msg.meta
//   - tokens: 来自 API 响应 .usage (prompt_tokens/completion_tokens/total_tokens/prompt_tokens_details/completion_tokens_details 等)
function buildAssistantMetaHtml(msg){
    const m=(msg&&msg.meta)||{};if(!msg||msg.role!=='assistant')return '';
    const hasDur=typeof m.durationMs==='number'&&m.durationMs>=0;
    const hasRound=typeof m.durationRounds==='number'&&m.durationRounds>=0;
    const u=m.usage||null;
    // 提取 token 各字段（兼容 OpenAI / Anthropic / 本地供应商常见命名）
    let inTok,outTok,cachedTok,reasoningTok,totalTok;
    if(u){
        inTok=(typeof u.prompt_tokens==='number')?u.prompt_tokens:null;
        outTok=(typeof u.completion_tokens==='number')?u.completion_tokens:null;
        totalTok=(typeof u.total_tokens==='number')?u.total_tokens:null;
        if(u.prompt_tokens_details&&typeof u.prompt_tokens_details==='object'){
            const d=u.prompt_tokens_details;
            if(typeof d.cached_tokens==='number')cachedTok=d.cached_tokens;
        }
        if(u.completion_tokens_details&&typeof u.completion_tokens_details==='object'){
            const d=u.completion_tokens_details;
            if(typeof d.reasoning_tokens==='number')reasoningTok=d.reasoning_tokens;
        }
        // 兼容一些实现
        if(cachedTok==null&&typeof u.cache_creation_input_tokens==='number')cachedTok=(cachedTok||0)+u.cache_creation_input_tokens;
        if(cachedTok==null&&typeof u.cache_read_input_tokens==='number')cachedTok=(cachedTok||0)+u.cache_read_input_tokens;
        if(reasoningTok==null&&typeof u.reasoning_tokens==='number')reasoningTok=u.reasoning_tokens;
        if(totalTok==null&&(inTok!=null||outTok!=null)){
            totalTok=(inTok||0)+(outTok||0);
        }
    }
    const hasTok=inTok!=null||outTok!=null||totalTok!=null||cachedTok!=null||reasoningTok!=null;
    if(!hasDur&&!hasRound&&!hasTok)return '';
    const fmtN=(n)=>{
        if(n==null)return '-';
        try{return new Intl.NumberFormat().format(Number(n));}catch(_){return String(n);}
    };
    const fmtDur=(ms)=>{
        if(ms==null)return '-';
        const sec=Math.max(0,Number(ms)/1000);
        if(sec<60){
            const s=sec.toFixed(sec<1?2:1);
            return `${s}${t('meta_seconds_unit')}`;
        }
        const m=Math.floor(sec/60);const s=Math.round(sec%60);
        return `${m}m ${String(s).padStart(2,'0')}${t('meta_seconds_unit')}`;
    };
    let parts=[];
    if(hasDur){parts.push(`<span class="meta-item meta-duration"><span class="meta-label">${t('meta_label_duration')}</span><span class="meta-value">${fmtDur(m.durationMs)}</span></span>`);}
    if(hasRound){parts.push(`<span class="meta-item meta-rounds"><span class="meta-label">${t('meta_rounds_label')}</span><span class="meta-value">${String(m.durationRounds+1)}</span></span>`);}
    if(hasTok){
        let inner=[];
        if(totalTok!=null){inner.push(`<span class="meta-total">${fmtN(totalTok)}</span>`);}
        let sub=[];
        if(inTok!=null)sub.push(`${t('meta_label_tokens_in')} ${fmtN(inTok)}`);
        if(outTok!=null)sub.push(`${t('meta_label_tokens_out')} ${fmtN(outTok)}`);
        if(cachedTok!=null)sub.push(`${t('meta_label_tokens_cached')} ${fmtN(cachedTok)}`);
        if(reasoningTok!=null)sub.push(`${t('meta_label_tokens_reasoning')} ${fmtN(reasoningTok)}`);
        if(sub.length)inner.push(`<span style="color:var(--text-muted);">(${sub.join(' · ')})</span>`);
        parts.push(`<span class="meta-item meta-tokens"><span class="meta-label">${t('meta_label_tokens_total')}</span><span class="meta-value">${inner.join(' ')}</span></span>`);
    }
    return `<div class="ai-meta">${parts.join('')}</div>`;
}
// 更新已经 DOM 化的 assistant 消息块（streaming 结束后补上元信息）
function refreshAssistantMeta(msgEl,msgObj){if(!msgEl||!msgObj)return;const old=msgEl.querySelector('.ai-meta');if(old)old.remove();const metaHtml=buildAssistantMetaHtml(msgObj);if(!metaHtml)return;const disclaimer=msgEl.querySelector('.ai-disclaimer');if(disclaimer){const wrap=document.createElement('template');wrap.innerHTML=metaHtml.trim();if(wrap.content.firstElementChild){disclaimer.insertAdjacentElement('beforebegin',wrap.content.firstElementChild);}}}
function appendNote(text){const wrap=document.createElement('div');wrap.className='msg-item msg-assist';wrap.innerHTML=`<div class="msg-bubble"><div style="color:var(--text-dim);font-style:italic;border-left:2px solid var(--border-color);padding:4px 10px;font-size:13px;">${escapeHtml(text)}</div></div>`;chatBox.appendChild(wrap);scrollBottom();}
function scrollBottom(){requestAnimationFrame(()=>chatBox.scrollTop=chatBox.scrollHeight);}
function removeTempDoms(){chatBox.querySelectorAll('[data-temp="1"]').forEach(el=>el.remove());}
function resetBusy(){isBusy=false;sendBtn.disabled=false;sendBtn.textContent=t('send','发送');_localStopRequested=false;if(abortController){abortController.abort();abortController=null;}}
function buildApiMessages(history){const full=loadConfig();const active=getActiveConfig(full);const prompt=getEffectiveSystemPrompt(active);return [{role:'system',content:prompt}].concat(history.map(m=>{if(m.role==='tool'){return{role:'tool',tool_call_id:m.tool_call_id,name:m.name,content:m.content};}if(m.role==='assistant'){const o={role:'assistant',content:(m.content&&m.content.trim&&m.content.trim()!=='')?m.content:(m.tool_calls?null:m.content||'')};if(m.tool_calls&&m.tool_calls.length){o.tool_calls=m.tool_calls.map(tc=>({id:tc.id,type:tc.type||'function',function:{name:tc.function.name,arguments:tc.function.arguments}}));}return o;}return{role:'user',content:m.content};}));}
function safeTruncateHistory(history,maxPair){if(!maxPair||maxPair<=0)return history;const cutoff=history.findIndex(m=>m.role==='tool'||(m.role==='assistant'&&m.tool_calls));const safeStart=cutoff===-1?0:cutoff;const allowed=maxPair*2;let toRemove=history.length-allowed;if(toRemove<=0)return history;toRemove=Math.min(toRemove,safeStart);return history.slice(toRemove);}
function buildRequestTools(activeCfg,fullCfg){
    const tools=[];
    if(!activeCfg.toolCallingEnabled)return tools;
    tools.push({
        type:'function',
        function:{
            name:'get_weather',
            description:t('tool.weather_desc'),
            parameters:{
                type:'object',
                properties:{city:{type:'string',description:t('tool.weather_city_desc')}},
                required:['city']
            }
        }
    });
    tools.push({
        type:'function',
        function:{
            name:'get_current_time',
            description:t('tool.time_desc'),
            parameters:{type:'object',properties:{},required:[]}
        }
    });
    tools.push({
        type:'function',
        function:{
            name:'run_terminal_command',
            description:t('tool.terminal_desc'),
            parameters:{
                type:'object',
                properties:{command:{type:'string',description:t('tool.terminal_command_desc')}},
                required:['command']
            }
        }
    });
    const ws=fullCfg.webSearch||{};
    if(ws.enabled){
        tools.push({
            type:'function',
            function:{
                name:'web_search',
                description:t('tool.search_desc'),
                parameters:{
                    type:'object',
                    properties:{query:{type:'string',description:t('tool.search_query_desc')}},
                    required:['query']
                }
            }
        });
    }
    tools.push({
        type:'function',
        function:{
            name:'vfs_list',
            description:t('tool.vfs_list_desc'),
            parameters:{type:'object',properties:{path:{type:'string',description:t('tool.vfs_path_desc')}},required:[]}
        }
    });
    tools.push({
        type:'function',
        function:{
            name:'vfs_read',
            description:t('tool.vfs_read_desc'),
            parameters:{type:'object',properties:{path:{type:'string',description:t('tool.vfs_path_desc')}},required:['path']}
        }
    });
    return tools;
}
async function sendMessage(){if(isBusy)return;const fullCfg=loadConfig();const cfg=getActiveConfig(fullCfg);let conv=getCurrentConv();if(!conv){newConversation();conv=getCurrentConv();}const textRaw=userInput.value.trim();if(cfg.localMode){await sendLocalMessage(textRaw);return;}if(!cfg.apiKey){await Dlg.showAlert(t("please_enter_api_key"));openSetting();return;}let userContent;if(pendingAttachments.length>0){userContent=[];if(textRaw){userContent.push({type:"text",text:textRaw});}pendingAttachments.forEach(at=>userContent.push(at));}else{userContent=textRaw;}let workingHistory=[...conv.history];workingHistory.push({role:"user",content:userContent});workingHistory=safeTruncateHistory(workingHistory,cfg.maxCtx);conv.history=workingHistory;autoUpdateTitle(conv);saveConversations();renderConvList();userInput.value="";pendingAttachments=[];renderAttachUI();appendMessageDom({role:"user",content:userContent});resetBusy();isBusy=true;sendBtn.textContent='停止';const turnStart=performance.now();const accumulatedUsage={_count:0};await processTurn(conv,0,cfg,fullCfg,{turnStart,accumulatedUsage});}
async function processTurn(conv,round,cfg,fullCfg,ctx){const turnStart=(ctx&&ctx.turnStart)||performance.now();const accumulatedUsage=(ctx&&ctx.accumulatedUsage)||{_count:0};abortController=new AbortController();const apiMessages=buildApiMessages(conv.history);const apiUrl=cfg.baseUrl.trim();if(!apiUrl){await Dlg.showAlert(t("please_enter_base_url"));openSetting();resetBusy();return;}const reqBody={model:cfg.model,temperature:cfg.temp,stream:cfg.stream,messages:apiMessages};const tools=buildRequestTools(cfg,fullCfg);if(tools.length>0){reqBody.tools=tools;reqBody.tool_choice="auto";}const tempAi=appendMessageDom({role:"assistant",content:"",reasoning:""},true);const rDom=tempAi.querySelector('.reasoning-text');const tDom=tempAi.querySelector('.tool-calls');const aDom=tempAi.querySelector('.answer-text');let reasoningBuf="";let answerBuf="";let toolCalls=[];let lastUsage=null;try{const res=await fetch(apiUrl,{method:"POST",headers:{"Authorization":`Bearer ${cfg.apiKey}`,"Content-Type":"application/json"},body:JSON.stringify(reqBody),signal:abortController.signal});if(!res.ok){const errText=await res.text().catch(()=>'');throw new Error(`HTTP ${res.status} ${errText}`);}if(cfg.stream){const reader=res.body.getReader();const decoder=new TextDecoder("utf-8",{fatal:false});let buf="";while(true){const{done,value}=await reader.read();if(done)break;buf+=decoder.decode(value,{stream:true});const lines=buf.split('\n');buf=lines.pop();for(let line of lines){if(!line.startsWith('data: '))continue;const d=line.slice(6);if(d==="[DONE]")continue;try{const j=JSON.parse(d);if(j&&j.usage&&typeof j.usage==='object')lastUsage=j.usage;const delta=j.choices?.[0]?.delta||{};if(delta.reasoning!==undefined&&delta.reasoning!==null){reasoningBuf+=delta.reasoning;const box=rDom&&rDom.parentElement;if(box)box.style.display='';if(rDom){rDom.classList.add('open');rDom.innerHTML=md.renderInline(reasoningBuf);}}if(delta.content!==undefined){answerBuf+=delta.content;aDom.innerHTML=md.render(answerBuf);}if(delta.tool_calls){for(const tc of delta.tool_calls){const idx=tc.index;if(!toolCalls[idx])toolCalls[idx]={id:'',type:'function',function:{name:'',arguments:''}};if(tc.id)toolCalls[idx].id=tc.id;if(tc.type)toolCalls[idx].type=tc.type;if(tc.function?.name)toolCalls[idx].function.name+=tc.function.name;if(tc.function?.arguments)toolCalls[idx].function.arguments+=tc.function.arguments;}renderToolCalls(tDom,toolCalls.filter(Boolean));}scrollBottom();}catch(e){}}}toolCalls=toolCalls.filter(Boolean);}else{const json=await res.json();const msg=json.choices[0].message;answerBuf=msg.content||"";reasoningBuf=msg.reasoning||"";toolCalls=msg.tool_calls||[];if(json&&json.usage&&typeof json.usage==='object')lastUsage=json.usage;if(rDom){rDom.innerHTML=md.renderInline(reasoningBuf);if(reasoningBuf.trim()){rDom.classList.add('open');const box=rDom.parentElement;if(box)box.style.display='';const toggle=box&&box.querySelector('.reasoning-toggle');if(toggle)toggle.textContent=t('hide_reasoning');}}aDom.innerHTML=md.render(answerBuf);renderToolCalls(tDom,toolCalls);scrollBottom();}// --- 把 usage 累积到当前 turn，兼容多轮工具调用 ---
if(lastUsage)mergeUsage(accumulatedUsage,lastUsage);// --- 合并 assistantMsg.meta：最终 assistant 消息落盘 & DOM 渲染时显示 ---
delete tempAi.dataset.temp;const assistantMsg={role:"assistant",content:answerBuf||null,reasoning:reasoningBuf,tool_calls:toolCalls.length?toolCalls.map(tc=>({id:tc.id,type:tc.type||'function',function:{name:tc.function.name,arguments:tc.function.arguments}})):undefined,meta:{durationMs:Math.round(performance.now()-turnStart),durationRounds:round,usage:snapshotUsage(accumulatedUsage)}};conv.history.push(assistantMsg);saveConversations();refreshAssistantMeta(tempAi,assistantMsg);if(toolCalls.length>0){await executeTools(conv,toolCalls,tDom,cfg);if(round+1<cfg.maxToolRounds){await processTurn(conv,round+1,cfg,fullCfg,{turnStart,accumulatedUsage});}else{appendNote(fmt('max_tool_rounds_reached',{rounds:cfg.maxToolRounds}));resetBusy();}}else{resetBusy();}}catch(err){if(err&&err.name==='AbortError'){appendNote(t('request_aborted'));}else{await Dlg.showAlert(t('request_failed_prefix')+err.message);removeTempDoms();console.error(err);}resetBusy();}}
function mergeUsage(acc,usage){
    if(!acc||!usage||typeof usage!=='object')return;
    const addKey=(k)=>{const v=usage[k];if(typeof v==='number'&&isFinite(v)){acc[k]=((typeof acc[k]==='number')?acc[k]:0)+v;}};
    const totalize=()=>{const p=(typeof acc.prompt_tokens==='number'?acc.prompt_tokens:0);const c=(typeof acc.completion_tokens==='number'?acc.completion_tokens:0);if(p||c)acc.total_tokens=p+c;};
    ['prompt_tokens','completion_tokens','total_tokens','reasoning_tokens','cache_creation_input_tokens','cache_read_input_tokens'].forEach(addKey);
    const addDetails=(field)=>{const s=usage[field];if(!s||typeof s!=='object')return;const d={};acc[field]=acc[field]||{};Object.keys(s).forEach(k=>{const v=s[k];if(typeof v==='number'&&isFinite(v))acc[field][k]=((typeof acc[field][k]==='number')?acc[field][k]:0)+v;});};
    ['prompt_tokens_details','completion_tokens_details'].forEach(addDetails);
    totalize();acc._count=(acc._count||0)+1;
}
function snapshotUsage(acc){
    if(!acc||typeof acc!=='object')return null;
    const keys=['prompt_tokens','completion_tokens','total_tokens','reasoning_tokens','cache_creation_input_tokens','cache_read_input_tokens','prompt_tokens_details','completion_tokens_details'];
    const out={};let hasAny=false;
    keys.forEach(k=>{if(acc[k]!==undefined){out[k]=typeof acc[k]==='object'?JSON.parse(JSON.stringify(acc[k])):acc[k];hasAny=true;}});
    return hasAny?out:null;
}
async function executeTools(conv,toolCalls,tDom,cfg){for(const tc of toolCalls){const name=tc.function.name;let args={};try{args=JSON.parse(tc.function.arguments||'{}');}catch(e){args={};}let result;const handler=toolHandlers[name];if(handler&&cfg.autoExecuteTools){try{result=await handler(args);}catch(e){result=t('execute_error_prefix')+e.message;}}else{result=await askUserToolResult(name,args);}tc.result=(typeof result==='string')?result:JSON.stringify(result);renderToolCalls(tDom,toolCalls);conv.history.push({role:"tool",tool_call_id:tc.id,name,content:tc.result});}saveConversations();}
menuBtn.onclick=openDrawer;drawerClose.onclick=closeDrawer;drawerOverlay.onclick=e=>{if(e.target===drawerOverlay)closeDrawer();};
settingBtn.onclick=openSetting;modalClose.onclick=closeSetting;settingModal.onclick=e=>{if(e.target===settingModal)closeSetting();};saveSettingBtn.onclick=saveSettingForm;
newChatBtn.onclick=()=>newConversation(selectedFolderId);newFolderBtn.onclick=createFolder;sendBtn.onclick=()=>{if(isBusy){stopGeneration();}else{sendMessage();}};
configSelect.onchange=e=>switchActiveConfig(e.target.value);addConfigBtn.onclick=createNewConfig;copyConfigBtn.onclick=copyActiveConfig;renameConfigBtn.onclick=renameActiveConfig;delConfigBtn.onclick=deleteActiveConfig;
let _autoSaveTimer=null;function triggerAutoSave(){clearTimeout(_autoSaveTimer);_autoSaveTimer=setTimeout(()=>{try{const full=loadConfig();saveFormToActiveConfig(full);full.webSearch={enabled:webSearchEnabled.checked,customSearchApi:customSearchApiInput.value.trim(),timeout:Number(searxTimeoutInput.value)||25000,maxResults:3};saveConfig(full);const updated=getActiveConfig(full);syncMediaButtons(updated.media);updateTopBar();}catch(e){console.error('Auto save error:',e);}},350);}
toolCallingEnabled.addEventListener('change',()=>{systemPromptInput.placeholder=buildDefaultSystemPrompt(toolCallingEnabled.checked).slice(0,200)+'…';triggerAutoSave();});
[baseUrlInput,apiKeyInput,modelIdInput,tempInput,maxCtxLenInput,configNoteInput,systemPromptInput,customSearchApiInput,searxTimeoutInput].forEach(el=>{el.addEventListener('input',triggerAutoSave);el.addEventListener('change',triggerAutoSave);});
if(workspacePath){workspacePath.addEventListener('input',triggerAutoSave);workspacePath.addEventListener('change',triggerAutoSave);}
if(localModelSelect)localModelSelect.addEventListener('change',triggerAutoSave);
[streamToggle,optFile,optImage,optVideo,autoExecuteTools,webSearchEnabled].forEach(el=>{el.addEventListener('change',triggerAutoSave);});
maxToolRoundsInput.addEventListener('input',triggerAutoSave);maxToolRoundsInput.addEventListener('change',triggerAutoSave);
toolResultModal.onclick=e=>{if(e.target===toolResultModal&&toolResultCancel)toolResultCancel();};
function toggleLocalMode(force){const full=loadConfig();const cfg=getActiveConfig(full);cfg.localMode=(typeof force==='boolean')?force:!cfg.localMode;saveConfig(full);updateLocalModeUI(cfg.localMode);if(localModelStatus&&cfg.localMode&&!_localGen)setLocalStatus('已启用本地小模型：优先 WebGPU，失败自动降级 WASM；首次提问会加载所选模型权重。');const wl=document.getElementById('welcomeLocalBtn');if(wl){wl.classList.toggle('active',!!cfg.localMode);wl.textContent=(cfg.localMode?'✓ 已启用':'⚡')+' 本地小模型（优先 WebGPU / 自动降级 WASM / 支持上传自定义模型）';}}
if(localModelBtn)localModelBtn.onclick=()=>toggleLocalMode();
if(localModeToggle)localModeToggle.addEventListener('change',()=>toggleLocalMode(localModeToggle.checked));
userInput.addEventListener('keydown',e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();sendMessage();}});
// 聊天里的链接改到「内部浏览器」打开：应用沙箱没有 allow-popups，
// target=_blank 会被直接掐掉，点了没反应。
document.addEventListener('click',(e)=>{const a=e.target&&e.target.closest?e.target.closest('a[href]'):null;if(!a)return;const raw=a.getAttribute('href');if(!raw||/^\s*(#|javascript:|mailto:|tel:)/i.test(raw))return;let url='';try{url=new URL(a.href,location.href).href;}catch(err){return;}if(!/^https?:/i.test(url))return;e.preventDefault();const P=window.parent;if(P&&typeof P.openAppByPath==='function'){P.openAppByPath({path:'browser.app',name:'浏览器',params:{url}});}else{window.open(url,'_blank','noopener,noreferrer');}},true);

/* ══════════════════════════════════════════════════════════════
   v57：网页本地运行小语言模型（SmolLM2-135M-Instruct · ONNX q4）
   模型与 Transformers.js / ONNX Runtime WASM 全部随源码包内置，
   离线可用，不请求 HuggingFace CDN，也不需要 API Key。
   ══════════════════════════════════════════════════════════════ */
const LOCAL_MODEL_PATH = './models/smollm2-135m';
const LOCAL_LIB_PATH = './lib/transformers/transformers.min.js';
const LOCAL_WASM_PATH = './lib/transformers/';
/* 在线模型库：首次需联网下载（Transformers.js 自动用 Cache API 缓存，之后离线可用） */
const ONLINE_MODELS = {
    'online:onnx-community/Qwen2.5-0.5B-Instruct': { id: 'onnx-community/Qwen2.5-0.5B-Instruct', label: 'Qwen2.5-0.5B-Instruct（支持中文）', dtype: 'q4' },
    'online:HuggingFaceTB/SmolLM2-360M-Instruct': { id: 'HuggingFaceTB/SmolLM2-360M-Instruct', label: 'SmolLM2-360M-Instruct（英文）', dtype: 'q4' }
};
let _tfLib = null, _localGen = null, _localLoading = null, _localDevice = 'wasm', _localModelLabel = 'SmolLM2-135M-Instruct', _localStopRequested = false;
function stopGeneration(){ _localStopRequested = true; if (abortController) { try { abortController.abort(); } catch(e){} } setLocalStatus && setLocalStatus(''); }
/* ── 上传自定义模型：保存在浏览器 IndexedDB（iOS 可用），加载时经 blob URL 提供 ── */
let _modelDbPromise = null;
function modelDb() {
    if (!_modelDbPromise) {
        _modelDbPromise = new Promise((resolve, reject) => {
            const req = indexedDB.open('agent-models', 1);
            req.onupgradeneeded = () => { req.result.createObjectStore('files'); };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
    }
    return _modelDbPromise;
}
function idbTx(store, mode, fn) {
    return modelDb().then(db => new Promise((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const st = tx.objectStore(store);
        const out = fn(st);
        tx.oncomplete = () => resolve(out && out.result !== undefined ? out.result : out);
        tx.onerror = () => reject(tx.error);
    }));
}
async function idbPut(modelName, relPath, blob) {
    return idbTx('files', 'readwrite', st => st.put(blob, modelName + '/' + relPath));
}
async function idbListModels() {
    const keys = await idbTx('files', 'readonly', st => st.getAllKeys());
    const names = new Set();
    (keys || []).forEach(k => { const i = String(k).indexOf('/'); if (i > 0) names.add(String(k).slice(0, i)); });
    return [...names];
}
async function idbGetModelFiles(modelName) {
    const keys = await idbTx('files', 'readonly', st => st.getAllKeys());
    const out = [];
    for (const k of (keys || [])) {
        const ks = String(k);
        if (!ks.startsWith(modelName + '/')) continue;
        const blob = await idbTx('files', 'readonly', st => st.get(ks));
        out.push({ path: ks.slice(modelName.length + 1), blob });
    }
    return out;
}
function isMobileIOS() { return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
function refreshLocalModelOptions() {
    if (!localModelSelect) return;
    const cur = localModelSelect.value || 'builtin';
    localModelSelect.querySelectorAll('option[data-upload]').forEach(o => o.remove());
    return idbListModels().then(names => {
        names.forEach(n => {
            const opt = document.createElement('option');
            opt.value = 'upload:' + n;
            opt.textContent = '本地上传 · ' + n;
            opt.setAttribute('data-upload', '1');
            localModelSelect.appendChild(opt);
        });
        if ([...localModelSelect.options].some(o => o.value === cur)) localModelSelect.value = cur;
    }).catch(() => {});
}
function setUploadStatus(msg, busy) {
    if (uploadModelStatus) uploadModelStatus.textContent = msg;
    if (uploadModelBtn) uploadModelBtn.classList.toggle('active', !!busy);
}
if (uploadModelBtn && modelUploadInput) {
    uploadModelBtn.onclick = () => modelUploadInput.click();
    modelUploadInput.onchange = async () => {
        const files = [...(modelUploadInput.files || [])];
        if (!files.length) return;
        let modelName = '';
        for (const f of files) {
            const rel = f.webkitRelativePath || f.name;
            if (!modelName) {
                const seg = rel.split('/');
                modelName = seg.length > 1 ? seg[0] : ('custom-' + Date.now().toString(36));
            }
            // 只保留模型必需文件，onnx 子目录结构原样保存
            if (!/\.(json|onnx|txt|model)$/i.test(f.name)) continue;
            setUploadStatus(`正在保存 ${rel}（${(f.size / 1048576).toFixed(1)} MB）…`, true);
            try { await idbPut(modelName, rel.includes('/') ? rel.slice(rel.indexOf('/') + 1) : f.name, f); }
            catch (e) { setUploadStatus('保存失败：' + (e && e.message ? e.message : e) + '（iOS 请确认存储空间充足）'); return; }
        }
        await refreshLocalModelOptions();
        if (localModelSelect) localModelSelect.value = 'upload:' + modelName;
        const full = loadConfig(); const cfg = getActiveConfig(full);
        cfg.localModel = 'upload:' + modelName; saveConfig(full);
        setUploadStatus(`模型「${modelName}」已保存（${files.length} 个文件）。开启「本地小模型」即可使用。`, false);
        modelUploadInput.value = '';
    };
}
if (localModelSelect) {
    localModelSelect.addEventListener('change', () => {
        const full = loadConfig(); const cfg = getActiveConfig(full);
        cfg.localModel = localModelSelect.value; saveConfig(full);
        if (_localGen) { _localGen = null; _localLoading = null; setLocalStatus('模型已切换，下次对话时加载新模型。'); }
    });
}
refreshLocalModelOptions();
function setLocalStatus(msg) { if (localModelStatus) localModelStatus.textContent = msg; }
function updateLocalModeUI(on) {
    if (localModelBtn) localModelBtn.classList.toggle('active', !!on);
    if (localModeToggle) localModeToggle.checked = !!on;
    if (localModelStatus && _localGen) setLocalStatus(`本地模型已就绪（${_localDevice === 'webgpu' ? 'WebGPU 加速' : 'WASM CPU'} · ${_localModelLabel}）`);
    if (localModelBtn) localModelBtn.title = _localGen ? `本地模型已就绪 · ${_localDevice === 'webgpu' ? 'WebGPU 加速' : 'WASM CPU'}（点击关闭）` : '切换本地小模型（优先 WebGPU，自动降级 WASM）';
    updateTopBar();
}
async function loadLocalGenerator(onProgress) {
    if (_localGen) return _localGen;
    if (_localLoading) return _localLoading;
    _localLoading = (async () => {
        const full = loadConfig(); const cfg = getActiveConfig(full);
        const src = cfg.localModel || 'builtin';
        setLocalStatus('正在加载本地推理引擎…');
        if (!_tfLib) _tfLib = await import(LOCAL_LIB_PATH);
        const env = _tfLib.env;
        env.useBrowserCache = true; // 在线模型与引擎缓存，避免重复下载
        env.backends.onnx.wasm.wasmPaths = new URL(LOCAL_WASM_PATH, document.baseURI).href;
        env.backends.onnx.wasm.numThreads = 1;
        let modelPath = LOCAL_MODEL_PATH, dtype = 'q4', modelLabel = 'SmolLM2-135M-Instruct q4';
        let restoreFetch = null;
        if (src && src.startsWith('upload:')) {
            // 用户上传的模型：从 IndexedDB 读出文件，经 blob URL 喂给 Transformers.js
            const name = src.slice(7);
            const files = await idbGetModelFiles(name);
            if (!files.length) { const err = new Error('上传的模型不存在或已被清除，请重新上传'); err.unsupported = true; throw err; }
            modelLabel = name;
            const map = new Map(files.map(f => [f.path, URL.createObjectURL(f.blob)]));
            const prefix = 'wos-model://' + name + '/';
            const origFetch = window.fetch.bind(window);
            window.fetch = function (input, init) {
                try {
                    const u = typeof input === 'string' ? input : (input && input.url) || '';
                    if (u.startsWith(prefix)) {
                        const rel = decodeURIComponent(u.slice(prefix.length).split('?')[0]);
                        const hit = map.get(rel);
                        if (hit) return origFetch(hit, init);
                    }
                } catch (e) {}
                return origFetch(input, init);
            };
            restoreFetch = () => { window.fetch = origFetch; map.forEach(u => URL.revokeObjectURL(u)); };
            env.allowRemoteModels = false;
            env.allowLocalModels = true;
            modelPath = prefix;
        } else if (src && src.startsWith('online:')) {
            const info = ONLINE_MODELS[src] || { id: src.slice(7), dtype: 'q4' };
            modelPath = info.id; dtype = info.dtype || 'q4'; modelLabel = info.id + ' ' + dtype;
            env.allowRemoteModels = true;   // 首次联网下载，之后走浏览器缓存
            env.allowLocalModels = false;
        } else {
            env.allowRemoteModels = false;
            env.allowLocalModels = true;
        }
        const failures = [];
        const tryDevice = async (device, label) => {
            setLocalStatus(label);
            const gen = await _tfLib.pipeline('text-generation', modelPath, {
                dtype, device,
                progress_callback: (p) => { if (onProgress) onProgress(p); }
            });
            _localDevice = device;
            _localGen = gen;
            _localModelLabel = modelLabel;
            setLocalStatus(`本地模型已就绪（${device === 'webgpu' ? 'WebGPU 加速' : 'WASM CPU'} · ${modelLabel}）`);
            return gen;
        };
        // 回退路线：优先 WebGPU → 失败自动降级 WASM → 均失败明确提示不支持
        let webgpuAvailable = false;
        try { webgpuAvailable = !!(navigator.gpu && await navigator.gpu.requestAdapter()); }
        catch (e) { failures.push('WebGPU 检测: ' + (e && e.message ? e.message : e)); }
        if (webgpuAvailable) {
            try { const g = await tryDevice('webgpu', '正在优先尝试 WebGPU 加速加载本地模型…'); if (restoreFetch) restoreFetch(); return g; }
            catch (e) { failures.push('WebGPU: ' + (e && e.message ? e.message : e)); console.warn('WebGPU 本地模型失败，自动降级 WASM:', e); }
        }
        try {
            const g = await tryDevice('wasm', webgpuAvailable ? 'WebGPU 不可用，正在自动降级到 WASM CPU…' : '正在以 WASM CPU 加载本地模型…');
            if (restoreFetch) restoreFetch();
            return g;
        } catch (e) {
            if (restoreFetch) restoreFetch();
            failures.push('WASM: ' + (e && e.message ? e.message : e));
            console.error('本地模型加载失败:', e);
            _localDevice = 'unsupported';
            const hint = isMobileIOS() ? '（iOS 设备内存有限，建议改用上传的 q4 量化小模型或在线 q4 模型）' : '';
            setLocalStatus('当前环境不支持本地小模型运行：WebGPU 与 WASM 均加载失败' + hint + '，可上传自定义模型或改用云端 API。');
            const err = new Error('当前浏览器不支持本地小模型运行（需要 WebGPU 或 WebAssembly SIMD）。' + failures.join('；'));
            err.unsupported = true;
            throw err;
        }
    })();
    try { return await _localLoading; }
    catch (e) { _localLoading = null; if (!e || !e.unsupported) setLocalStatus('本地模型加载失败：' + (e && e.message ? e.message : e)); throw e; }
}
function buildLocalPrompt(conv, cfg) {
    const sys = 'You are a concise, helpful AI assistant running offline inside navore OS. Answer briefly and clearly.';
    const msgs = [{ role: 'system', content: sys }];
    const recent = (conv.history || []).slice(-Math.max(2, (cfg.maxCtx || 5) * 2));
    recent.forEach(m => {
        if (m.role === 'user') {
            const c = Array.isArray(m.content)
                ? ((m.content.find(p => p.type === 'text') || {}).text || '')
                : String(m.content || '');
            if (c.trim()) msgs.push({ role: 'user', content: c });
        } else if (m.role === 'assistant' && typeof m.content === 'string' && m.content.trim()) {
            msgs.push({ role: 'assistant', content: m.content.trim() });
        }
    });
    const tok = _localGen.tokenizer;
    try { return tok.apply_chat_template(msgs, { tokenize: false, add_generation_prompt: true }); }
    catch (e) {
        return msgs.map(m => `<|im_start|>${m.role}\n${m.content}<|im_end|>`).join('\n') + '\n<|im_start|>assistant\n';
    }
}
async function sendLocalMessage(textRaw) {
    if (isBusy) return;
    if (!textRaw) { await Dlg.showAlert('本地小模型仅支持纯文本对话，请先清空附件或切换云端 API'); return; }
    let conv = getCurrentConv();
    if (!conv) { newConversation(); conv = getCurrentConv(); }
    const full = loadConfig(), cfg = getActiveConfig(full);
    conv.history.push({ role: 'user', content: textRaw });
    conv.history = safeTruncateHistory(conv.history, cfg.maxCtx || 5);
    autoUpdateTitle(conv); saveConversations(); renderConvList();
    userInput.value = ''; pendingAttachments = []; renderAttachUI();
    appendMessageDom({ role: 'user', content: textRaw });
    resetBusy(); isBusy = true; sendBtn.textContent = '停止';
    const t0 = performance.now();
    const tempAi = appendMessageDom({ role: 'assistant', content: '', reasoning: '' }, true);
    const aDom = tempAi.querySelector('.answer-text');
    let progressEl = null;
    try {
        const gen = await loadLocalGenerator((p) => {
            const pct = (p && p.status === 'progress' && p.total) ? Math.round(p.loaded / p.total * 100) : null;
            if (pct == null) return;
            if (!progressEl) {
                progressEl = document.createElement('div');
                progressEl.className = 'local-model-loading';
                progressEl.innerHTML = '<span>加载本地模型</span><div class="bar"><div class="fill"></div></div><span class="pct"></span>';
                tempAi.querySelector('.msg-bubble').insertBefore(progressEl, aDom);
            }
            progressEl.querySelector('.fill').style.width = pct + '%';
            progressEl.querySelector('.pct').textContent = pct + '%';
        });
        if (progressEl) { progressEl.remove(); progressEl = null; }
        const prompt = buildLocalPrompt(conv, cfg);
        aDom.textContent = '思考中…';
        let buf = '';
        const streamer = new _tfLib.TextStreamer(gen.tokenizer, {
            skip_prompt: true, skip_special_tokens: true,
            callback_function: (txt) => {
                if (_localStopRequested) throw new Error('__wos_stop__');
                if (!txt) return;
                buf += txt;
                aDom.innerHTML = md.render(buf);
                scrollBottom();
            }
        });
        await gen(prompt, {
            max_new_tokens: 256, do_sample: false,
            repetition_penalty: 1.15, streamer
        });
        buf = buf.trim();
        const assistantMsg = {
            role: 'assistant', content: buf || '(无输出)', reasoning: '',
            meta: { durationMs: Math.round(performance.now() - t0), durationRounds: 0 }
        };
        delete tempAi.dataset.temp;
        conv.history.push(assistantMsg); saveConversations();
        refreshAssistantMeta(tempAi, assistantMsg);
    } catch (err) {
        if (progressEl) progressEl.remove();
        if (err && String(err.message || err).includes('__wos_stop__')) {
            // 用户手动停止：保留已生成的部分内容
            const partial = aDom.textContent.trim();
            delete tempAi.dataset.temp;
            conv.history.push({ role: 'assistant', content: partial || '（已停止生成）', reasoning: '', meta: { stopped: true } });
            saveConversations(); refreshAssistantMeta(tempAi, conv.history[conv.history.length - 1]);
            appendNote('已停止生成');
        } else if (err && err.unsupported) {
            toggleLocalMode(false);
            if (Dlg && Dlg.showAlert) Dlg.showAlert('当前浏览器不支持本地小模型运行（WebGPU 与 WASM 均加载失败），已切回云端 API 配置。');
        } else {
            appendNote('本地模型运行失败：' + (err && err.message ? err.message : err));
        }
        removeTempDoms(); console.error(err);
    } finally { resetBusy(); }
}


/* ══════════════════════════════════════════════════════════════
   Agent 能力：上下文查看 / 压缩 / 重试 / 导出
   ══════════════════════════════════════════════════════════════ */
function msgTextOf(m) {
    if (!m) return '';
    if (typeof m.content === 'string') return m.content;
    if (Array.isArray(m.content)) return (m.content.find(p => p.type === 'text') || {}).text || '';
    return m.content == null ? '' : String(m.content);
}
function estTokens(text) {
    const s = String(text || '');
    const cjk = (s.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) || []).length;
    const rest = s.length - cjk;
    return Math.round(cjk * 1.0 + rest / 4);
}
function showContextModal() {
    const conv = getCurrentConv();
    const hist = (conv && conv.history) || [];
    const overlay = document.createElement('div'); overlay.className = 'ctx-modal-overlay';
    const modal = document.createElement('div'); modal.className = 'ctx-modal';
    modal.innerHTML = '<h3>当前上下文（' + hist.length + ' 条消息）</h3>';
    const list = document.createElement('div'); list.className = 'ctx-list';
    if (!hist.length) list.innerHTML = '<div class="ctx-row">（空）</div>';
    hist.forEach(m => {
        const row = document.createElement('div'); row.className = 'ctx-row';
        const txt = msgTextOf(m) || (m.tool_calls ? '[工具调用] ' + m.tool_calls.map(tc => tc.function && tc.function.name).join(', ') : '');
        const name = m.role === 'user' ? '用户' : m.role === 'assistant' ? 'AI' : m.role === 'system' ? '系统' : '工具';
        const meta = document.createElement('span'); meta.className = 'ctx-meta';
        meta.textContent = '≈' + estTokens(txt) + ' tok';
        row.innerHTML = '<b>' + name + '</b>';
        row.appendChild(meta);
        const body = document.createElement('div'); body.textContent = txt.slice(0, 800) || '（空）';
        row.appendChild(body);
        list.appendChild(row);
    });
    modal.appendChild(list);
    const foot = document.createElement('div'); foot.className = 'ctx-foot';
    const total = hist.reduce((a, m) => a + estTokens(msgTextOf(m)), 0);
    const info = document.createElement('span'); info.textContent = '估算合计 ≈' + total + ' tokens（粗略估算，仅供参考）';
    const btn = document.createElement('button'); btn.className = 'btn-save'; btn.textContent = '关闭';
    btn.onclick = () => overlay.remove();
    foot.appendChild(info); foot.appendChild(btn); modal.appendChild(foot);
    overlay.appendChild(modal); document.body.appendChild(overlay);
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
}
async function compressContext() {
    const conv = getCurrentConv();
    if (!conv || conv.history.length < 6) { appendNote('对话较短，无需压缩'); return; }
    const full = loadConfig(); const cfg = getActiveConfig(full);
    const keep = conv.history.slice(-2);
    const old = conv.history.slice(0, -2);
    let summary = '';
    if (!cfg.localMode && cfg.apiKey && cfg.baseUrl) {
        try {
            const res = await fetch(cfg.baseUrl.trim(), {
                method: 'POST',
                headers: { 'Authorization': 'Bearer ' + cfg.apiKey, 'Content-Type': 'application/json' },
                body: JSON.stringify({ model: cfg.model, stream: false, temperature: 0.2, messages: [
                    { role: 'system', content: '你是对话摘要器。把对话压缩成要点式摘要，保留关键事实、决定与未完成事项，不超过 200 字。' },
                    { role: 'user', content: old.map(m => (m.role === 'user' ? '用户: ' : m.role === 'assistant' ? 'AI: ' : '') + msgTextOf(m)).join('\n').slice(0, 12000) }
                ] })
            });
            if (res.ok) { const j = await res.json(); summary = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content || '').trim(); }
        } catch (e) { console.warn('压缩请求失败', e); }
    }
    if (!summary) {
        // 无云端可用时的兜底：保留每条消息的首行要点
        summary = old.map(m => (m.role === 'user' ? '- 用户: ' : '- AI: ') + msgTextOf(m).split('\n')[0].slice(0, 60)).join('\n');
    }
    conv.history = [{ role: 'user', content: '[早期对话摘要]\n' + summary }, ...keep];
    saveConversations(); renderChat(conv.history); appendNote('已压缩上下文：' + old.length + ' 条旧消息折叠为摘要');
}
async function retryLast() {
    if (isBusy) return;
    const conv = getCurrentConv();
    if (!conv || !conv.history.length) return;
    const last = conv.history[conv.history.length - 1];
    if (last.role !== 'assistant') { appendNote('最后一条不是 AI 回复，无法重试'); return; }
    conv.history.pop();
    const prev = conv.history[conv.history.length - 1];
    if (prev && prev.role === 'user' && typeof prev.content === 'string') {
        conv.history.pop();
        saveConversations(); renderChat(conv.history);
        userInput.value = prev.content;
        sendMessage();
    } else if (prev && prev.role === 'user') {
        // 多模态消息：直接重发历史（内容保留在历史里）
        conv.history.pop();
        saveConversations(); renderChat(conv.history);
        userInput.value = msgTextOf(prev) || '请重新回答';
        sendMessage();
    } else {
        saveConversations(); renderChat(conv.history);
        userInput.value = '请重新回答上一个问题';
        sendMessage();
    }
}
async function exportConv() {
    const conv = getCurrentConv() || { title: t('ai_chat') || '对话', history: [] };
    const lines = ['# ' + (conv.title || '对话导出'), ''];
    (conv.history || []).forEach(m => {
        const name = m.role === 'user' ? '## 用户' : m.role === 'assistant' ? '## AI' : '## ' + m.role;
        lines.push(name, '', msgTextOf(m), '');
    });
    const md = lines.join('\n');
    const fs = parentFS();
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const safeTitle = String(conv.title || '对话').replace(/[\/\\:*?"<>|]/g, '_').slice(0, 30);
    const path = '/user/' + parentUsername() + '/对话导出/' + safeTitle + '-' + stamp + '.md';
    if (fs) {
        try { fs.createPath('/user/' + parentUsername() + '/对话导出'); fs.writeFile(path, md); appendNote('已导出到 VFS：' + path); return; } catch (e) {}
    }
    try { await navigator.clipboard.writeText(md); appendNote('已复制对话 Markdown 到剪贴板'); }
    catch (e) { appendNote('导出失败：' + (e && e.message ? e.message : e)); }
}
if (ctxBtn) ctxBtn.onclick = showContextModal;
if (compressBtn) compressBtn.onclick = () => { if (!isBusy) compressContext(); };
if (retryBtn) retryBtn.onclick = retryLast;
if (exportBtn) exportBtn.onclick = exportConv;

async function bootstrap(){await loadLanguage();applyLanguage();folders=loadFolders();conversations=loadConversations();renderConvList();if(conversations.length>0){switchConversation(conversations[0].id);}else{renderChat([]);}const full=loadConfig();const cfg=getActiveConfig(full);syncMediaButtons(cfg.media);updateTopBar();}
bootstrap();