export const roster = [
  ...['熊一心','鞠翊菲','诸溪彦','吴翊辉','杜钊逸','马靖宇','李天佑','张浩天','张浩然','张子裕','时子珺','曹禹'].map((name,i)=>({id:`N${String(i+1).padStart(2,'0')}`,name,group:'A'})),
  ...['朱晟悦','仇志骏','李熙涵','易梦桐','杨佳宁','罗逊羽','陈玉昆','吴一晓','唐星汉','田健宏','葛天玗','张盛轩'].map((name,i)=>({id:`N${String(i+13).padStart(2,'0')}`,name,group:'B'}))
];
export const testRoster = [
  {id:'TEST_A',name:'教师测试 A',group:'A'},
  {id:'TEST_B',name:'教师测试 B',group:'B'}
];
export const directions = ['预见性研究','不可预测性研究','两者关系研究'];
export const tasks = {
  K:{title:'我已经知道什么',prompt:'关于你选择的自然主题，你已经知道哪些知识、经验或观察？',input:'我已经知道的知识',chat:false},
  W:{title:'提出研究问题',prompt:'围绕研究主题，分别提出预见性研究、不可预测性研究和两者关系研究三个科学问题。',input:'我的初步研究问题',finalLabel:'最终确定的研究问题',chat:true},
  D:{title:'实验设计',prompt:'想一想怎样收集证据回答你的研究问题。选择合适的方法，说明步骤、材料和记录方式。',input:'我的初步实验设计',finalLabel:'最终确定的实验设计',chat:true},
  L:{title:'我学到了什么',prompt:'探究结束后，回顾你的过程：你学到了什么？原来的想法有什么变化？还有什么新问题？',input:'我学到的东西',chat:false}
};
export const sequence = group=>group==='A'?['W','D']:['K','W','D','L'];
export function taskInfo(group,key){
 const t=tasks[key];
 return {key,title:group==='A'&&key==='D'?'设计实验方案':t.title,prompt:t.prompt,input:t.input,finalLabel:t.finalLabel||null,chat:t.chat,letter:group==='B'?key:null};
}
export function parseSummary(){return null;}

export function stageLabel(group,key){if(key==='EXPLORE')return '自然主题探索';if(!key)return '已完成';return group==='B'?key:taskInfo(group,key).title;}
