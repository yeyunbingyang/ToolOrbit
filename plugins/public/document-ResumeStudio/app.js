/* Resume Studio V3.0 — focused HTML resume editor, design system and export tools. */
(function () {
  'use strict';
  const C = window.ResumeCore;
  const $ = id => document.getElementById(id);
  const STORE = 'resume-studio-v3.0-workspace';
  const LEGACY_STORES = ['resume-studio-v2.3-workspace','resume-studio-v2.2-workspace','resume-studio-v2.1-workspace','resume-studio-v2-workspace'];
  const TEMPLATE_KEYS = ['ribbon','modern','classic','minimal','sidebar','executive','elegant','tech','compact','creative','editorial'];
  const TEMPLATE_NAMES = {ribbon:'蓝色经典',modern:'现代简约',classic:'经典商务',minimal:'极简留白',sidebar:'侧栏专业',executive:'高管履历',elegant:'优雅衬线',tech:'科技工程',compact:'紧凑高效',creative:'创意设计',editorial:'杂志编辑'};
  const DEFAULT_DESIGN = {template:'ribbon',accent:'#6b97c2',fontFamily:'chinese',fontSize:10,lineHeight:1.45,sectionGap:14,pageMargin:12,layout:'single',headerAlign:'left',skillStyle:'inline',headingStyle:'line',showPhoto:true,customCSS:''};
  const MODULES = {
    work:{title:'工作经历',description:'突出岗位职责、专业能力和可验证成果。',fields:[['name','公司 / 组织'],['position','职位名称'],['location','工作地点'],['startDate','开始时间',{placeholder:'2022-06'}],['endDate','结束时间',{placeholder:'留空表示至今'}],['summary','工作概述',{full:true,multiline:true,rows:3}],['highlights','成果亮点（每行一项）',{full:true,multiline:true,convert:'lines',rows:4}]],create:()=>({name:'',position:'',location:'',startDate:'',endDate:'',summary:'',highlights:[]})},
    projects:{title:'项目经验',description:'呈现项目背景、个人职责、技术方案与交付结果。',fields:[['name','项目名称'],['role','担任角色'],['url','项目链接',{type:'url'}],['startDate','开始时间'],['endDate','结束时间'],['summary','项目简介',{full:true,multiline:true,rows:3}],['highlights','项目亮点（每行一项）',{full:true,multiline:true,convert:'lines',rows:4}]],create:()=>({name:'',role:'',url:'',startDate:'',endDate:'',summary:'',highlights:[]})},
    education:{title:'教育背景',description:'填写学校、学历、专业、学习时间及相关证书。',fields:[['institution','学校名称'],['studyType','学历 / 学位'],['area','专业方向'],['startDate','开始时间'],['endDate','结束时间'],['score','成绩 / GPA'],['certificates','相关证书（每行一项）',{full:true,multiline:true,convert:'lines',rows:3,placeholder:'例如：大学英语四级（2023年）'}],['summary','补充说明',{full:true,multiline:true,rows:2}]],create:()=>({institution:'',studyType:'',area:'',startDate:'',endDate:'',score:'',certificates:[],summary:''})},
    skills:{title:'专业技能',description:'按类别组织技术栈、工具、方法论与专业能力。',fields:[['name','技能分类'],['level','熟练程度'],['keywords','技能关键词（逗号或换行分隔）',{full:true,multiline:true,convert:'commas',rows:3}]],create:()=>({name:'',level:'',keywords:[]})},
    certificates:{title:'证书资质',description:'记录职业资格、行业认证、执照及培训证书。',fields:[['name','证书名称'],['issuer','颁发机构'],['date','获得时间'],['url','证书链接',{type:'url'}],['summary','补充说明',{full:true,multiline:true,rows:2}]],create:()=>({name:'',issuer:'',date:'',url:'',summary:''})},
    languages:{title:'语言能力',description:'说明语言水平、考试成绩或实际使用场景。',fields:[['language','语言'],['proficiency','熟练程度'],['certificate','考试 / 成绩'],['summary','使用场景',{full:true,multiline:true,rows:2}]],create:()=>({language:'',proficiency:'',certificate:'',summary:''})},
    awards:{title:'荣誉奖项',description:'展示奖项、竞赛、表彰及其他重要认可。',fields:[['title','奖项名称'],['issuer','颁发机构'],['date','获得时间'],['summary','奖项说明',{full:true,multiline:true,rows:2}]],create:()=>({title:'',issuer:'',date:'',summary:''})},
    publications:{title:'作品与出版',description:'添加作品集、文章、研究成果或公开发布内容。',fields:[['title','作品 / 文章名称'],['publisher','发布平台 / 出版机构'],['date','发布时间'],['url','作品链接',{type:'url'}],['summary','内容简介',{full:true,multiline:true,rows:2}]],create:()=>({title:'',publisher:'',date:'',url:'',summary:''})},
    links:{title:'个人链接',description:'添加个人网站、作品集、GitHub、LinkedIn 或其他公开主页。',fields:[['label','链接名称'],['url','链接地址',{type:'url'}],['summary','补充说明',{full:true,multiline:true,rows:2}]],create:()=>({label:'',url:'',summary:''})},
    volunteer:{title:'志愿与社会实践',description:'补充公益活动、社团经历及社会实践成果。',fields:[['organization','组织名称'],['position','担任角色'],['startDate','开始时间'],['endDate','结束时间'],['summary','活动简介',{full:true,multiline:true,rows:2}],['highlights','主要贡献（每行一项）',{full:true,multiline:true,convert:'lines',rows:3}]],create:()=>({organization:'',position:'',startDate:'',endDate:'',summary:'',highlights:[]})}
  };
  const DEFAULT_ENABLED = ['work','projects','education','skills'];
  const DEFAULT_ORDER = ['work','projects','education','skills','links','certificates','languages','awards','publications','volunteer'];
  // 带时间跨度的模块统一按"最近 → 最久"展示，编辑区、预览、导出共用同一顺序。
  const RECENCY_SECTIONS = new Set(['work','projects','education','volunteer']);
  // 抬头字段：key 同时是 basics 上的数据键，title 是默认标题，input 为输入框参数。
  const BASIC_FIELDS = {
    name:{title:'姓名',input:{placeholder:'你的姓名'}},
    age:{title:'年龄',input:{placeholder:'例如：26岁'}},
    gender:{title:'性别',input:{placeholder:'例如：男'}},
    experience:{title:'工作年限',input:{placeholder:'例如：1年'}},
    phone:{title:'电话'},
    email:{title:'邮箱',input:{type:'email'}},
    label:{title:'求职方向',input:{placeholder:'例如：Java 后端开发工程师'}},
    city:{title:'所在城市'},
    url:{title:'个人网站 / 作品集',input:{type:'url',placeholder:'https://...'}}
  };
  const BASIC_KEYS = Object.keys(BASIC_FIELDS);
  // 个人简介是段落字段，始终成段显示在抬头之后，只支持隐藏和清空。
  const SUMMARY_KEY = 'summary';
  const SUMMARY_LABEL = '个人简介';
  const BASIC_LABEL_MAX = 20;
  // 空值时仍占位的抬头字段，保持原有"标签：空白"的排版习惯。
  const BASIC_ALWAYS_SHOWN = new Set(['name','age','gender','experience','phone','email']);
  const FONT_STACKS = {sans:'Inter, "Segoe UI", "Microsoft YaHei", PingFang SC, Arial, sans-serif',chinese:'"Microsoft YaHei", PingFang SC, "Noto Sans SC", Arial, sans-serif',serif:'Georgia, "Noto Serif SC", "Songti SC", serif',mono:'Consolas, "SFMono-Regular", "Microsoft YaHei", monospace'};
  let state = createDefaultState();
  let activeSection = 'basics';
  let activePanel = 'content';
  let draggedSection = null;
  let draggedBasicField = null;
  let toastTimer = null;
  let manualZoom = null;
  let pageRevision = 0;
  let layoutTask = Promise.resolve(null);
  let layoutFrame;
  let settleLayout;
  let pdfTask;
  let pdfUrl;
  let pdfBusy = false;
  let workspaceReadFailed = false;
  let hasBrowserWorkspace = false;
  let workspaceUpdatedAt;

  function createDefaultState() {
    const resume = normalizeResume(C.clone(C.example));
    resume.meta.design = {...DEFAULT_DESIGN};
    return {resume,masterResume:C.clone(resume),variants:[],activeVariantId:null};
  }
  function normalizeDesign(design = {}) {
    const d = {...DEFAULT_DESIGN,...(design && typeof design === 'object' ? design : {})};
    if (!TEMPLATE_KEYS.includes(d.template)) d.template = DEFAULT_DESIGN.template;
    if (!/^#[0-9a-f]{6}$/i.test(d.accent)) d.accent = DEFAULT_DESIGN.accent;
    if (!['sans','chinese','serif','mono'].includes(d.fontFamily)) d.fontFamily = 'sans';
    d.fontSize = Math.min(13,Math.max(9,Number(d.fontSize)||DEFAULT_DESIGN.fontSize));
    d.lineHeight = Math.min(1.9,Math.max(1.25,Number(d.lineHeight)||DEFAULT_DESIGN.lineHeight));
    d.sectionGap = Math.min(28,Math.max(8,Number(d.sectionGap)||DEFAULT_DESIGN.sectionGap));
    d.pageMargin = [12,14,16,18,21].includes(Number(d.pageMargin)) ? Number(d.pageMargin) : 16;
    if (!['single','sidebar','two-column'].includes(d.layout)) d.layout = 'single';
    if (!['left','center','split'].includes(d.headerAlign)) d.headerAlign = 'left';
    if (!['list','chips','inline'].includes(d.skillStyle)) d.skillStyle = 'list';
    if (!['line','bar','plain','number'].includes(d.headingStyle)) d.headingStyle = 'line';
    d.showPhoto = Boolean(d.showPhoto);
    d.customCSS = String(d.customCSS||'').slice(0,8000);
    return d;
  }
  function normalizeBasicCustomFields(list) {
    const seen = new Set();
    return C.arr(list).filter(x=>x&&typeof x==='object').map((x,index)=>({
      key: /^bf-[a-z0-9-]+$/i.test(String(x.key||'')) ? String(x.key) : `bf-f${index+1}`,
      label: (String(x.label||'').trim().slice(0,BASIC_LABEL_MAX)||'自定义字段')
    })).filter(field=>{
      if(seen.has(field.key))return false;
      seen.add(field.key);
      return true;
    });
  }
  // 只保存与默认标题不同的自定义标题，供"恢复默认"直接删除键值。
  function normalizeBasicLabels(raw,keys) {
    const source = raw && typeof raw==='object' && !Array.isArray(raw) ? raw : {};
    const result = {};
    for (const key of keys) {
      if (!BASIC_FIELDS[key]) continue;
      const text = typeof source[key]==='string' ? source[key].trim().slice(0,BASIC_LABEL_MAX) : '';
      if (text && text!==BASIC_FIELDS[key].title) result[key]=text;
    }
    return result;
  }
  function normalizeResume(input) {
    const r = C.normalizeResume(input);
    for (const key of Object.keys(MODULES)) r[key] = C.arr(r[key]).filter(x=>x&&typeof x==='object').map(x=>({...x}));
    r.customSections = C.arr(r.customSections).filter(x=>x&&typeof x==='object').map((x,i)=>({id:String(x.id||`custom-${i+1}`),title:String(x.title||'自定义模块'),subtitle:String(x.subtitle||''),body:String(x.body||''),items:C.arr(x.items).filter(y=>y&&typeof y==='object').map(y=>({...y}))}));
    r.meta = {...(r.meta||{})};
    const validKeys = new Set([...Object.keys(MODULES),...r.customSections.map(x=>`custom:${x.id}`)]);
    const enabled = Array.isArray(r.meta.enabledSections) ? r.meta.enabledSections.map(String).filter(k=>validKeys.has(k)) : DEFAULT_ENABLED.filter(k=>validKeys.has(k));
    for (const key of Object.keys(MODULES)) if (C.arr(r[key]).length && !enabled.includes(key)) enabled.push(key);
    for (const custom of r.customSections) if (!enabled.includes(`custom:${custom.id}`)) enabled.push(`custom:${custom.id}`);
    r.meta.enabledSections = [...new Set(enabled)];
    r.meta.hiddenSections = C.arr(r.meta.hiddenSections).map(String).filter(k=>validKeys.has(k));
    r.meta.basicCustomFields=normalizeBasicCustomFields(r.meta.basicCustomFields);
    // basicDeletedFields 记录被删除的内置字段，避免归一化时又被补回列表。
    r.meta.basicDeletedFields=[...new Set(C.arr(r.meta.basicDeletedFields).map(String).filter(key=>BASIC_KEYS.includes(key)))];
    const basicKeys=[...BASIC_KEYS,...r.meta.basicCustomFields.map(field=>field.key)];
    const activeKeys=basicKeys.filter(key=>!r.meta.basicDeletedFields.includes(key));
    r.meta.basicFieldLabels=normalizeBasicLabels(r.meta.basicFieldLabels,basicKeys);
    r.meta.basicFieldOrder=C.normalizeFlexibleSectionOrder(r.meta.basicFieldOrder,activeKeys,activeKeys);
    r.meta.hiddenBasicFields=C.arr(r.meta.hiddenBasicFields).map(String).filter(key=>activeKeys.includes(key)||key===SUMMARY_KEY);
    const available = r.meta.enabledSections;
    r.meta.sectionOrder = C.normalizeFlexibleSectionOrder(r.meta.sectionOrder,available,DEFAULT_ORDER.filter(k=>available.includes(k)).concat(r.customSections.map(x=>`custom:${x.id}`)));
    r.meta.design = normalizeDesign(r.meta.design||{});
    return r;
  }
  function normalizeVariant(v) {
    if (!v || !v.id || !v.resume) return null;
    return {id:String(v.id),name:String(v.name||'未命名简历'),resume:normalizeResume(v.resume),createdAt:v.createdAt||new Date().toISOString(),updatedAt:v.updatedAt||v.createdAt||new Date().toISOString()};
  }
  function migrateSaved(saved) {
    if (!saved || !saved.resume) return null;
    const resume = normalizeResume(saved.resume);
    const masterResume = normalizeResume(saved.masterResume||saved.resume);
    const oldDesign = saved.ui||{};
    if (!resume.meta.design || !saved.resume.meta?.design) {
      resume.meta.design = normalizeDesign({...resume.meta.design,template:oldDesign.template||'modern',accent:oldDesign.accent||DEFAULT_DESIGN.accent});
    }
    if (!masterResume.meta.design || !saved.masterResume?.meta?.design) {
      masterResume.meta.design = normalizeDesign({...masterResume.meta.design,template:oldDesign.template||'modern',accent:oldDesign.accent||DEFAULT_DESIGN.accent});
    }
    const variants=C.arr(saved.variants).map(source=>{
      const variant=normalizeVariant(source);if(!variant)return null;
      if(!source.resume?.meta?.design)variant.resume.meta.design=normalizeDesign({template:oldDesign.template||'modern',accent:oldDesign.accent||DEFAULT_DESIGN.accent});
      return variant;
    }).filter(Boolean);
    const requestedId=String(saved.activeVariantId||oldDesign.activeVariantId||'');
    return {resume,masterResume,variants,activeVariantId:variants.some(v=>v.id===requestedId)?requestedId:null};
  }
  try {
    for (const key of [STORE,...LEGACY_STORES]) {
      const raw = localStorage.getItem(key);
      if (raw === null) continue;
      const saved = JSON.parse(raw);
      const migrated = migrateSaved(saved);
      if (!migrated) throw new Error('工作区缺少简历数据');
      state = migrated;
      hasBrowserWorkspace = saved.workspaceUpdatedAt !== null;
      workspaceUpdatedAt = saved.workspaceUpdatedAt;
      break;
    }
  } catch (error) {
    workspaceReadFailed = true;
    console.warn('无法读取简历工作区，已保留原有存储。',error);
  }

  const $all = selector => [...document.querySelectorAll(selector)];
  const esc = C.esc;
  const arr = C.arr;
  const clean = C.clean;
  const titleOf = key => key.startsWith('custom:') ? (state.resume.customSections.find(x=>`custom:${x.id}`===key)?.title||'自定义模块') : (MODULES[key]?.title||'基本信息');
  const descriptionOf = key => key.startsWith('custom:') ? '自定义内容模块，可自由编辑标题、说明与条目。' : (MODULES[key]?.description||'填写你的个人信息与职业简介。');
  function toast(message,isError=false) {
    const box=$('toast');box.textContent=message;box.classList.toggle('error',isError);box.hidden=false;
    clearTimeout(toastTimer);toastTimer=setTimeout(()=>box.hidden=true,3600);
  }
  const SAVE_ENDPOINT='/api/save';
  const fileMode=window.location.protocol==='file:';
  const autoSaveDelay=1000;
  let autoSaveTimer;
  let revision=0;
  let savedRevision=0;
  let draftSaved=false;
  let writing;
  let workspaceReady;
  const clockText=date=>date.toLocaleTimeString('zh-CN',{hour12:false});
  const DRAFT_HINT='浏览器草稿已保存，点击「保存」或按 Ctrl+S 可立即保存';
  function paintSaveStatus(mode,text,title) {
    const el=$('saved-indicator');el.dataset.state=mode;el.textContent=text;if(title)el.title=title;
  }
  function setSaveButtonDirty(dirty) {
    const button=$('save-workspace');if(button)button.dataset.dirty=String(dirty);
  }
  function queueAutoSave() {
    setSaveButtonDirty(true);
    paintSaveStatus('pending','待自动保存',draftSaved?'浏览器草稿已保存，等待写入本机文件':'等待写入本机文件，浏览器草稿不可用');
    clearTimeout(autoSaveTimer);
    autoSaveTimer=setTimeout(()=>saveNow(false),autoSaveDelay);
  }
  function markWorkspaceChanged() {
    revision++;
    if (!fileMode) queueAutoSave();
    else if (draftSaved) showBrowserSaved();
    else {
      setSaveButtonDirty(true);
      paintSaveStatus('error','保存失败','浏览器存储不可用，请备份全部简历');
    }
  }
  function nextWorkspaceTimestamp() {
    return new Date(Math.max(Date.now(),(Date.parse(workspaceUpdatedAt)||0)+1)).toISOString();
  }
  function showBrowserSaved() {
    savedRevision=revision;
    setSaveButtonDirty(false);
    paintSaveStatus('draft','浏览器草稿已保存',DRAFT_HINT);
  }
  function save() {
    if (workspaceReadFailed) return;
    workspaceUpdatedAt=nextWorkspaceTimestamp();
    syncActiveVariant();
    saveBrowserDraft();
    markWorkspaceChanged();
  }
  function saveBrowserDraft() {
    try {
      persistWorkspace(state);
      draftSaved=true;
    } catch {
      draftSaved=false;
    }
  }
  function persistWorkspace(workspace,updatedAt=workspaceUpdatedAt) {
    localStorage.setItem(STORE, JSON.stringify({app:'Resume Studio',version:'3.0',...workspace,workspaceUpdatedAt:updatedAt}));
  }
  function workspaceSnapshot() {
    return {app:'Resume Studio',version:'3.0',exportedAt:new Date().toISOString(),resume:state.resume,masterResume:state.masterResume,variants:state.variants,activeVariantId:state.activeVariantId};
  }
  async function writeWorkspaceFile() {
    let response;
    try {
      response = await fetch(SAVE_ENDPOINT, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...workspaceSnapshot(),workspaceUpdatedAt}),signal:AbortSignal.timeout(10000)});
    } catch {
      throw new Error('本地服务未响应');
    }
    if (response.status===404||response.status===405) throw new Error('正在运行的本地服务版本较旧，请退出服务后重新启动插件再保存');
    const result=await response.json().catch(()=>null);
    if (!response.ok || !result?.ok || !result.file) throw new Error(result?.error||'本地服务返回了无效的保存结果');
    return result;
  }
  async function flushWorkspace(targetRevision) {
    paintSaveStatus('saving','正在保存…','正在写入本机文件');
    try {
      const result=await writeWorkspaceFile();
      savedRevision=targetRevision;
      if (revision===targetRevision) {
        setSaveButtonDirty(false);
        paintSaveStatus('saved',`已保存 ${clockText(result.savedAt?new Date(result.savedAt):new Date())}`,`已写入 ${result.file}`);
      }
      return result;
    } catch (error) {
      if (revision===targetRevision) {
        setSaveButtonDirty(true);
        paintSaveStatus('error','本机未保存',error.message+(draftSaved?'。浏览器草稿已保留':'。请备份全部简历'));
      }
      return {error:error.message};
    }
  }
  async function saveNow(manual=true) {
    await workspaceReady;
    if (workspaceReadFailed) {if(manual)toast('工作区读取失败，请先恢复备份再保存。',true);return false;}
    if (manual) {
      workspaceUpdatedAt ||= nextWorkspaceTimestamp();
      syncActiveVariant();
      saveBrowserDraft();
    }
    if (fileMode) {
      if (draftSaved) showBrowserSaved();
      toast(draftSaved?'已保存到当前浏览器。':'浏览器存储不可用，请备份全部简历。',!draftSaved);
      return draftSaved;
    }
    const target=revision;
    clearTimeout(autoSaveTimer);
    let result;
    if (writing) result=await writing;
    if (savedRevision<target || (manual && !result)) {
      if (!writing) writing=flushWorkspace(revision).finally(()=>{writing=undefined;});
      result=await writing;
    }
    if (manual && result) toast(result.error?`本机保存失败：${result.error}`:`已保存到本机：${result.file}`,Boolean(result.error));
    return !result?.error;
  }
  function syncActiveVariant() {
    if(!state.activeVariantId){if(JSON.stringify(state.masterResume)!==JSON.stringify(state.resume))state.masterResume=C.clone(state.resume);return;}
    const variant=state.variants.find(x=>x.id===state.activeVariantId);if(!variant)return;
    if(JSON.stringify(variant.resume)!==JSON.stringify(state.resume)){variant.resume=C.clone(state.resume);variant.updatedAt=new Date().toISOString();}
  }
  function setPath(path,value) {
    const parts=String(path).split('.');let target=state.resume;
    for(let i=0;i<parts.length-1;i++){const key=/^\d+$/.test(parts[i])?Number(parts[i]):parts[i];if(target[key]==null)target[key]={};target=target[key];}
    target[parts.at(-1)]=value;
  }
  function field(label,path,value,opts={}) {
    const id='field-'+path.replace(/[^a-zA-Z0-9_-]/g,'-');
    const type=opts.type||'text';
    const control=opts.multiline
      ? `<textarea id="${id}" data-path="${esc(path)}" data-convert="${opts.convert||''}" rows="${opts.rows||3}" placeholder="${esc(opts.placeholder||'')}">${esc(value??'')}</textarea>`
      : `<input id="${id}" data-path="${esc(path)}" type="${type}" maxlength="${opts.maxlength||500}" value="${esc(value??'')}" placeholder="${esc(opts.placeholder||'')}">`;
    return `<div class="form-field ${opts.full?'full':''}"><label for="${id}">${esc(label)}</label>${control}</div>`;
  }
  function basicFieldLabel(key) {
    if (key===SUMMARY_KEY) return SUMMARY_LABEL;
    const custom=arr(state.resume.meta.basicCustomFields).find(field=>field.key===key);
    if (custom) return custom.label||'自定义字段';
    return state.resume.meta.basicFieldLabels?.[key]||BASIC_FIELDS[key]?.title||'自定义字段';
  }
  function basicFieldPath(key) {return key==='city'?'basics.location.city':`basics.${key}`;}
  function basicFieldValue(resume,key) {
    const b=resume.basics||{};
    return key==='city'?b.location?.city:b[key];
  }
  function isCustomBasicField(key) {return arr(state.resume.meta.basicCustomFields).some(field=>field.key===key);}
  function renameBasicField(key,value) {
    const label=String(value||'').trim().slice(0,BASIC_LABEL_MAX);
    if (isCustomBasicField(key)) {
      const field=state.resume.meta.basicCustomFields.find(item=>item.key===key);
      if (field) field.label=label||'自定义字段';
      return;
    }
    if (!BASIC_FIELDS[key]) return;
    const labels={...(state.resume.meta.basicFieldLabels||{})};
    if (!label||label===BASIC_FIELDS[key].title) delete labels[key]; else labels[key]=label;
    state.resume.meta.basicFieldLabels=labels;
  }
  function focusBasicFieldTitle(key) {
    const input=$('edit-section').querySelector?.(`[data-basic-rename="${key}"]`);
    if (!input) return;
    input.focus?.();
    input.select?.();
  }
  function addBasicField() {
    const key=`bf-${Date.now().toString(36)}${Math.random().toString(36).slice(2,5)}`;
    state.resume.meta.basicCustomFields=[...arr(state.resume.meta.basicCustomFields),{key,label:'自定义字段'}];
    state.resume.meta.basicFieldOrder=[...arr(state.resume.meta.basicFieldOrder),key];
    state.resume.meta.hiddenBasicFields=arr(state.resume.meta.hiddenBasicFields).filter(item=>item!==key);
    state.resume.basics[key]='';
    save();renderEditor();renderPaper();
    // 先展开字段设置面板，新行可见后才能聚焦标题输入框。
    const settings=$('edit-section').querySelector?.('.basic-field-settings');if(settings)settings.open=true;
    focusBasicFieldTitle(key);
    toast('已添加自定义字段，可直接修改标题并填写内容。');
  }
  function deleteBasicField(key) {
    const label=basicFieldLabel(key);
    if (isCustomBasicField(key)) {
      askConfirm('删除自定义字段？',`「${label}」及其内容将从简历抬头移除。`,()=>{
        state.resume.meta.basicCustomFields=arr(state.resume.meta.basicCustomFields).filter(field=>field.key!==key);
        state.resume.meta.basicFieldOrder=arr(state.resume.meta.basicFieldOrder).filter(item=>item!==key);
        state.resume.meta.hiddenBasicFields=arr(state.resume.meta.hiddenBasicFields).filter(item=>item!==key);
        if (state.resume.basics) delete state.resume.basics[key];
        save();renderEditor();renderPaper();toast(`已删除字段「${label}」。`);
      });
      return;
    }
    if (!BASIC_FIELDS[key]) return;
    askConfirm('删除抬头字段？',`「${label}」将不再显示在简历抬头，已填内容会保留，可在字段设置中恢复。`,()=>{
      state.resume.meta.basicFieldOrder=arr(state.resume.meta.basicFieldOrder).filter(item=>item!==key);
      state.resume.meta.basicDeletedFields=[...new Set([...arr(state.resume.meta.basicDeletedFields),key])];
      state.resume.meta.hiddenBasicFields=arr(state.resume.meta.hiddenBasicFields).filter(item=>item!==key);
      save();renderEditor();renderPaper();toast(`已删除字段「${label}」，可随时恢复。`);
    });
  }
  function restoreBasicField(key) {
    if (!BASIC_FIELDS[key]) return;
    state.resume.meta.basicDeletedFields=arr(state.resume.meta.basicDeletedFields).filter(item=>item!==key);
    if (!arr(state.resume.meta.basicFieldOrder).includes(key)) state.resume.meta.basicFieldOrder=[...arr(state.resume.meta.basicFieldOrder),key];
    state.resume.meta.hiddenBasicFields=arr(state.resume.meta.hiddenBasicFields).filter(item=>item!==key);
    save();renderEditor();renderPaper();toast(`已恢复字段「${BASIC_FIELDS[key].title}」。`);
  }
  function renderBasicsEditor() {
    const b=state.resume.basics||{};
    const hidden=new Set(arr(state.resume.meta.hiddenBasicFields));
    const order=arr(state.resume.meta.basicFieldOrder);
    const photo=b.image&&isImageData(b.image)?`<img src="${b.image}" alt="头像预览">`:'上传照片';
    const inputs=order.map(key=>{
      const def=BASIC_FIELDS[key]||{};
      return field(basicFieldLabel(key),basicFieldPath(key),basicFieldValue(state.resume,key),def.input||{});
    }).join('');
    const summary=hidden.has(SUMMARY_KEY)?'':field(SUMMARY_LABEL,'basics.summary',b.summary,{full:true,multiline:true,rows:6,placeholder:'用 2–4 句话介绍你的专业方向、核心能力和代表性成果。'});
    const rows=order.map((key,index)=>{
      const isHidden=hidden.has(key);
      const label=basicFieldLabel(key);
      return `<div class="basic-field-row" draggable="true" data-basic-item="${esc(key)}"><span class="basic-field-handle" aria-hidden="true">⠿</span><input class="basic-field-title" data-basic-rename="${esc(key)}" value="${esc(label)}" maxlength="${BASIC_LABEL_MAX}" aria-label="「${esc(label)}」的标题"><button type="button" class="tiny-btn" data-basic-toggle="${esc(key)}" aria-label="${isHidden?'显示':'隐藏'}${esc(label)}">${isHidden?'已隐藏':'显示中'}</button><button type="button" class="section-order-btn" data-basic-move="${esc(key)}" data-direction="-1" aria-label="${esc(label)}上移" ${index===0?'disabled':''}>↑</button><button type="button" class="section-order-btn" data-basic-move="${esc(key)}" data-direction="1" aria-label="${esc(label)}下移" ${index===order.length-1?'disabled':''}>↓</button><button type="button" class="tiny-btn danger" data-delete-basic="${esc(key)}" aria-label="删除${esc(label)}">删除</button></div>`;
    }).join('');
    const summaryHidden=hidden.has(SUMMARY_KEY);
    const summaryRow=`<div class="basic-field-row is-fixed"><span class="basic-field-handle" aria-hidden="true">¶</span><span class="basic-field-title-static">${SUMMARY_LABEL}（段落）</span><button type="button" class="tiny-btn" data-basic-toggle="${SUMMARY_KEY}" aria-label="${summaryHidden?'显示':'隐藏'}${SUMMARY_LABEL}">${summaryHidden?'已隐藏':'显示中'}</button></div>`;
    const removed=BASIC_KEYS.filter(key=>!order.includes(key));
    const restoreRow=removed.length?`<div class="basic-field-restore"><span>已删除：</span>${removed.map(key=>`<button type="button" class="tiny-btn" data-restore-basic="${esc(key)}">＋ ${esc(BASIC_FIELDS[key].title)}</button>`).join('')}</div>`:'';
    return `<div class="edit-heading"><h2>基本信息</h2><p>抬头字段可增删、改名与排序，姓名、联系方式等会显示在简历顶部。</p></div>
      <div class="form-grid">${inputs}${summary}</div>
      <div class="photo-editor" style="margin-top:12px"><div class="photo-preview" id="photo-preview">${photo}</div><div class="photo-actions"><strong>个人照片（可选）</strong><small>建议使用清晰、正式的 JPG / PNG 图片，最大 1.5 MB。</small><div><label class="file-label" for="photo-file">选择照片</label> <button class="tiny-btn danger" type="button" id="remove-photo">移除照片</button><input id="photo-file" type="file" accept="image/png,image/jpeg,image/webp" hidden></div></div></div>
      <details class="basic-field-settings"><summary>字段增删、标题与排序</summary><p>拖动 ⠿ 调整顺序；标题名称可直接修改；删除的抬头字段会保留已填内容，可在下方恢复。</p><div class="section-order-list">${rows}${summaryRow}</div><div class="basic-field-actions"><button type="button" class="basic-field-add" data-add-basic-field>＋ 添加自定义字段</button></div>${restoreRow}</details>`;
  }
  function renderItemEditor(key,item,index,position) {
    const def=MODULES[key];
    const fields=def.fields.map(([prop,label,opts={}])=>field(label,`${key}.${index}.${prop}`,Array.isArray(item[prop])?item[prop].join(opts.convert==='lines'?'\n':', '):(item[prop]??''),opts)).join('');
    return `<article class="repeat-card"><div class="repeat-head"><strong>${esc(def.title)} · ${String((position??index)+1).padStart(2,'0')}</strong><button class="tiny-btn danger" type="button" data-delete-section="${key}" data-delete-index="${index}">删除</button></div><div class="form-grid">${fields}</div></article>`;
  }
  function renderCustomEditor(custom) {
    const index=state.resume.customSections.findIndex(x=>x.id===custom.id);
    const entries=arr(custom.items).map((item,i)=>`<article class="custom-entry"><div class="repeat-head"><strong>内容条目 ${i+1}</strong><button type="button" class="tiny-btn danger" data-delete-custom-entry="${index}" data-index="${i}">删除</button></div><div class="form-grid">${field('条目标题',`customSections.${index}.items.${i}.title`,item.title)}${field('副标题 / 机构',`customSections.${index}.items.${i}.subtitle`,item.subtitle)}${field('日期 / 时间',`customSections.${index}.items.${i}.date`,item.date)}${field('链接（可选）',`customSections.${index}.items.${i}.url`,item.url,{type:'url'})}${field('内容说明',`customSections.${index}.items.${i}.content`,item.content,{full:true,multiline:true,rows:3})}</div></article>`).join('');
    return `<div class="edit-heading"><h2>${esc(custom.title||'自定义模块')}</h2><p>自由组织证书、专业成果、个人优势、兴趣爱好或其他补充内容。</p></div><div class="custom-section-editor">${field('模块标题',`customSections.${index}.title`,custom.title)}${field('模块副标题（可选）',`customSections.${index}.subtitle`,custom.subtitle)}${field('模块说明（可选）',`customSections.${index}.body`,custom.body,{full:true,multiline:true,rows:3,placeholder:'可写一段说明，也可留空。'})}<div><div class="repeat-head"><strong>条目内容</strong><button type="button" class="tiny-btn" data-add-custom-entry="${index}">＋ 添加条目</button></div>${entries||'<p class="field-help">暂无条目。可以只填写模块说明，也可以添加多条内容。</p>'}</div><button type="button" class="tiny-btn danger" data-remove-custom-section="${index}">删除整个自定义模块</button></div>`;
  }
  // 编辑区按与预览一致的顺序展示，但写回数据时仍用原始下标，避免排序打乱录入内容。
  function entriesInDisplayOrder(key) {
    const items=arr(state.resume[key]);
    const indexes=RECENCY_SECTIONS.has(key)?C.orderByRecency(items):items.map((_,index)=>index);
    return indexes.map(index=>({item:items[index],index}));
  }
  function renderEditor() {
    renderSectionNavigation();
    const root=$('edit-section');
    if(activeSection==='basics'){root.innerHTML=renderBasicsEditor();return;}
    if(activeSection.startsWith('custom:')){
      const custom=state.resume.customSections.find(x=>`custom:${x.id}`===activeSection);
      if(!custom){activeSection='basics';renderEditor();return;}
      root.innerHTML=renderCustomEditor(custom);return;
    }
    const def=MODULES[activeSection];
    if(!def){activeSection='basics';renderEditor();return;}
    const entries=entriesInDisplayOrder(activeSection);
    const sortHint=RECENCY_SECTIONS.has(activeSection)
      ? '<p class="sort-hint"><span aria-hidden="true">↕</span>按开始时间从最近到最久自动排序；结束时间留空表示「至今」。编辑区、预览与导出使用同一顺序。</p>'
      : '';
    const emptyHint=entries.length?'':`<p class="empty-hint">还没有${esc(def.title)}条目，点击下方按钮添加第一条。</p>`;
    root.innerHTML=`<div class="edit-heading"><h2>${esc(def.title)}</h2><p>${esc(def.description)}</p></div>${sortHint}${emptyHint}${entries.map(({item,index},position)=>renderItemEditor(activeSection,item,index,position)).join('')}<button class="add-entry" type="button" data-add-section="${activeSection}">＋ 新增${esc(def.title)}条目</button>`;
  }
  function currentSectionOrder() {
    const enabled=arr(state.resume.meta.enabledSections);
    const custom=state.resume.customSections.map(x=>`custom:${x.id}`);
    const available=[...enabled.filter(k=>MODULES[k]),...custom];
    return C.normalizeFlexibleSectionOrder(state.resume.meta.sectionOrder,available,DEFAULT_ORDER.filter(k=>available.includes(k)).concat(custom));
  }
  function renderSectionNavigation() {
    const order=currentSectionOrder();
    const keys=['basics',...order];
    $('section-tabs').innerHTML=keys.map(key=>{
      const hidden=arr(state.resume.meta.hiddenSections).includes(key);
      return `<button type="button" data-section="${esc(key)}" ${key==='basics'?'':'draggable="true"'} class="tab ${activeSection===key?'active':''} ${hidden?'is-hidden':''}" aria-pressed="${activeSection===key}" title="${key==='basics'?'基本信息固定在首位':hidden?'拖动排序，此模块当前隐藏':'拖动排序或点击编辑'}">${key==='basics'?'':'<span class="tab-drag-handle" aria-hidden="true">⠿</span>'}${esc(titleOf(key))}${hidden?' · 隐藏':''}</button>`;
    }).join('');
    const activeIndex=order.indexOf(activeSection);
    $('section-tab-order-label').textContent=activeIndex<0?'基本信息固定在首位':`调整「${titleOf(activeSection)}」的顺序`;
    $('section-move-left').disabled=activeIndex<=0;
    $('section-move-right').disabled=activeIndex<0||activeIndex===order.length-1;
    const fixed=`<div class="section-order-item is-fixed"><span class="section-order-handle">⌑</span><div class="section-order-copy"><strong>基本信息</strong><small>固定在简历抬头</small></div><span class="section-order-fixed-label">固定</span></div>`;
    const hiddenSet=new Set(arr(state.resume.meta.hiddenSections));
    const rows=order.map((key,index)=>`<div class="section-order-item ${draggedSection===key?'is-dragging':''}" role="listitem" draggable="true" data-order-item="${esc(key)}"><span class="section-order-handle" title="拖动排序">⠿</span><div class="section-order-copy"><strong>${esc(titleOf(key))}</strong><small>第 ${index+1} 位 · ${hiddenSet.has(key)?'当前隐藏':'显示中'}</small></div><button class="visibility-btn ${hiddenSet.has(key)?'off':''}" type="button" data-toggle-visibility="${esc(key)}" title="${hiddenSet.has(key)?'显示模块':'隐藏模块'}" aria-label="${hiddenSet.has(key)?'显示':'隐藏'}${esc(titleOf(key))}">${hiddenSet.has(key)?'◌':'◉'}</button><div class="section-order-controls"><button class="section-order-btn" type="button" data-order-section="${esc(key)}" data-order-move="-1" aria-label="上移" ${index===0?'disabled':''}>↑</button><button class="section-order-btn" type="button" data-order-section="${esc(key)}" data-order-move="1" aria-label="下移" ${index===order.length-1?'disabled':''}>↓</button></div></div>`).join('');
    $('section-order-list').innerHTML=fixed+rows;
    const enabled=new Set(arr(state.resume.meta.enabledSections));
    $all('[data-add-module]').forEach(button=>{button.disabled=enabled.has(button.dataset.addModule);button.querySelector('span').textContent=button.disabled?'✓':'＋';});
  }
  function addItem(key) {
    if(!MODULES[key])return;
    state.resume[key].push(MODULES[key].create());save();renderEditor();renderPaper();
    if(RECENCY_SECTIONS.has(key))toast(`已新增${MODULES[key].title}条目，填写开始时间后会自动排到对应位置。`);
  }
  function addModule(key) {
    if(!MODULES[key])return;
    if(!state.resume.meta.enabledSections.includes(key))state.resume.meta.enabledSections.push(key);
    if(!Array.isArray(state.resume[key]))state.resume[key]=[];
    if(!currentSectionOrder().includes(key))state.resume.meta.sectionOrder.push(key);
    activeSection=key;save();renderEditor();renderPaper();renderSectionNavigation();toast(`已添加「${MODULES[key].title}」模块`);
  }
  function addCustomSection() {
    const id=`custom-${Date.now()}-${Math.random().toString(36).slice(2,6)}`;
    state.resume.customSections.push({id,title:'自定义模块',subtitle:'',body:'',items:[]});
    const key=`custom:${id}`;state.resume.meta.enabledSections.push(key);state.resume.meta.sectionOrder.push(key);activeSection=key;
    save();renderEditor();renderPaper();setPanel('content');toast('已添加自定义模块');
  }
  function updateSectionOrder(order,message='简历模块顺序已更新') {
    const available=currentSectionOrder();
    state.resume.meta.sectionOrder=C.normalizeFlexibleSectionOrder(order,available,order);
    save();renderSectionNavigation();renderPaper();toast(message);
  }
  function toggleVisibility(key) {
    const hidden=new Set(arr(state.resume.meta.hiddenSections));
    if(hidden.has(key))hidden.delete(key);else hidden.add(key);
    state.resume.meta.hiddenSections=[...hidden];save();renderSectionNavigation();renderPaper();
  }

  const paragraph=text=>esc(text||'').replace(/\r?\n/g,'<br>');
  const formatDate=value=>{const text=String(value||'');return /^[0-9]{4}(-[0-9]{2})?(-[0-9]{2})?$/.test(text)?text.replace(/-/g,'.'):text;};
  const dateRange=(start,end,openEnded=false)=>{const a=formatDate(start);const b=formatDate(end)||(openEnded&&a?'至今':'');return a&&b?`${a} — ${b}`:a||b;};
  const validHref=url=>C.validUrl(url);
  const linkLabel=(url,label)=>{const href=validHref(url);return href?`<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(label||url)}</a>`:esc(label||url||'');};
  const titleLine=(title,date,sub='')=>`<div class="paper-entry-title"><span>${esc(title||'')}</span>${date?`<time>${esc(date)}</time>`:''}</div>${sub?`<div class="paper-entry-sub">${esc(sub)}</div>`:''}`;
  const bulletList=items=>arr(items).filter(Boolean).length?`<ul>${arr(items).filter(Boolean).map(x=>`<li>${paragraph(x)}</li>`).join('')}</ul>`:'';
  function paperSection(key,title,html) {return html?`<section class="paper-section" data-section="${esc(key)}"><h3>${esc(title)}</h3>${html}</section>`:'';}
  function renderStandardSection(key) {
    const source=arr(state.resume[key]);
    const items=RECENCY_SECTIONS.has(key)?C.sortByStartDate(source):source;let html='';
    if(key==='work')html=items.map(w=>`<article class="paper-entry">${titleLine([w.position,w.name].filter(Boolean).join(' · '),dateRange(w.startDate,w.endDate,true),w.location)}${w.summary?`<p>${paragraph(w.summary)}</p>`:''}${bulletList(w.highlights)}</article>`).join('');
    if(key==='projects')html=items.map(p=>`<article class="paper-entry">${titleLine(p.name,dateRange(p.startDate,p.endDate,true),p.role)}${p.url?`<p class="paper-link">${linkLabel(p.url,'项目链接')}</p>`:''}${p.summary?`<p>${paragraph(p.summary)}</p>`:''}${bulletList(p.highlights)}</article>`).join('');
    if(key==='education')html=items.map(e=>`<article class="paper-entry">${titleLine(e.institution,dateRange(e.startDate,e.endDate,true),[e.studyType,e.area,e.score].filter(Boolean).join(' · '))}${e.summary?`<p>${paragraph(e.summary)}</p>`:''}${arr(e.certificates).filter(Boolean).length?`<p class="education-certificates"><strong>相关证书：</strong>${arr(e.certificates).filter(Boolean).map(esc).join('；')}</p>`:''}</article>`).join('');
    if(state.resume.meta.design.template==='ribbon'&&key==='work')html=items.map(w=>`<article class="paper-entry"><div class="ribbon-entry-title"><time>${esc(dateRange(w.startDate,w.endDate,true))}</time><strong>${esc(w.name||'')}</strong><strong>${esc(w.position||'')}</strong></div>${w.location?`<div class="paper-entry-sub">${esc(w.location)}</div>`:''}${w.summary?`<p>${paragraph(w.summary)}</p>`:''}${bulletList(w.highlights)}</article>`).join('');
    if(state.resume.meta.design.template==='ribbon'&&key==='projects')html=items.map(p=>`<article class="paper-entry"><div class="ribbon-entry-title"><time>${esc(dateRange(p.startDate,p.endDate,true))}</time><strong>${esc(p.name||'')}</strong><strong>${esc(p.role||'')}</strong></div>${p.url?`<p class="paper-link">${linkLabel(p.url,'项目链接')}</p>`:''}${p.summary?`<p>${paragraph(p.summary)}</p>`:''}${bulletList(p.highlights)}</article>`).join('');
    if(state.resume.meta.design.template==='ribbon'&&key==='education')html=items.map(e=>`<article class="paper-entry"><div class="ribbon-entry-title"><time>${esc(dateRange(e.startDate,e.endDate,true))}</time><strong>${esc(e.institution||'')}</strong><strong>${esc([e.area,e.studyType].filter(Boolean).join('（')+(e.area&&e.studyType?'）':''))}</strong></div>${e.score?`<div class="paper-entry-sub">${esc(e.score)}</div>`:''}${e.summary?`<p>${paragraph(e.summary)}</p>`:''}${arr(e.certificates).filter(Boolean).length?`<p class="education-certificates"><strong>相关证书：</strong>${arr(e.certificates).filter(Boolean).map(esc).join('；')}</p>`:''}</article>`).join('');
    if(key==='skills')html=items.map(s=>`<div class="paper-skills"><strong>${esc(s.name||'技能')}</strong><span>${esc(arr(s.keywords).join(' · '))}${s.level?` <i>${esc(s.level)}</i>`:''}</span></div>`).join('');
    if(key==='certificates')html=items.map(x=>`<article class="paper-entry">${titleLine(x.name,formatDate(x.date),x.issuer)}${x.url?`<p class="paper-link">${linkLabel(x.url,'查看证书')}</p>`:''}${x.summary?`<p>${paragraph(x.summary)}</p>`:''}</article>`).join('');
    if(key==='languages')html=items.map(x=>`<article class="paper-entry">${titleLine(x.language,x.proficiency,x.certificate)}${x.summary?`<p>${paragraph(x.summary)}</p>`:''}</article>`).join('');
    if(key==='awards')html=items.map(x=>`<article class="paper-entry">${titleLine(x.title,formatDate(x.date),x.issuer)}${x.summary?`<p>${paragraph(x.summary)}</p>`:''}</article>`).join('');
    if(key==='publications')html=items.map(x=>`<article class="paper-entry">${titleLine(x.title,formatDate(x.date),x.publisher)}${x.url?`<p class="paper-link">${linkLabel(x.url,'查看作品')}</p>`:''}${x.summary?`<p>${paragraph(x.summary)}</p>`:''}</article>`).join('');
    if(key==='links')html=items.map(x=>`<article class="paper-entry">${titleLine(x.label,'',x.summary)}${x.url?`<p class="paper-link">${linkLabel(x.url,x.url.replace(/^https?:\/\//,''))}</p>`:''}</article>`).join('');
    if(key==='volunteer')html=items.map(x=>`<article class="paper-entry">${titleLine([x.position,x.organization].filter(Boolean).join(' · '),dateRange(x.startDate,x.endDate,true))}${x.summary?`<p>${paragraph(x.summary)}</p>`:''}${bulletList(x.highlights)}</article>`).join('');
    if(key==='skills'&&state.resume.meta.design.skillStyle==='chips')html=items.map(s=>`<div class="paper-skills"><strong>${esc(s.name||'技能')}</strong><span class="skill-tags">${arr(s.keywords).map(x=>`<span>${esc(x)}</span>`).join('')}</span></div>`).join('');
    return paperSection(key,MODULES[key].title,html);
  }
  function renderCustomSection(key) {
    const custom=state.resume.customSections.find(x=>`custom:${x.id}`===key);if(!custom)return '';
    let html=custom.body?`<p class="paper-custom-body">${paragraph(custom.body)}</p>`:'';
    html+=arr(custom.items).map(item=>`<article class="paper-custom-item">${titleLine(item.title,item.date,item.subtitle)}${item.content?`<p>${paragraph(item.content)}</p>`:''}${item.url?`<p>${linkLabel(item.url,item.url)}</p>`:''}</article>`).join('');
    return paperSection(key,custom.title,html);
  }
  function isImageData(value){return typeof value==='string'&&/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(value)&&value.length<2200000;}
  function renderPaper() {
    const r=state.resume,b=r.basics||{},design=normalizeDesign(r.meta.design||{});
    const hiddenFields=new Set(r.meta.hiddenBasicFields);
    const visibleFields=r.meta.basicFieldOrder.filter(key=>!hiddenFields.has(key));
    const fieldValue=key=>{const value=basicFieldValue(r,key);return value==null?'':String(value);};
    const basicValue=key=>{const value=fieldValue(key);if(!value)return '';return key==='phone'?`<a href="tel:${esc(value.replace(/[^+\d]/g,''))}">${esc(value)}</a>`:key==='email'?`<a href="mailto:${esc(value)}">${esc(value)}</a>`:key==='url'?linkLabel(value,value.replace(/^https?:\/\//,'')):esc(value);};
    const photo=design.showPhoto&&isImageData(b.image)?`<div class="paper-photo"><img src="${b.image}" alt="${esc(b.name||'个人照片')}"></div>`:'';
    const ribbonFields=visibleFields.filter(key=>fieldValue(key)||BASIC_ALWAYS_SHOWN.has(key)).map(key=>`<div data-basic-field="${esc(key)}"><b>${esc(basicFieldLabel(key))}：</b>${basicValue(key)}</div>`).join('');
    const normalFields=visibleFields.filter(key=>fieldValue(key)).map(key=>key==='name'?`<div class="paper-name" data-basic-field="name">${basicValue(key)}</div>`:key==='label'?`<div class="paper-title" data-basic-field="label">${basicValue(key)}</div>`:`<span class="basic-inline-field" data-basic-field="${esc(key)}">${esc(basicFieldLabel(key))}：${basicValue(key)}</span>`).join('');
    const header=design.template==='ribbon'?`<header class="paper-header ribbon-header" data-section="basics"><h3 class="ribbon-heading">基本信息</h3><div class="ribbon-header-content"><div class="ribbon-contact">${ribbonFields}</div>${photo}</div></header>`:`<header class="paper-header" data-section="basics"><div class="paper-identity basic-ordered">${normalFields}</div>${photo}</header>`;
    const summary=b.summary&&!hiddenFields.has(SUMMARY_KEY)?`<div class="paper-summary">${paragraph(b.summary)}</div>`:'';
    const hidden=new Set(arr(r.meta.hiddenSections));
    const sections=currentSectionOrder().filter(key=>!hidden.has(key)).map(key=>MODULES[key]?renderStandardSection(key):renderCustomSection(key)).filter(Boolean);
    let body='';
    if(design.layout==='single')body=`<div class="paper-body">${sections.join('')}</div>`;
    else {
      const asideKeys=new Set(['skills','education','languages','certificates','links']);
      const aside=sections.filter(section=>asideKeys.has(section.match(/data-section="([^"]+)"/)?.[1]));
      const main=sections.filter(section=>!asideKeys.has(section.match(/data-section="([^"]+)"/)?.[1]));
      body=aside.length&&main.length?`<div class="paper-grid"><aside class="paper-aside">${aside.join('')}</aside><div class="paper-main">${main.join('')}</div></div>`:`<div class="paper-body">${sections.join('')}</div>`;
    }
    const paper=$('resume-paper');
    paper.innerHTML=header+summary+body;
    paper.className=`paper template-${design.template} layout-${design.layout} header-${design.headerAlign} heading-${design.headingStyle} skill-style-${design.skillStyle}`;
    paper.style.setProperty('--paper-accent',design.accent);
    paper.style.setProperty('--resume-font',FONT_STACKS[design.fontFamily]);
    paper.style.setProperty('--resume-font-size',`${design.fontSize}pt`);
    paper.style.setProperty('--resume-line-height',String(design.lineHeight));
    paper.style.setProperty('--resume-section-gap',`${design.sectionGap}px`);
    paper.style.setProperty('--resume-page-padding',`${design.pageMargin}mm`);
    paper.style.setProperty('--resume-ink','#26363c');
    $('print-page-style').textContent='@page{size:A4;margin:0}';
    schedulePagination();
    $('completion-value').textContent=C.completion(r)+'%';
  }
  function currentCustomCSS() {
    const result=validateCustomCSS(state.resume.meta.design.customCSS||'');
    if (!result.ok) return '';
    return result.css.replace(/([^{}]+)(\{[^{}]*\})/g, (_, selectors, rule) => {
      const pagedSelectors = selectors.replace(/(^|,)(\s*)(#resume-paper|\.paper)\s*>\s*/g,
        '$1$2$3 > :where(.page-content) > ');
      const scope = selectors + (pagedSelectors === selectors ? '' : ',' + pagedSelectors);
      return scope.replace(/(^|,)(\s*)#resume-paper\b/g, '$1$2:is(#resume-paper, .paper.paged-paper)') + rule;
    });
  }
  const validateCustomCSS=C.validateCustomCSS;
  function schedulePagination() {
    const revision = ++pageRevision;
    if (!window.ResumePagination) return;
    pdfTask = null;
    if (layoutFrame !== undefined) {
      window.cancelAnimationFrame(layoutFrame);
      settleLayout(null);
    }
    $('page-estimate').textContent = '正在排版';
    layoutTask = new Promise(resolve => {
      settleLayout = resolve;
      layoutFrame = window.requestAnimationFrame(() => {
        layoutFrame = undefined;
        const measure = $('paper-measure');
        const style = $('custom-resume-css');
        const previousCSS = style.textContent;
        const customCSS = currentCustomCSS();
        try {
          style.textContent = customCSS;
          const pages = window.ResumePagination.paginate($('resume-paper'), measure);
          const html = pages.map(page => page.outerHTML).join('');
          showPages(pages);
          $('page-estimate').textContent = `共 ${pages.length} 页`;
          if (!pdfBusy) $('pdf-preview-status').textContent = '';
          resolve({revision, html, count: pages.length, customCSS});
        } catch (error) {
          style.textContent = previousCSS;
          $('page-estimate').textContent = '分页失败';
          $('pdf-preview-status').textContent = error.message;
          resolve(null);
        } finally {
          measure.replaceChildren();
        }
      });
    });
  }

  function showPages(pages) {
    const viewport = $('paper-scroll');
    const container = $('paper-pages');
    const viewportTop = viewport.getBoundingClientRect().top;
    const oldSheets = [...container.children];
    const anchor = oldSheets.findIndex(sheet => sheet.getBoundingClientRect().bottom > viewportTop);
    const oldBounds = oldSheets[anchor]?.getBoundingClientRect();
    const offset = oldBounds ? (viewportTop - oldBounds.top) / oldBounds.height : 0;
    const sheets = pages.map((page, index) => {
      const sheet = document.createElement('section');
      sheet.className = 'page-sheet';
      const caption = document.createElement('p');
      caption.className = 'page-caption';
      caption.textContent = `第 ${index + 1} 页 / 共 ${pages.length} 页`;
      sheet.setAttribute('aria-label', caption.textContent);
      sheet.append(page, caption);
      return sheet;
    });
    container.replaceChildren(...sheets);
    fitPaper();
    const bounds = sheets[Math.min(anchor, sheets.length - 1)]?.getBoundingClientRect();
    if (bounds) viewport.scrollTop += bounds.top - viewportTop + bounds.height * offset;
  }

  function fitPaper() {
    const scroll=$('paper-scroll'),paper=$('paper-pages');
    const auto=Math.min(1,Math.max(.35,(scroll.clientWidth-34)/794));
    const zoom=manualZoom==null?auto:Math.min(1.35,Math.max(.4,manualZoom));
    paper.style.setProperty('--page-zoom',zoom.toFixed(3));
    $('zoom-value').textContent=manualZoom==null?'自动':`${Math.round(zoom*100)}%`;
  }
  window.addEventListener('resize',fitPaper);

  function renderDesignControls() {
    const d=normalizeDesign(state.resume.meta.design);
    $('quick-section-gap').value=d.sectionGap;$('quick-section-value').textContent=`${d.sectionGap}px`;$('quick-line-height').value=d.lineHeight;$('quick-line-value').textContent=d.lineHeight.toFixed(2);$('quick-page-margin').value=[12,14,16,18,21].indexOf(d.pageMargin);$('quick-margin-value').textContent=`${d.pageMargin}mm`;
    $('accent-color').value=d.accent;$('font-family').value=d.fontFamily;$('font-size').value=d.fontSize;$('line-height').value=d.lineHeight;$('section-gap').value=d.sectionGap;$('page-margin').value=String(d.pageMargin);$('layout-style').value=d.layout;$('header-align').value=d.headerAlign;$('skill-style').value=d.skillStyle;$('heading-style').value=d.headingStyle;$('show-photo').checked=d.showPhoto;$('custom-css').value=d.customCSS;
    $('font-size-value').textContent=d.fontSize.toFixed(1);$('line-height-value').textContent=d.lineHeight.toFixed(2);$('section-gap-value').textContent=d.sectionGap;
    $all('[data-template]').forEach(button=>button.classList.toggle('selected',button.dataset.template===d.template));
    const validation=validateCustomCSS(d.customCSS);$('css-status').textContent=validation.ok?'CSS 将实时应用于预览与 HTML 导出。':validation.error;$('css-status').classList.toggle('error',!validation.ok);
  }
  function updateDesign(key,value,rerender=true) {
    const current=normalizeDesign(state.resume.meta.design);
    current[key]=value;
    state.resume.meta.design=normalizeDesign(current);
    save();renderDesignControls();if(rerender)renderPaper();
  }
  function setPanel(panel) {
    if(!['content','design','structure'].includes(panel))return;
    activePanel=panel;
    $all('.workspace-tab').forEach(btn=>{const active=btn.dataset.panel===panel;btn.classList.toggle('active',active);btn.setAttribute('aria-selected',String(active));});
    $all('.editor-panel').forEach(el=>{const active=el.id===`${panel}-panel`;el.hidden=!active;el.classList.toggle('active',active);});
    if(panel==='design')renderDesignControls();if(panel==='structure')renderSectionNavigation();
  }
  function renderVersionControls() {
    const select=$('resume-version-select');
    select.innerHTML='<option value="__master__">基础简历</option>'+state.variants.map(v=>`<option value="${esc(v.id)}">${esc(v.name)}</option>`).join('');
    select.value=state.activeVariantId&&state.variants.some(v=>v.id===state.activeVariantId)?state.activeVariantId:'__master__';
    $('delete-version').hidden=!state.activeVariantId;
    $('set-master').hidden=!state.activeVariantId;
  }
  function switchVersion(id) {
    const variant=state.variants.find(v=>v.id===id);state.activeVariantId=variant?.id||null;
    state.resume=C.clone(variant?variant.resume:state.masterResume);
    activeSection='basics';save();renderVersionControls();renderEditor();renderPaper();renderDesignControls();toast(variant?`已切换到「${variant.name}」`:'已切换到基础简历');
  }
  function saveAsVersion(name) {
    const cleanName=clean(name).slice(0,80);if(!cleanName){toast('请填写版本名称。',true);return;}
    const variant = makeVariant(cleanName, state.resume);
    state.variants.unshift(variant);state.activeVariantId=variant.id;save();renderVersionControls();toast('已另存为独立简历版本。');
  }
  function makeVariant(name, resume) {
    const now = new Date().toISOString();
    return {id: `resume-${Date.now()}-${Math.random().toString(36).slice(2,7)}`, name, resume: C.clone(resume), createdAt: now, updatedAt: now};
  }
  function setCurrentAsMaster() {
    if(!state.activeVariantId)return;
    const variant=state.variants.find(x=>x.id===state.activeVariantId);if(!variant)return;
    askConfirm('将当前版本设为基础简历？',`「${variant.name}」将成为新的基础简历；其他版本会保留。`,()=>{state.masterResume=C.clone(state.resume);state.activeVariantId=null;save();renderVersionControls();toast('当前版本已设为基础简历。');});
  }
  function deleteCurrentVersion() {
    if(!state.activeVariantId)return;const v=state.variants.find(x=>x.id===state.activeVariantId);if(!v)return;
    askConfirm('删除这份简历版本？',`将删除「${v.name}」。基础简历和其他版本不会受到影响。`,()=>{state.variants=state.variants.filter(x=>x.id!==v.id);switchVersion('__master__');toast('简历版本已删除。');});
  }
  function askConfirm(title,body,callback,offerBackup=false) {
    $('dialog-title').textContent=title;$('dialog-body').textContent=body;
    $('dialog-backup').hidden = !offerBackup;
    const dialog = $('confirm-dialog');
    dialog.returnValue = '';
    dialog.onclose = () => { if (dialog.returnValue === 'ok') callback(); };
    dialog.showModal();
  }
  function download(name,content,mime) {
    const blob = content instanceof Blob ? content : new Blob([content], {type: `${mime || 'application/octet-stream'};charset=utf-8`});
    const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2500);
  }
  function exportResumeJSON() {download('resume.json',JSON.stringify(state.resume,null,2),'application/json');toast('已导出简历 JSON。');}
  function backupWorkspace() {download('resume-studio-v3-backup.json',JSON.stringify(workspaceSnapshot(),null,2),'application/json');toast('已备份全部简历版本。');}
  function chooseExportName(){
    const b=state.resume.basics||{};
    const suggested=[b.experience,b.label,b.name].map(clean).filter(Boolean).join('-')||'个人简历';
    const value=window.prompt('请输入投递简历文件名（无需扩展名）',state.resume.meta.exportFilename||suggested);
    if(value===null)return null;
    const name=String(value).trim().replace(/\.(?:pdf|html)$/i,'').replace(/[\\/:*?"<>|\x00-\x1f]/g,'-').replace(/[.\s]+$/g,'').slice(0,100);
    if(!name){toast('文件名不能为空。',true);return null;}
    state.resume.meta.exportFilename=name;save();return name;
  }
  async function exportHTML() {
    try {
      const filename=chooseExportName();if(!filename)return;
      const validation=validateCustomCSS($('custom-css').value);if(!validation.ok)throw new Error(validation.error);
      const paper=$('resume-paper').cloneNode(true);
      paper.removeAttribute('hidden');
      const name = esc(state.resume.basics?.name||'个人简历');
      const response=await fetch('/resume.css',{cache:'no-store'});if(!response.ok)throw new Error('无法读取简历样式文件。');
      const css=await response.text();
      const custom=validation.css?`<style>${validation.css.replace(/<\/style/gi,'')}</style>`:'';
      const html=`<!doctype html>\n<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="${name}的 HTML 简历"><title>${name} - Resume</title><style>${css}\n.resume-web-wrap{max-width:210mm;margin:24px auto;padding:0 14px}@media(max-width:720px){.resume-web-wrap{padding:0}.paper{width:100%;min-height:0;padding:8mm!important;box-shadow:none!important}.paper-header{gap:10px}.paper-name{font-size:2em}.paper-grid{grid-template-columns:1fr!important}.paper-aside{min-height:0!important}}@page{size:A4;margin:0}@media print{.resume-web-wrap{margin:0;padding:0}.paper{width:auto!important;min-height:0!important;padding:var(--resume-page-padding)!important;box-decoration-break:clone;-webkit-box-decoration-break:clone;box-shadow:none!important}.template-executive .paper-header{margin:0 0 var(--resume-section-gap);padding:10mm}}</style>${custom}</head><body><main class="resume-web-wrap">${paper.outerHTML}</main></body></html>`;
      download(`${filename}.html`,html,'text/html');toast('已导出独立 HTML 简历，可离线打开。');
    } catch(error) {toast(`HTML 导出失败：${error.message}`,true);}
  }
  async function generatePdf(layout) {
    const styles = await fetch('/resume.css', {cache: 'no-store'});
    if (!styles.ok) throw new Error('无法读取简历样式');
    const css = await styles.text();
    const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><style>${css}</style><style>${layout.customCSS}</style></head><body>${layout.html}</body></html>`;
    const result = await fetch('/preview-pdf', {
      method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({html})
    });
    if (!result.ok) throw new Error(await result.text());
    if (Number(result.headers.get('X-PDF-Pages')) !== layout.count) {
      throw new Error('生成的 PDF 页数与编辑区不同，请重试。');
    }
    return result.blob();
  }

  async function handlePdf(view) {
    if (pdfBusy) return;
    const filename = view ? null : chooseExportName();
    if (!view && !filename) return;
    const revision = pageRevision;
    pdfBusy = true;
    $('pdf-preview-status').textContent = '正在生成 PDF…';
    try {
      const layout = await layoutTask;
      if (revision !== pageRevision) throw new Error('简历已更新，请重试。');
      if (!layout) throw new Error('当前分页无法导出，请先检查排版。');
      pdfTask ??= generatePdf(layout);
      const blob = await pdfTask;
      if (layout.revision !== pageRevision) throw new Error('简历已更新，请重试。');
      if (view) {
        pdfUrl = URL.createObjectURL(blob);
        $('pdf-frame').src = pdfUrl + '#view=Fit';
        $('pdf-dialog').showModal();
      } else {
        download(`${filename}.pdf`, blob);
        toast('已生成 PDF。');
      }
      $('pdf-preview-status').textContent = '';
    } catch (error) {
      if (revision === pageRevision) pdfTask = null;
      $('pdf-preview-status').textContent = error.message;
      toast(`PDF 生成失败：${error.message}`, true);
    } finally {
      pdfBusy = false;
    }
  }
  const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  function isResumeDocument(value) {
    if (!isRecord(value)) return false;
    const sections = [...Object.keys(MODULES), 'customSections'];
    if ('basics' in value && !isRecord(value.basics)) return false;
    if ('meta' in value && !isRecord(value.meta)) return false;
    if (!sections.every(key => !(key in value) ||
      (Array.isArray(value[key]) && value[key].every(isRecord)))) return false;
    if ([value.basics, ...sections.flatMap(key => value[key] || [])]
      .some(item => item?.url && typeof item.url !== 'string')) return false;
    return 'basics' in value || sections.some(key => key in value);
  }
  function parseWorkspaceBackup(value) {
    if (!isRecord(value) || !isResumeDocument(value.resume) ||
        ('masterResume' in value && value.masterResume !== null && !isResumeDocument(value.masterResume))) {
      throw new Error('备份中的简历数据无效。');
    }
    const ids = new Set();
    if ('variants' in value && (!Array.isArray(value.variants) || !value.variants.every(variant => {
      if (!isRecord(variant) || !['string', 'number'].includes(typeof variant.id) ||
          !String(variant.id).trim() || ids.has(String(variant.id)) || !isResumeDocument(variant.resume)) return false;
      ids.add(String(variant.id));
      return true;
    }))) throw new Error('备份中的简历版本无效或存在重复编号。');
    return migrateSaved(value);
  }
  function replaceWorkspace(workspace, message) {
    const updatedAt=nextWorkspaceTimestamp();
    try {
      persistWorkspace(workspace,updatedAt);
    } catch {
      toast('写入工作区失败，当前简历已保留。请检查浏览器存储空间后重试。', true);
      return;
    }
    state = workspace;
    workspaceUpdatedAt=updatedAt;
    workspaceReadFailed = false;
    activeSection = 'basics';
    draftSaved=true;
    markWorkspaceChanged();
    renderVersionControls();
    renderEditor();
    renderDesignControls();
    renderPaper();
    toast(message);
  }
  async function importFile(input,kind) {
    const file=input.files?.[0];if(!file)return;
    try {
      if(file.size>20_000_000)throw new Error('文件超过 20 MB 限制。');
      const parsed=JSON.parse(await file.text());
      if(kind==='resume') {
        if (!isResumeDocument(parsed)) throw new Error('文件中没有有效的单份简历数据。');
        if (workspaceReadFailed) throw new Error('当前工作区读取失败，请先恢复工作区备份。');
        const resume = normalizeResume(parsed);
        const name = clean(file.name.replace(/\.json$/i, '')).slice(0, 80) || clean(resume.basics.name) || '导入的简历';
        const variant = makeVariant(name, resume);
        replaceWorkspace({...state, resume, variants: [variant, ...state.variants], activeVariantId: variant.id}, '已导入为独立简历版本。');
      } else {
        const workspace = parseWorkspaceBackup(parsed);
        askConfirm('恢复整个工作区？',
          `将替换当前基础简历及 ${state.variants.length} 个版本。备份包含基础简历及 ${workspace.variants.length} 个版本。`,
          () => replaceWorkspace(workspace, '已恢复整个工作区。'), true);
      }
    } catch(error) {toast(`导入失败：${error.message}`,true);} finally {input.value='';}
  }
  function resetExample() {
    askConfirm('恢复初始简历？','将用初始简历替换当前基础简历与全部版本。',
      () => replaceWorkspace(createDefaultState(), '已恢复初始简历。'), true);
  }
  function handleFieldInput(event) {
    const el=event.target.closest('[data-path]');if(!el)return;
    let value=el.value;
    if(el.dataset.convert==='lines')value=C.lines(value);
    if(el.dataset.convert==='commas')value=value.split(/[,，、\n]+/).map(x=>x.trim()).filter(Boolean);
    setPath(el.dataset.path,value);save();
    if(el.dataset.path.includes('customSections')&&el.dataset.path.endsWith('.title'))renderSectionNavigation();
    renderPaper();
  }
  function handleEditorClick(event) {
    const basic=event.target.closest('[data-basic-toggle],[data-basic-move]');
    if(basic?.dataset.basicToggle){const key=basic.dataset.basicToggle;const hidden=new Set(state.resume.meta.hiddenBasicFields);if(hidden.has(key))hidden.delete(key);else hidden.add(key);state.resume.meta.hiddenBasicFields=[...hidden];save();renderEditor();renderPaper();const settings=$('edit-section').querySelector?.('.basic-field-settings');if(settings)settings.open=true;return;}
    if(basic?.dataset.basicMove&&!basic.disabled){state.resume.meta.basicFieldOrder=C.moveItem(state.resume.meta.basicFieldOrder,basic.dataset.basicMove,Number(basic.dataset.direction));save();renderEditor();renderPaper();const settings=$('edit-section').querySelector?.('.basic-field-settings');if(settings)settings.open=true;return;}
    const addBasic=event.target.closest('[data-add-basic-field]');if(addBasic){addBasicField();const settings=$('edit-section').querySelector?.('.basic-field-settings');if(settings)settings.open=true;return;}
    const delBasic=event.target.closest('[data-delete-basic]');if(delBasic){deleteBasicField(delBasic.dataset.deleteBasic);return;}
    const restoreBasic=event.target.closest('[data-restore-basic]');if(restoreBasic){restoreBasicField(restoreBasic.dataset.restoreBasic);return;}
    const add=event.target.closest('[data-add-section]');if(add){addItem(add.dataset.addSection);return;}
    const del=event.target.closest('[data-delete-section]');if(del){askConfirm('删除这条简历记录？','该条目将从当前简历版本中删除。',()=>{state.resume[del.dataset.deleteSection].splice(Number(del.dataset.deleteIndex),1);save();renderEditor();renderPaper();});return;}
    const addCustom=event.target.closest('[data-add-custom-entry]');if(addCustom){const index=Number(addCustom.dataset.addCustomEntry);state.resume.customSections[index].items.push({title:'',subtitle:'',date:'',url:'',content:''});save();renderEditor();renderPaper();return;}
    const delCustomEntry=event.target.closest('[data-delete-custom-entry]');if(delCustomEntry){const section=state.resume.customSections[Number(delCustomEntry.dataset.deleteCustomEntry)];section.items.splice(Number(delCustomEntry.dataset.index),1);save();renderEditor();renderPaper();return;}
    const removeCustom=event.target.closest('[data-remove-custom-section]');if(removeCustom){const index=Number(removeCustom.dataset.removeCustomSection);const section=state.resume.customSections[index];askConfirm('删除自定义模块？',`「${section.title}」及其内容将被删除。`,()=>{const key=`custom:${section.id}`;state.resume.customSections.splice(index,1);state.resume.meta.enabledSections=state.resume.meta.enabledSections.filter(x=>x!==key);state.resume.meta.hiddenSections=state.resume.meta.hiddenSections.filter(x=>x!==key);state.resume.meta.sectionOrder=state.resume.meta.sectionOrder.filter(x=>x!==key);activeSection='basics';save();renderEditor();renderPaper();});}
  }
  function uploadPhoto(input) {
    const file=input.files?.[0];if(!file)return;
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)){toast('请选择 JPG、PNG 或 WebP 图片。',true);input.value='';return;}
    if(file.size>1_500_000){toast('照片超过 1.5 MB，请压缩后再上传。',true);input.value='';return;}
    const resume = state.resume;
    const reader=new FileReader();reader.onload=()=>{if(state.resume!==resume)return;if(!isImageData(reader.result)){toast('图片格式无法识别。',true);return;}resume.basics.image=reader.result;save();renderEditor();renderPaper();toast('照片已添加到当前简历。');};reader.onerror=()=>toast('照片读取失败。',true);reader.readAsDataURL(file);
  }
  function wire() {
    $all('.workspace-tab').forEach(button=>button.addEventListener('click',()=>setPanel(button.dataset.panel)));
    $('section-tabs').addEventListener('click',event=>{const button=event.target.closest('[data-section]');if(!button)return;activeSection=button.dataset.section;renderEditor();});
    $('section-tabs').addEventListener('dragstart',event=>{const tab=event.target.closest('[data-section]');if(!tab||tab.dataset.section==='basics')return;draggedSection=tab.dataset.section;tab.classList.add('is-dragging');if(event.dataTransfer){event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',draggedSection);}});
    $('section-tabs').addEventListener('dragover',event=>{const tab=event.target.closest('[data-section]');if(!tab||!draggedSection||tab.dataset.section==='basics'||tab.dataset.section===draggedSection)return;event.preventDefault();$('section-tabs').querySelectorAll('.is-drag-over').forEach(x=>x.classList.remove('is-drag-over'));tab.classList.add('is-drag-over');});
    $('section-tabs').addEventListener('drop',event=>{const tab=event.target.closest('[data-section]');if(!tab||!draggedSection||tab.dataset.section==='basics'||tab.dataset.section===draggedSection)return;event.preventDefault();const next=currentSectionOrder();const source=draggedSection;const from=next.indexOf(source);const to=next.indexOf(tab.dataset.section);if(from<0||to<0)return;next.splice(from,1);next.splice(to,0,source);draggedSection=null;updateSectionOrder(next);});
    $('section-tabs').addEventListener('dragend',()=>{draggedSection=null;$('section-tabs').querySelectorAll('.is-dragging,.is-drag-over').forEach(x=>x.classList.remove('is-dragging','is-drag-over'));});
    [['section-move-left',-1],['section-move-right',1]].forEach(([id,direction])=>$(id).addEventListener('click',()=>{
      const order=currentSectionOrder();
      if(!order.includes(activeSection))return;
      updateSectionOrder(C.moveItem(order,activeSection,direction),`${titleOf(activeSection)}已${direction<0?'左移':'右移'}`);
    }));
    $('edit-section').addEventListener('input',handleFieldInput);
    $('edit-section').addEventListener('dragstart',event=>{const row=event.target.closest('[data-basic-item]');if(!row||event.target.closest('button,input'))return;draggedBasicField=row.dataset.basicItem;row.classList.add('is-dragging');if(event.dataTransfer){event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',draggedBasicField);}});
    $('edit-section').addEventListener('dragover',event=>{const row=event.target.closest('[data-basic-item]');if(!row||!draggedBasicField||row.dataset.basicItem===draggedBasicField)return;event.preventDefault();$('edit-section').querySelectorAll('.basic-field-row.is-drag-over').forEach(x=>x.classList.remove('is-drag-over'));row.classList.add('is-drag-over');});
    $('edit-section').addEventListener('drop',event=>{const row=event.target.closest('[data-basic-item]');if(!row||!draggedBasicField||row.dataset.basicItem===draggedBasicField)return;event.preventDefault();const order=[...state.resume.meta.basicFieldOrder],from=order.indexOf(draggedBasicField),to=order.indexOf(row.dataset.basicItem);if(from<0||to<0)return;order.splice(from,1);order.splice(to,0,draggedBasicField);draggedBasicField=null;state.resume.meta.basicFieldOrder=order;save();renderEditor();renderPaper();const settings=$('edit-section').querySelector?.('.basic-field-settings');if(settings)settings.open=true;});
    $('edit-section').addEventListener('dragend',()=>{draggedBasicField=null;$('edit-section').querySelectorAll('.basic-field-row.is-dragging,.basic-field-row.is-drag-over').forEach(x=>x.classList.remove('is-dragging','is-drag-over'));});
    $('edit-section').addEventListener('change',event=>{
      if(event.target.id==='photo-file'){uploadPhoto(event.target);return;}
      const rename=event.target.closest?.('[data-basic-rename]');
      if(!rename)return;
      renameBasicField(rename.dataset.basicRename,rename.value);save();renderEditor();renderPaper();
      const settings=$('edit-section').querySelector?.('.basic-field-settings');if(settings)settings.open=true;
    });
    $('edit-section').addEventListener('click',event=>{if(event.target.id==='remove-photo'){delete state.resume.basics.image;save();renderEditor();renderPaper();toast('已移除个人照片。');}else handleEditorClick(event);});
    $('module-library').addEventListener('click',event=>{const button=event.target.closest('[data-add-module]');if(button&&!button.disabled)addModule(button.dataset.addModule);});
    $('add-custom-section').addEventListener('click',addCustomSection);
    $('section-order-list').addEventListener('click',event=>{
      const toggle=event.target.closest('[data-toggle-visibility]');if(toggle){toggleVisibility(toggle.dataset.toggleVisibility);return;}
      const move=event.target.closest('[data-order-move]');if(move&&!move.disabled){const next=C.moveItem(currentSectionOrder(),move.dataset.orderSection,Number(move.dataset.orderMove));updateSectionOrder(next,`${titleOf(move.dataset.orderSection)}已${Number(move.dataset.orderMove)<0?'上移':'下移'}`);}
    });
    $('section-order-list').addEventListener('dragstart',event=>{const row=event.target.closest('[data-order-item]');if(!row)return;draggedSection=row.dataset.orderItem;row.classList.add('is-dragging');if(event.dataTransfer){event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',draggedSection);}});
    $('section-order-list').addEventListener('dragover',event=>{const row=event.target.closest('[data-order-item]');if(!row||!draggedSection||row.dataset.orderItem===draggedSection)return;event.preventDefault();$('section-order-list').querySelectorAll('.is-drag-over').forEach(x=>x.classList.remove('is-drag-over'));row.classList.add('is-drag-over');});
    $('section-order-list').addEventListener('drop',event=>{const row=event.target.closest('[data-order-item]');if(!row||!draggedSection||row.dataset.orderItem===draggedSection)return;event.preventDefault();const next=currentSectionOrder();const source=draggedSection;next.splice(next.indexOf(source),1);next.splice(next.indexOf(row.dataset.orderItem),0,source);draggedSection=null;updateSectionOrder(next);});
    $('section-order-list').addEventListener('dragend',()=>{draggedSection=null;$('section-order-list').querySelectorAll('.is-dragging,.is-drag-over').forEach(x=>x.classList.remove('is-dragging','is-drag-over'));});
    $('template-gallery').addEventListener('click',event=>{const button=event.target.closest('[data-template]');if(!button)return;const template=button.dataset.template;if(template==='ribbon'){state.resume.meta.design={...normalizeDesign(state.resume.meta.design),...DEFAULT_DESIGN,customCSS:state.resume.meta.design.customCSS||''};save();}else{const layout=template==='sidebar'?'sidebar':template==='editorial'?'two-column':state.resume.meta.design.layout;updateDesign('template',template,false);if(template==='sidebar'||template==='editorial')updateDesign('layout',layout,false);}renderDesignControls();renderPaper();});
    $('accent-color').addEventListener('input',event=>updateDesign('accent',event.target.value));
    $('font-family').addEventListener('change',event=>updateDesign('fontFamily',event.target.value));
    $('font-size').addEventListener('input',event=>updateDesign('fontSize',Number(event.target.value)));
    $('line-height').addEventListener('input',event=>updateDesign('lineHeight',Number(event.target.value)));
    $('section-gap').addEventListener('input',event=>updateDesign('sectionGap',Number(event.target.value)));
    $('page-margin').addEventListener('change',event=>updateDesign('pageMargin',Number(event.target.value)));
    $('layout-style').addEventListener('change',event=>updateDesign('layout',event.target.value));
    $('header-align').addEventListener('change',event=>updateDesign('headerAlign',event.target.value));
    $('skill-style').addEventListener('change',event=>updateDesign('skillStyle',event.target.value));
    $('heading-style').addEventListener('change',event=>updateDesign('headingStyle',event.target.value));
    $('show-photo').addEventListener('change',event=>updateDesign('showPhoto',event.target.checked));
    $('color-presets').addEventListener('click',event=>{const button=event.target.closest('[data-color]');if(button)updateDesign('accent',button.dataset.color);});
    $('custom-css').addEventListener('input',event=>{
      const result=validateCustomCSS(event.target.value);$('css-status').textContent=result.ok?'CSS 校验通过，已同步到预览。':result.error;$('css-status').classList.toggle('error',!result.ok);
      if(result.ok){const d=normalizeDesign(state.resume.meta.design);d.customCSS=event.target.value;state.resume.meta.design=d;save();renderPaper();}
    });
    $('reset-design').addEventListener('click',()=>{state.resume.meta.design=normalizeDesign({});save();renderDesignControls();renderPaper();toast('已恢复默认视觉样式。');});
    $('resume-version-select').addEventListener('change',event=>switchVersion(event.target.value));
    $('save-version').addEventListener('click',()=>{$('version-name').value=`简历版本 ${new Date().toLocaleDateString('zh-CN')}`;$('version-dialog').showModal();$('version-name').focus();});
    $('version-dialog').addEventListener('close',()=>{if($('version-dialog').returnValue==='ok')saveAsVersion($('version-name').value);});
    $('delete-version').addEventListener('click',deleteCurrentVersion);
    $('set-master').addEventListener('click',setCurrentAsMaster);
    $('file-menu-toggle').addEventListener('click',()=>{$('file-menu').hidden=!$('file-menu').hidden;$('file-menu-toggle').setAttribute('aria-expanded',String(!$('file-menu').hidden));});
    $('save-workspace').addEventListener('click',()=>saveNow());
    document.addEventListener('keydown',event=>{
      if(!(event.ctrlKey||event.metaKey)||event.altKey||event.shiftKey)return;
      if(String(event.key).toLowerCase()!=='s')return;
      event.preventDefault();
      if (!event.repeat) saveNow();
    });
    document.addEventListener('click',event=>{if(!event.target.closest('.action-menu-wrap')){$('file-menu').hidden=true;$('file-menu-toggle').setAttribute('aria-expanded','false');}});
    $('import-json-trigger').addEventListener('click',()=>$('import-json').click());
    $('restore-workspace-trigger').addEventListener('click',()=>$('restore-workspace').click());
    $('import-json').addEventListener('change',event=>importFile(event.target,'resume'));
    $('restore-workspace').addEventListener('change',event=>importFile(event.target,'backup'));
    $('export-json').addEventListener('click',exportResumeJSON);
    $('backup-workspace').addEventListener('click',backupWorkspace);
    $('restore-example').addEventListener('click',resetExample);
    $('export-html').addEventListener('click',exportHTML);
    $('dialog-backup').addEventListener('click',backupWorkspace);
    $('top-print').addEventListener('click',() => handlePdf(false));
    $('stop-service').hidden = window.location.protocol === 'file:';
    $('stop-service').addEventListener('click', async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        const saved=await saveNow(false);
        if (!saved && !draftSaved && !workspaceReadFailed) {
          toast('简历尚未保存，请先保存或备份全部简历。',true);
          button.disabled=false;
          return;
        }
        const response = await fetch('/api/shutdown', { method: 'POST' });
        if (!response.ok) throw new Error();
        button.textContent = '服务已退出';
      } catch {
        toast('退出服务失败，请重试。', true);
        button.disabled = false;
      }
    });
    $('pdf-preview').addEventListener('click',() => handlePdf(true));
    $('pdf-dialog-download').addEventListener('click',() => handlePdf(false));
    $('pdf-dialog').addEventListener('close',() => {
      $('pdf-frame').removeAttribute('src');
      URL.revokeObjectURL(pdfUrl);
      pdfUrl = undefined;
    });
    $('quick-section-gap').addEventListener('input',event=>updateDesign('sectionGap',Number(event.target.value)));
    $('quick-line-height').addEventListener('input',event=>updateDesign('lineHeight',Number(event.target.value)));
    $('quick-page-margin').addEventListener('input',event=>updateDesign('pageMargin',[12,14,16,18,21][Number(event.target.value)]));
    $('zoom-out').addEventListener('click',()=>{manualZoom=Math.max(.4,(manualZoom??Math.min(1,($('paper-scroll').clientWidth-34)/794))-.1);fitPaper();});
    $('zoom-in').addEventListener('click',()=>{manualZoom=Math.min(1.35,(manualZoom??Math.min(1,($('paper-scroll').clientWidth-34)/794))+.1);fitPaper();});
    $('preview-fit').addEventListener('click',()=>{manualZoom=null;fitPaper();});
  }

  function renderWorkspace() {
    renderVersionControls();
    renderSectionNavigation();
    renderEditor();
    renderDesignControls();
    renderPaper();
  }
  async function restoreLocalWorkspace() {
    try {
      const response=await fetch('/api/workspace',{signal:AbortSignal.timeout(3000)});
      if (response.status===204) {
        if (!revision && hasBrowserWorkspace && workspaceUpdatedAt) markWorkspaceChanged();
        return;
      }
      if (!response.ok) return;
      const {workspace,file,savedAt}=await response.json();
      const diskWorkspace=parseWorkspaceBackup(workspace);
      const diskUpdatedAt=workspace.workspaceUpdatedAt||workspace.exportedAt||savedAt;
      if (revision) return;
      if (hasBrowserWorkspace && !workspaceReadFailed && !workspaceUpdatedAt) return;
      if (hasBrowserWorkspace && Date.parse(workspaceUpdatedAt)>Date.parse(diskUpdatedAt)) {
        markWorkspaceChanged();
        return;
      }
      state=diskWorkspace;
      workspaceUpdatedAt=diskUpdatedAt;
      workspaceReadFailed=false;
      saveBrowserDraft();
      renderWorkspace();
      paintSaveStatus('saved',`已保存 ${clockText(new Date(savedAt))}`,`已从 ${file} 恢复`);
    } catch {
      // 本机文件暂不可读时继续使用当前浏览器草稿。
    }
  }
  wire();
  renderWorkspace();
  document.fonts?.ready.then(() => schedulePagination());
  if (workspaceReadFailed) {
    paintSaveStatus('error','读取失败','恢复有效备份后可继续保存');
  } else {
    if (!hasBrowserWorkspace) workspaceUpdatedAt=null;
    syncActiveVariant();
    saveBrowserDraft();
    if (draftSaved) showBrowserSaved();
    else paintSaveStatus('error','草稿不可用',fileMode?'浏览器存储不可用，请备份全部简历':'浏览器存储不可用，仍可保存到本机文件');
  }
  if (!fileMode) {
    const shell=$('resume-app');
    shell.inert=true;
    workspaceReady=restoreLocalWorkspace().finally(()=>{shell.inert=false;});
  }
})();
