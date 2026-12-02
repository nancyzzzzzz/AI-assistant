export const roster = [
  ...['熊一心','鞠翊菲','诸溪彦','吴翊辉','杜钊逸','马靖宇','李天佑','张浩天','张浩然','张子裕','时子珺','曹禹'].map((name,i)=>({id:`N${String(i+1).padStart(2,'0')}`,name,group:'A'})),
  ...['朱晟悦','仇志骏','李熙涵','易梦桐','杨佳宁','罗逊羽','陈玉昆','吴一晓','唐星汉','田健宏','葛天玗','张盛轩'].map((name,i)=>({id:`N${String(i+13).padStart(2,'0')}`,name,group:'B'}))
];
export const testRoster = [{id:"TEST_A",name:"教师测试 A",group:"A"},{id:"TEST_B",name:"教师测试 B",group:"B"}];
export const tasks = {
  K:{title:'我已经知道什么',prompt:'关于这次探究的主题，我已经知道哪些知识、看到过哪些现象？',input:'我已经知道的知识或现象',chat:false},
  W:{title:'我想知道什么',controlTitle:'我想研究的问题',prompt:'我有哪些好奇的问题？我最想弄明白什么？',controlPrompt:'写下你最好奇、最想弄明白的科学问题哦～',input:'我的研究问题',summary:'智能体帮我总结的研究问题',chat:true},
  D:{title:'我打算怎么找答案',controlTitle:'实验设计',prompt:'我可以用什么方法找到答案？',controlPrompt:'可以写一写你打算如何设计实验。',input:'我的实验设计',summary:'智能体帮我总结的实验设计',chat:true},
  L:{title:'我学到了什么',prompt:'探究结束后，我终于明白了什么？还有什么新发现？',input:'我的学习收获',chat:false}
};
export const sequence = group=>group==='A'?['W','D']:['K','W','D','L'];
export function taskInfo(group,key){const t=tasks[key];return {key,title:group==='A'?(t.controlTitle||t.title):t.title,prompt:group==='A'?(t.controlPrompt||t.prompt):t.prompt,input:t.input,summaryTitle:t.summary,chat:t.chat,letter:group==='B'?key:null};}
export function parseSummary(text){
  // Accept Markdown headings/bold, whitespace, list bullets and either future wording.
  const s=String(text||'').replace(/\*\*|__|`/g,'').replace(/\r/g,'').replace(/[；;]\s*(?=(?:过去|现在|未来|将来)\s*[:：])/g,'\n');
  const pattern=/(?:^|\n)\s*(?:[-+*]\s*|\d+[.)、]\s*|#{1,6}\s*)?(过去|现在|未来|将来)\s*[:：]/g;
  const matches=[...s.matchAll(pattern)];
  for(let i=0;i<matches.length-2;i++){
    const [a,b,c]=matches.slice(i,i+3);
    if(a[1]!=='过去'||b[1]!=='现在'||!['未来','将来'].includes(c[1]))continue;
    const clean=x=>x.trim().replace(/^[-–—_\s]+|[-–—_\s]+$/g,'').replace(/\n\s*(?:[-+*]|\d+[.)、]|#{1,6})\s*$/,'').trim();
    const values=[clean(s.slice(a.index+a[0].length,b.index)),clean(s.slice(b.index+b[0].length,c.index)),clean(s.slice(c.index+c[0].length,matches[i+3]?.index??s.length))];
    const useful=x=>x.length>=2&&!/^(?:请(?:填写|补充|输入|写下|描述|说明)|待(?:填写|补充)|例如|示例|模板|此处|这里|学生填写|你的答案|自己填写|自行填写|未提供|暂无|尚未|未知)/.test(x)&&!/(?:_{2,}|…{2,}|\[待填写\]|【待填写】)/.test(x)&&!/^(?:[.。…？?\s_—-]+|待填写|待补充|请填写|略|无|暂无|未总结|\[.*\]|【.*】|（.*）|\(.*\))$/.test(x);
    if(values.every(useful)&&new Set(values).size===3)return {past:values[0],present:values[1],future:values[2]};
  }
  return null;
}
