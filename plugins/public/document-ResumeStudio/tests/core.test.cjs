const test=require('node:test');
const assert=require('node:assert/strict');
const C=require('../core.js');

test('默认简历结构可正常归一化',()=>{
 const r=C.normalizeResume(C.example);
 assert.equal(r.basics.name,'示例姓名');
 for(const key of ['work','projects','education','skills','certificates','languages','awards','publications','links','volunteer'])assert.ok(Array.isArray(r[key]));
});

test('保留 JSON Resume 未知字段与自定义模块',()=>{
 const input={...C.clone(C.example),customSections:[{id:'c1',title:'个人优势',body:'内容'}],meta:{design:{template:'editorial'},extra:'preserved'}};
 const r=C.normalizeResume(input);
 assert.equal(r.customSections[0].title,'个人优势');
 assert.equal(r.meta.extra,'preserved');
 assert.equal(r.meta.design.template,'editorial');
});

test('模块排序只保留可用模块并补齐新模块',()=>{
 const order=C.normalizeFlexibleSectionOrder(['skills','work','skills','unknown'],['work','projects','skills','custom:c1'],['work','projects','skills','custom:c1']);
 assert.deepEqual(order,['skills','work','projects','custom:c1']);
});

test('模块上移和下移支持自定义模块并且不会越界',()=>{
 const initial=['work','projects','education','custom:c1'];
 assert.deepEqual(C.moveItem(initial,'custom:c1',-1),['work','projects','custom:c1','education']);
 assert.deepEqual(C.moveItem(initial,'custom:c1',-4),['custom:c1','work','projects','education']);
 assert.deepEqual(C.moveItem(initial,'work',-1),initial);
 assert.deepEqual(C.moveItem(initial,'custom:c1',1),initial);
});

test('经历按开始时间倒序展示，无效日期靠后且不修改原数组',()=>{
 const input=[{name:'旧',startDate:'2022-05'},{name:'无日期'},{name:'新',startDate:'2025-02'},{name:'同月',startDate:'2025-02'},{name:'错误',startDate:'2024-99'}];
 assert.deepEqual(C.sortByStartDate(input).map(x=>x.name),['新','同月','旧','无日期','错误']);
 assert.equal(input[0].name,'旧');
});

test('同一开始时间按结束时间倒序，留空结束时间视为至今',()=>{
 const input=[{name:'同月-九月结束',startDate:'2024-03',endDate:'2024-09'},{name:'同月-至今',startDate:'2024-03',endDate:''},{name:'同月-六月结束',startDate:'2024-03',endDate:'2024-06'}];
 assert.deepEqual(C.sortByStartDate(input).map(x=>x.name),['同月-至今','同月-九月结束','同月-六月结束']);
});

test('排序返回原始下标，供编辑区按显示顺序渲染并回写原数据',()=>{
 const input=[{name:'旧',startDate:'2019-07'},{name:'新',startDate:'2022-06'}];
 assert.deepEqual(C.orderByRecency(input),[1,0]);
 assert.deepEqual(input.map(x=>x.name),['旧','新']);
 assert.equal(C.dateSortKey('2024-6'),'');
 assert.equal(C.dateSortKey('2024-06'),'2024-06-01');
});

test('HTML 字符必须转义',()=>assert.equal(C.esc('<img src=x onerror="x">'),'&lt;img src=x onerror=&quot;x&quot;&gt;'));

test('只允许 http / https 链接',()=>{
 assert.equal(C.validUrl('javascript:alert(1)'),'');
 assert.equal(C.validUrl('file:///etc/passwd'),'');
 assert.match(C.validUrl('https://example.com'),/^https:/);
});

test('简历完整度在 0 到 100 之间',()=>{
 const demo=C.clone(C.example);
 assert.equal(demo.basics.phone,'');
 const score=C.completion({...demo,basics:{...demo.basics,phone:'test'}});
 assert.ok(score>=0&&score<=100);
 assert.equal(score,100);
});

test('空数组和异常数据安全归一化',()=>{
 const r=C.normalizeResume({basics:null,work:'not-array',projects:[null,{}],customSections:'invalid'});
 assert.deepEqual(r.work,[]);
 assert.deepEqual(r.projects,[{}]);
 assert.deepEqual(r.customSections,[]);
 assert.deepEqual(r.basics.location,{});
});

test('自定义 CSS 仅允许作用于简历画布',()=>{
 assert.equal(C.validateCustomCSS('.paper-name { letter-spacing: 1px; }').ok,true);
 assert.equal(C.validateCustomCSS('#resume-paper .paper-section h3 { color: #333; }').ok,true);
 assert.equal(C.validateCustomCSS('body { color: red; }').ok,false);
});

test('自定义 CSS 禁止外部资源和 HTML 注入',()=>{
 assert.equal(C.validateCustomCSS('.paper { background-image: url(https://example.com/a.png); }').ok,false);
 assert.equal(C.validateCustomCSS('.paper { color:red; } @import url(x);').ok,false);
 assert.equal(C.validateCustomCSS('.paper { color:red; }</style><script>alert(1)</script>').ok,false);
});
