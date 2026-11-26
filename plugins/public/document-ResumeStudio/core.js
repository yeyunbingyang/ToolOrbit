/* Resume Studio V3.0 — small, framework-free resume data helpers. */
(function (root, factory) {
  const core = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = core;
  if (root) root.ResumeCore = core;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  const example = {
    basics:{name:'示例姓名',label:'高级前端工程师 / 产品工程师',email:'hello@example.com',phone:'',url:'https://example.com',location:{city:'上海'},summary:'6 年 Web 产品研发经验，关注工程质量、交互体验与业务结果。擅长 React、TypeScript 和前端架构，曾主导跨团队项目交付。以下内容均为演示示例，请使用真实经历替换。'},
    work:[{name:'云图科技（演示）',position:'高级前端工程师',location:'上海',startDate:'2022-06',endDate:'',summary:'负责 B 端业务工作台的前端架构与核心交付。',highlights:['主导 React + TypeScript 组件体系建设，减少重复开发工作。','设计前端性能监测流程，推动页面加载体验优化。']},{name:'星河网络（演示）',position:'前端工程师',location:'杭州',startDate:'2019-07',endDate:'2022-05',summary:'参与核心产品模块迭代和基础设施开发。',highlights:['参与工程化方案升级，完善自动化测试和持续集成流程。']}],
    projects:[{name:'智能业务仪表盘（演示）',role:'前端负责人',startDate:'2023-02',endDate:'2023-09',url:'',summary:'面向运营团队的数据可视化工作台。',highlights:['独立完成可复用图表模块和筛选交互。','协同产品、设计与后端完成需求交付。']}],
    education:[{institution:'某某大学（演示）',area:'计算机科学与技术',studyType:'本科',startDate:'2015-09',endDate:'2019-06',score:''}],
    skills:[{name:'前端开发',level:'',keywords:['JavaScript','TypeScript','React','HTML','CSS','Vue']},{name:'工程与协作',level:'',keywords:['Git','Node.js','性能优化','自动化测试','敏捷开发']}],
    meta:{version:'3.0',sectionOrder:['work','projects','education','skills'],enabledSections:['work','projects','education','skills'],design:{template:'modern',accent:'#237b72'}}
  };
  const clone=obj=>JSON.parse(JSON.stringify(obj));
  const esc=value=>String(value==null?'':value).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const clean=value=>String(value||'').trim();
  const arr=value=>Array.isArray(value)?value:[];
  const lines=value=>String(value||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  const shortDate=value=>/^[0-9]{4}(-[0-9]{2})?(-[0-9]{2})?$/.test(value||'')?String(value).replace('-','.'):esc(value||'');
  function normalizeResume(data){
    if(!data||typeof data!=='object'||Array.isArray(data))throw new Error('无效的简历 JSON：根节点必须是对象');
    const basics=data.basics&&typeof data.basics==='object'&&!Array.isArray(data.basics)?data.basics:{};
    const normalized={...data,basics:{...basics,location:basics.location&&typeof basics.location==='object'?basics.location:{}}};
    for(const key of ['work','education','skills','projects','certificates','languages','awards','publications','links','volunteer'])normalized[key]=arr(data[key]).filter(item=>item&&typeof item==='object'&&!Array.isArray(item)).map(item=>({...item}));
    normalized.customSections=arr(data.customSections).filter(item=>item&&typeof item==='object'&&!Array.isArray(item)).map(item=>({...item}));
    normalized.meta=data.meta&&typeof data.meta==='object'?{...data.meta}:{};
    return normalized;
  }
  function normalizeFlexibleSectionOrder(order,available,defaults=available){
    const allowed=new Set(arr(available).map(String));
    const result=[...new Set(arr(order).map(String).filter(key=>allowed.has(key)))];
    for(const key of arr(defaults).map(String))if(allowed.has(key)&&!result.includes(key))result.push(key);
    for(const key of allowed)if(!result.includes(key))result.push(key);
    return result;
  }
  function moveItem(order,key,offset){
    const next=arr(order).map(String);const from=next.indexOf(String(key));
    if(from<0||!Number.isInteger(offset))return next;
    const to=Math.max(0,Math.min(next.length-1,from+offset));if(from===to)return next;
    const [item]=next.splice(from,1);next.splice(to,0,item);return next;
  }
  function completion(resume){
    const b=resume?.basics||{};
    const checks=[b.name,b.label,b.email,b.phone,b.summary,arr(resume?.work).length,arr(resume?.projects).length,arr(resume?.education).length,arr(resume?.skills).length];
    return Math.round(checks.filter(Boolean).length/checks.length*100);
  }
  function validUrl(url){try{const parsed=new URL(url);return ['https:','http:'].includes(parsed.protocol)?parsed.href:'';}catch{return '';}}
  function validateCustomCSS(source){
    const css=String(source||'').replace(/\/\*[\s\S]*?\*\//g,'').trim();
    if(!css)return {ok:true,css:''};
    if(css.length>8000)return {ok:false,error:'CSS 最多 8,000 个字符。'};
    if(/@import|@font-face|@charset|url\s*\(|expression\s*\(|javascript\s*:|behavior\s*:|<|<\/style/i.test(css))return {ok:false,error:'为保护隐私与安全，CSS 不允许外部资源、脚本表达式或 HTML 标签。'};
    const rules=[...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
    if(!rules.length||css.replace(/([^{}]+)\{([^{}]*)\}/g,'').trim())return {ok:false,error:'CSS 格式不完整，请检查大括号。'};
    for(const match of rules){
      const selectors=match[1].split(',').map(x=>x.trim());
      if(!selectors.length||selectors.some(x=>!(/^(?:#resume-paper|\.paper(?:-[\w-]+)?)(?:[\s>+~.#:[\]\w="'-].*)?$/.test(x))))return {ok:false,error:'选择器必须限定在 #resume-paper 或 .paper 系列元素内。'};
      if(/(?:^|;)\s*(?:src|behavior|-moz-binding)\s*:/i.test(match[2]))return {ok:false,error:'CSS 属性包含不允许的内容。'};
    }
    return {ok:true,css};
  }
  function sortByStartDate(items){
    const dateKey=value=>{const m=/^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(String(value||'').trim());if(!m)return '';const month=Number(m[2]||1),day=Number(m[3]||1);if(month<1||month>12||day<1||day>31)return '';return `${m[1]}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;};
    return arr(items).map((item,index)=>({item,index,date:dateKey(item?.startDate)})).sort((a,b)=>b.date.localeCompare(a.date)||a.index-b.index).map(x=>x.item);
  }
  return {example,clone,esc,clean,arr,lines,shortDate,normalizeResume,normalizeFlexibleSectionOrder,moveItem,completion,validUrl,validateCustomCSS,sortByStartDate};
});
