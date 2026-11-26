const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const C=require('../core.js');

function bootApp(stored){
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
 const document={getElementById:get,querySelector:selector=>selector==='.paper-scroll'?scroll:null,querySelectorAll:()=>[],addEventListener(){},createElement:()=>new ElementMock(),head:{appendChild(){}}};
 const localStorage={data:stored||{},getItem(key){return this.data[key]??null},setItem(key,value){this.data[key]=value}};
 const window={location:{protocol:'http:'},ResumeCore:C,addEventListener(){},print(){}};
 const context={window,document,localStorage,console:{warn(){}},setTimeout,clearTimeout,Date,Math,URL,Blob,FileReader:function(){},fetch:async()=>({ok:true,text:async()=>''}),navigator:{}};
 vm.runInNewContext(fs.readFileSync(require.resolve('../app.js'),'utf8'),context,{timeout:5000});
 return {get,localStorage,window,document};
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
