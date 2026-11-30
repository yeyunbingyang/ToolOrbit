const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const C=require('../core.js');

function bootApp(stored, fetchImpl, readWorkspace=async()=>({ok:false,status:404}), protocol='http:'){
 class ElementMock{
  constructor(id=''){
   this.id=id;this.innerHTML='';this.textContent='';this.value='';this.checked=false;this.hidden=false;this.className='';this.dataset={};this.listeners={};this.attributes={};this.scrollHeight=1200;this.clientWidth=900;
   this.style={zoom:'',setProperty(){}};this.classList={toggle(){},add(){},remove(){}};
  }
  addEventListener(name,callback){(this.listeners[name]??=[]).push(callback)}
  setAttribute(name,value){this.attributes[name]=value}
  click(){} focus(){} showModal(){this.open=true} close(){this.open=false;this.onclose?.()}
 }
 const elements=new Map();
 const get=id=>{if(!elements.has(id))elements.set(id,new ElementMock(id));return elements.get(id)};
 const scroll=new ElementMock('paper-scroll');
 const document={getElementById:get,querySelector:selector=>selector==='.paper-scroll'?scroll:null,querySelectorAll:()=>[],listeners:{},addEventListener:ElementMock.prototype.addEventListener,createElement:()=>new ElementMock(),head:{appendChild(){}}};
 const localStorage={data:stored||{},getItem(key){return this.data[key]??null},setItem(key,value){this.data[key]=value}};
 const window={location:{protocol},ResumeCore:C,addEventListener(){},print(){}};
 let autoSave;
 const context={window,document,localStorage,console:{warn(){}},
  setTimeout(callback,delay){if(delay===1000){autoSave=callback;return 'auto';}return setTimeout(callback,delay);},
  clearTimeout(id){if(id==='auto')autoSave=undefined;else clearTimeout(id);},
  Date,Math,URL,Blob,AbortSignal,FileReader:function(){},
  fetch:(url,options)=>url==='/api/workspace'?readWorkspace():fetchImpl?.(url,options),navigator:{}};
 vm.runInNewContext(fs.readFileSync(require.resolve('../app.js'),'utf8'),context,{timeout:5000});
 return {get,localStorage,window,document,runAutoSave:()=>autoSave?.()};
}

test('编辑器启动后渲染简历预览并自动保存 V3.0 工作区',()=>{
 const {get,localStorage}=bootApp();
 assert.match(get('resume-paper').innerHTML,/paper-header/);
 assert.match(get('resume-paper').className,/template-ribbon/);
 assert.match(get('resume-paper').innerHTML,/ribbon-heading/);
 assert.match(get('section-tabs').innerHTML,/基本信息/);
 assert.ok(localStorage.data['resume-studio-v3.0-workspace']);
});

test('编辑器启动时不打开 PDF 对话框',()=>{
 const {get}=bootApp();
 assert.ok(!get('pdf-dialog').open);
 assert.equal(get('pdf-frame').src,undefined);
 assert.equal(get('paper-scroll').hidden,false);
});

test('启动时保留无法读取的本地工作区',()=>{
 const storageKey='resume-studio-v3.0-workspace';
 const {get,localStorage}=bootApp({[storageKey]:'{"resume":'});
 assert.equal(localStorage.data[storageKey],'{"resume":');
 assert.match(get('saved-indicator').textContent,/读取失败/);
});

test('基础资料固定字段保存，PDF 文件名可编辑并按版本记住',async()=>{
 const {get,localStorage,window}=bootApp();
 const input=(path,value)=>get('edit-section').listeners.input[0]({target:{closest:()=>({dataset:{path},value})}});
 input('basics.age','26岁');input('basics.gender','男');input('basics.experience','3年');
 assert.match(get('resume-paper').innerHTML,/年龄：<\/b>26岁/);
 assert.match(get('resume-paper').innerHTML,/工作年限：<\/b>3年/);
 let suggested;window.prompt=(label,value)=>{suggested=value;return '投递-测试';};
 await get('top-print').listeners.click[0]();
 assert.match(suggested,/^3年-/);
 assert.equal(JSON.parse(localStorage.data['resume-studio-v3.0-workspace']).resume.meta.exportFilename,'投递-测试');
});

test('单份导入保留基础简历，备份恢复在确认且写入成功后才切换',async()=>{
 const {get,localStorage}=bootApp();
 const storageKey='resume-studio-v3.0-workspace';
 const saved=()=>JSON.parse(localStorage.data[storageKey]);
 const upload=(id,data)=>get(id).listeners.change[0]({target:{files:[{
  name:'导入版本.json',size:100,text:async()=>JSON.stringify(data)
 }]}});
 const resume={basics:{name:'导入测试'}};
 await upload('import-json',resume);
 assert.equal(saved().masterResume.basics.name,'示例姓名');
 assert.equal(saved().variants[0].resume.basics.name,'导入测试');
 assert.equal(saved().activeVariantId,saved().variants[0].id);
 const dialog=get('confirm-dialog');
 await upload('restore-workspace',{resume,variants:[{}]});
 assert.ok(!dialog.open);
 const backup={resume:{basics:{name:'备份测试'}},variants:[]};
 await upload('restore-workspace',backup);
 assert.ok(dialog.open);
 assert.equal(get('dialog-backup').hidden,false);
 dialog.close();
 assert.equal(saved().resume.basics.name,'导入测试');
 await upload('restore-workspace',backup);
 const setItem=localStorage.setItem;
 localStorage.setItem=()=>{throw new Error('模拟写入失败')};
 dialog.returnValue='ok';
 dialog.close();
 assert.match(get('resume-paper').innerHTML,/导入测试/);
 assert.equal(saved().resume.basics.name,'导入测试');
 localStorage.setItem=setItem;
 await upload('restore-workspace',backup);
 dialog.returnValue='ok';
 dialog.close();
 assert.match(get('resume-paper').innerHTML,/备份测试/);
 assert.equal(saved().resume.basics.name,'备份测试');
});

test('基本字段支持隐藏与排序且保留原始数据',()=>{
 const {get,localStorage}=bootApp();
 const target=dataset=>({closest:selector=>selector==='[data-basic-toggle],[data-basic-move]'?{dataset}:null});
 get('edit-section').listeners.click[0]({target:target({basicToggle:'name'})});
 let saved=JSON.parse(localStorage.data['resume-studio-v3.0-workspace']);
 assert.equal(saved.resume.basics.name,'示例姓名');assert.ok(saved.resume.meta.hiddenBasicFields.includes('name'));
 assert.doesNotMatch(get('resume-paper').innerHTML,/data-basic-field="name"/);
 get('edit-section').listeners.click[0]({target:target({basicMove:'email',direction:'-1'})});
 saved=JSON.parse(localStorage.data['resume-studio-v3.0-workspace']);
 assert.ok(saved.resume.meta.basicFieldOrder.indexOf('email')<saved.resume.meta.basicFieldOrder.indexOf('phone'));
 get('edit-section').listeners.click[0]({target:target({basicToggle:'name'})});
 assert.match(get('resume-paper').innerHTML,/data-basic-field="name"/);
});

test('拖动基本字段后同步保存和预览',()=>{
 const {get,localStorage}=bootApp();
 const editor=get('edit-section');editor.querySelectorAll=()=>[];
 const row=key=>({dataset:{basicItem:key},classList:{add(){},remove(){}}});
 const event=key=>({target:{closest:selector=>selector==='[data-basic-item]'?row(key):null},preventDefault(){},dataTransfer:{setData(){}}});
 editor.listeners.dragstart[0](event('phone'));
 editor.listeners.dragover[0](event('age'));
 editor.listeners.drop[0](event('age'));
 const saved=JSON.parse(localStorage.data['resume-studio-v3.0-workspace']);
 assert.ok(saved.resume.meta.basicFieldOrder.indexOf('phone')<saved.resume.meta.basicFieldOrder.indexOf('age'));
 assert.ok(get('resume-paper').innerHTML.indexOf('data-basic-field="phone"')<get('resume-paper').innerHTML.indexOf('data-basic-field="age"'));
});

test('编辑器支持添加标准模块和自定义模块',()=>{
 const {get,localStorage}=bootApp();
 get('module-library').listeners.click[0]({target:{closest:()=>({dataset:{addModule:'certificates'},disabled:false,querySelector:()=>({})})}});
 let saved=JSON.parse(localStorage.data['resume-studio-v3.0-workspace']);
 assert.ok(saved.resume.meta.enabledSections.includes('certificates'));
 assert.match(get('edit-section').innerHTML,/证书资质/);
 get('add-custom-section').listeners.click[0]({});
 saved=JSON.parse(localStorage.data['resume-studio-v3.0-workspace']);
 assert.equal(saved.resume.customSections.length,1);
 assert.ok(saved.resume.meta.sectionOrder.some(key=>key.startsWith('custom:')));
});

test('教育经历中的证书可保存并显示在对应经历下',()=>{
 const {get,localStorage}=bootApp();
 get('section-tabs').listeners.click[0]({target:{closest:()=>({dataset:{section:'education'}})}});
 assert.match(get('edit-section').innerHTML,/相关证书（每行一项）/);
 const field={dataset:{path:'education.0.certificates',convert:'lines'},value:'大学英语四级\n职业资格证书'};
 get('edit-section').listeners.input[0]({target:{closest:()=>field}});
 const saved=JSON.parse(localStorage.data['resume-studio-v3.0-workspace']);
 assert.deepEqual(Array.from(saved.resume.education[0].certificates),['大学英语四级','职业资格证书']);
 assert.match(get('resume-paper').innerHTML,/相关证书：<\/strong>大学英语四级；职业资格证书/);
});

test('内容标签可调整顺序并同步保存和预览',()=>{
 const {get,localStorage}=bootApp();
 get('section-tabs').listeners.click[0]({target:{closest:()=>({dataset:{section:'projects'}})}});
 get('section-move-left').listeners.click[0]();
 const saved=JSON.parse(localStorage.data['resume-studio-v3.0-workspace']);
 assert.deepEqual(Array.from(saved.resume.meta.sectionOrder).slice(0,2),['projects','work']);
 assert.ok(get('section-tabs').innerHTML.indexOf('项目经验')<get('section-tabs').innerHTML.indexOf('工作经历'));
 assert.ok(get('resume-paper').innerHTML.indexOf('项目经验')<get('resume-paper').innerHTML.indexOf('工作经历'));
 assert.equal(get('section-move-left').disabled,true);
});

test('拖动内容标签可排序并保存，基本信息不可拖动',()=>{
 const {get,localStorage}=bootApp();
 const tabs=get('section-tabs');
 tabs.querySelectorAll=()=>[];
 const tab=key=>({dataset:{section:key},classList:{add(){},remove(){}}});
 const event=key=>({target:{closest:()=>tab(key)},preventDefault(){},dataTransfer:{setData(){}}});
 tabs.listeners.dragstart[0](event('basics'));
 tabs.listeners.drop[0](event('work'));
 assert.equal(JSON.parse(localStorage.data['resume-studio-v3.0-workspace']).resume.meta.sectionOrder[0],'work');
 tabs.listeners.dragstart[0](event('projects'));
 tabs.listeners.dragover[0](event('work'));
 tabs.listeners.drop[0](event('work'));
 assert.deepEqual(Array.from(JSON.parse(localStorage.data['resume-studio-v3.0-workspace']).resume.meta.sectionOrder).slice(0,2),['projects','work']);
 assert.ok(get('resume-paper').innerHTML.indexOf('项目经验')<get('resume-paper').innerHTML.indexOf('工作经历'));
});

test('工作经历按开始时间从近到远排序，编辑区与预览顺序一致',()=>{
 const storageKey='resume-studio-v3.0-workspace';
 const stored={[storageKey]:JSON.stringify({resume:{basics:{name:'排序测试'},work:[
  {name:'旧公司',position:'工程师',startDate:'2019-07',endDate:'2022-05'},
  {name:'新公司',position:'工程师',startDate:'2022-06',endDate:''}
 ]}})};
 const {get}=bootApp(stored);
 get('section-tabs').listeners.click[0]({target:{closest:()=>({dataset:{section:'work'}})}});
 const editor=get('edit-section').innerHTML;
 assert.match(editor,/从最近到最久自动排序/);
 assert.ok(editor.indexOf('新公司')<editor.indexOf('旧公司'));
 const paper=get('resume-paper').innerHTML;
 assert.ok(paper.indexOf('新公司')<paper.indexOf('旧公司'));
 assert.match(paper,/至今/);
});

test('排序后删除条目仍作用在原始数据下标上',()=>{
 const storageKey='resume-studio-v3.0-workspace';
 const stored={[storageKey]:JSON.stringify({resume:{basics:{name:'排序测试'},work:[
  {name:'旧公司',startDate:'2019-07',endDate:'2022-05'},
  {name:'新公司',startDate:'2022-06',endDate:''}
 ]}})};
 const {get,localStorage}=bootApp(stored);
 get('section-tabs').listeners.click[0]({target:{closest:()=>({dataset:{section:'work'}})}});
 const dialog=get('confirm-dialog');
 get('edit-section').listeners.click[0]({target:{closest:selector=>selector==='[data-delete-section]'?{dataset:{deleteSection:'work',deleteIndex:'1'}}:null}});
 dialog.returnValue='ok';dialog.close();
 assert.deepEqual(JSON.parse(localStorage.data[storageKey]).resume.work.map(item=>item.name),['旧公司']);
});

test('编辑后立即保存浏览器草稿并等待自动写入本机',()=>{
 const {get,localStorage}=bootApp();
 get('edit-section').listeners.input[0]({target:{closest:()=>({dataset:{path:'basics.name'},value:'张三'})}});
 assert.match(get('saved-indicator').textContent,/待自动保存/);
 assert.match(get('saved-indicator').title,/草稿已保存/);
 assert.equal(JSON.parse(localStorage.data['resume-studio-v3.0-workspace']).resume.basics.name,'张三');
 assert.equal(get('save-workspace').dataset.dirty,'true');
});

test('自动保存合并连续编辑，写入中的新改动仍需保存',async()=>{
 const writes=[];
 const {get,runAutoSave,document}=bootApp(null,(_url,options)=>new Promise(resolve=>{
  writes.push({name:JSON.parse(options.body).resume.basics.name,resolve});
 }));
 const edit=value=>get('edit-section').listeners.input[0]({target:{closest:()=>({dataset:{path:'basics.name'},value})}});
 const waitForRequest=()=>new Promise(resolve=>setImmediate(resolve));
 const complete=write=>write.resolve({ok:true,json:async()=>({ok:true,file:'data/workspace.json'})});
 edit('第一笔');edit('第二笔');
 const pending=runAutoSave();
 await waitForRequest();
 assert.deepEqual(writes.map(write=>write.name),['第二笔']);
 edit('最新内容');
 let prevented=false;
 document.listeners.keydown[0]({ctrlKey:true,key:'s',preventDefault(){prevented=true;}});
 await waitForRequest();
 assert.equal(writes.length,1);
 complete(writes[0]);
 await pending;
 await waitForRequest();
 assert.equal(prevented,true);
 assert.deepEqual(writes.map(write=>write.name),['第二笔','最新内容']);
 assert.equal(get('save-workspace').dataset.dirty,'true');
 complete(writes[1]);
 await waitForRequest();
 assert.equal(get('save-workspace').dataset.dirty,'false');
});

test('重新打开时恢复本机文件，较新的浏览器草稿会继续自动保存',async()=>{
 const storageKey='resume-studio-v3.0-workspace';
 const workspace={resume:{basics:{name:'本机简历'}},workspaceUpdatedAt:'2026-11-30T08:00:00.000Z'};
 const readWorkspace=async()=>({ok:true,json:async()=>({workspace,file:'data/workspace.json',savedAt:workspace.workspaceUpdatedAt})});
 const fresh=bootApp(null,undefined,readWorkspace);
 await new Promise(resolve=>setImmediate(resolve));
 assert.match(fresh.get('edit-section').innerHTML,/本机简历/);
 const stored={[storageKey]:JSON.stringify({resume:{basics:{name:'较新草稿'}},workspaceUpdatedAt:'2026-11-30T08:01:00.000Z'})};
 let written;
 const newer=bootApp(stored,async(_url,options)=>{
  written=JSON.parse(options.body);return {ok:true,json:async()=>({ok:true,file:'data/workspace.json'})};
 },readWorkspace);
 await new Promise(resolve=>setImmediate(resolve));
 await newer.runAutoSave();
 assert.equal(written.resume.basics.name,'较新草稿');
});

test('手动保存把整个工作区提交给本地服务并更新保存状态',async()=>{
 const calls=[];
 const {get}=bootApp(null,async(url,options)=>{calls.push({url,options});return {ok:true,json:async()=>({ok:true,file:'data/workspace.json'})};});
 await get('save-workspace').listeners.click[0]();
 assert.equal(calls.length,1);
 assert.equal(calls[0].url,'/api/save');
 assert.equal(calls[0].options.method,'POST');
 const payload=JSON.parse(calls[0].options.body);
 assert.equal(payload.app,'Resume Studio');
 assert.equal(payload.resume.basics.name,'示例姓名');
 assert.ok(Array.isArray(payload.variants));
 assert.match(get('saved-indicator').textContent,/已保存/);
 assert.equal(get('save-workspace').dataset.dirty,'false');
});

test('本地文件写入失败时保留草稿并提示未保存',async()=>{
 const {get}=bootApp(null,async()=>{throw new Error('本地服务未响应');});
 await get('save-workspace').listeners.click[0]();
 assert.match(get('saved-indicator').textContent,/未保存/);
 assert.equal(get('save-workspace').dataset.dirty,'true');
});

test('可新增自定义抬头字段并写入原始数据结构',()=>{
 const storageKey='resume-studio-v3.0-workspace';
 const {get,localStorage}=bootApp();
 get('edit-section').listeners.click[0]({target:{closest:selector=>selector==='[data-add-basic-field]'?{dataset:{}}:null}});
 const saved=JSON.parse(localStorage.data[storageKey]);
 assert.equal(saved.resume.meta.basicCustomFields.length,1);
 const key=saved.resume.meta.basicCustomFields[0].key;
 assert.match(key,/^bf-/);
 assert.ok(saved.resume.meta.basicFieldOrder.includes(key));
 assert.equal(saved.resume.basics[key],'');
});

test('自定义字段可命名并显示在简历抬头',()=>{
 const storageKey='resume-studio-v3.0-workspace';
 const {get,localStorage}=bootApp();
 get('edit-section').listeners.click[0]({target:{closest:selector=>selector==='[data-add-basic-field]'?{dataset:{}}:null}});
 const key=JSON.parse(localStorage.data[storageKey]).resume.meta.basicCustomFields[0].key;
 get('edit-section').listeners.change[0]({target:{closest:selector=>selector==='[data-basic-rename]'?{dataset:{basicRename:key},value:'微信'}:null}});
 get('edit-section').listeners.input[0]({target:{closest:()=>({dataset:{path:`basics.${key}`},value:'lucky-2026'})}});
 const saved=JSON.parse(localStorage.data[storageKey]);
 assert.equal(saved.resume.meta.basicCustomFields[0].label,'微信');
 assert.match(get('resume-paper').innerHTML,/微信：<\/b>lucky-2026/);
});

test('修改抬头字段标题会同步预览，改回默认标题则清除覆盖',()=>{
 const storageKey='resume-studio-v3.0-workspace';
 const {get,localStorage}=bootApp();
 const rename=value=>get('edit-section').listeners.change[0]({target:{closest:selector=>selector==='[data-basic-rename]'?{dataset:{basicRename:'phone'},value}:null}});
 rename('手机');
 assert.equal(JSON.parse(localStorage.data[storageKey]).resume.meta.basicFieldLabels.phone,'手机');
 assert.match(get('resume-paper').innerHTML,/手机：/);
 rename('电话');
 const saved=JSON.parse(localStorage.data[storageKey]);
 assert.equal(saved.resume.meta.basicFieldLabels.phone,undefined);
 assert.match(get('resume-paper').innerHTML,/电话：/);
});

test('删除抬头字段保留已填内容并可恢复',()=>{
 const storageKey='resume-studio-v3.0-workspace';
 const {get,localStorage}=bootApp();
 const dialog=get('confirm-dialog');
 get('edit-section').listeners.click[0]({target:{closest:selector=>selector==='[data-delete-basic]'?{dataset:{deleteBasic:'email'}}:null}});
 assert.ok(dialog.open);
 dialog.returnValue='ok';dialog.close();
 let saved=JSON.parse(localStorage.data[storageKey]);
 assert.deepEqual(Array.from(saved.resume.meta.basicDeletedFields),['email']);
 assert.ok(!saved.resume.meta.basicFieldOrder.includes('email'));
 assert.equal(saved.resume.basics.email,'hello@example.com');
 assert.doesNotMatch(get('resume-paper').innerHTML,/mailto:/);
 get('edit-section').listeners.click[0]({target:{closest:selector=>selector==='[data-restore-basic]'?{dataset:{restoreBasic:'email'}}:null}});
 saved=JSON.parse(localStorage.data[storageKey]);
 assert.ok(saved.resume.meta.basicFieldOrder.includes('email'));
 assert.deepEqual(Array.from(saved.resume.meta.basicDeletedFields),[]);
 assert.match(get('resume-paper').innerHTML,/mailto:/);
});

test('删除自定义字段会同时移除其内容',()=>{
 const storageKey='resume-studio-v3.0-workspace';
 const {get,localStorage}=bootApp();
 get('edit-section').listeners.click[0]({target:{closest:selector=>selector==='[data-add-basic-field]'?{dataset:{}}:null}});
 const key=JSON.parse(localStorage.data[storageKey]).resume.meta.basicCustomFields[0].key;
 get('edit-section').listeners.input[0]({target:{closest:()=>({dataset:{path:`basics.${key}`},value:'lucky-2026'})}});
 const dialog=get('confirm-dialog');
 get('edit-section').listeners.click[0]({target:{closest:selector=>selector==='[data-delete-basic]'?{dataset:{deleteBasic:key}}:null}});
 dialog.returnValue='ok';dialog.close();
 const saved=JSON.parse(localStorage.data[storageKey]);
 assert.equal(saved.resume.meta.basicCustomFields.length,0);
 assert.equal(saved.resume.basics[key],undefined);
 assert.ok(!saved.resume.meta.basicFieldOrder.includes(key));
});

test('已删除的抬头字段不会在重新加载时被补回',()=>{
 const storageKey='resume-studio-v3.0-workspace';
 const stored={[storageKey]:JSON.stringify({resume:{basics:{name:'删除测试'},meta:{basicDeletedFields:['phone'],basicFieldOrder:['name','email']}}})};
 const {get}=bootApp(stored);
 const html=get('edit-section').innerHTML;
 assert.doesNotMatch(html,/data-basic-rename="phone"/);
 assert.match(html,/data-restore-basic="phone"/);
});

test('旧服务返回 405 时提示重启插件',async()=>{
 const {get}=bootApp(null,async()=>({ok:false,status:405,text:async()=>'Method Not Allowed'}));
 await get('save-workspace').listeners.click[0]();
 assert.match(get('toast').textContent,/重新启动插件/);
 assert.equal(get('save-workspace').dataset.dirty,'true');
});
