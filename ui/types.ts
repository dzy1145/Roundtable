import type { Game } from './wolf.ts'
import type {Party} from './party.ts'
import type {Mystery} from './mystery.ts'
import type {Hunt} from './hunt.ts'
export type Local='dsh'|'codex'|'agy'|'doubao'
export type Protocol='chat'|'responses'|'anthropic'
export type Kind=Local|Protocol
export type Mode='talk'|'life'|'wolf'|'under'|'soup'|'identity'|'models'
export type Strategy='natural'|'order'|'together'|'mention'
export type Config={
  id:string; name:string; kind:Kind; model:string; effort:string; base?:string; hasKey?:boolean; stream?:boolean;
  temperature?:number; topP?:number; maxTokens?:number; frequency?:number; presence?:number; seed?:number;
  extra?:string; completionTokens?:boolean; route?:'account'|'api'
}
export type Model={id:string; name:string; efforts:string[]}
export type Client={kind:Local; path:string|null; signedIn:boolean|null}
export type Seat={
  id:string; name:string; avatar:number;color?:string; job:string; bio:string; tone:string; interest:string;
  source:string; model?:string; effort?:string; manual?:boolean; localPersona?:boolean
}
export type Team={id:string; name:string; seats:Seat[]}
export type Note={id:string; text:string; owner:string; when:number; sticky:boolean; day?:number}
export type World={
  setting:string; place:string; time:string; day:number; userRole:string;
  roles:Record<string,string>; bonds:Record<string,string>; notes:Note[]
}
export type Quoted={id:string;from:string;name:string;text:string}
export type Bookmark={
  id:string;label:string;when:number;end:number;last?:string;auto:boolean;seats:Seat[];
  context:string;strategy:Strategy;limit:number;world?:World
}
export type Line={
  id:string; from:string; name:string; avatar:number;color?:string; text:string; at:number; model?:string; label?:string; day?:number;quote?:Quoted
}
export type Room={
  id:string;name:string;mode:Mode;seats:Seat[];persona?:Seat;user:string;avatar:number;color?:string;at:number;lines:Line[];calls?:number;cap?:number;continuous?:boolean;
  strategy:Strategy;limit:number;context:string;world?:World;game?:Game;pinned?:boolean;party?:Party;mystery?:Mystery;hunt?:Hunt;
  pending?:{ids:string[];next:number;kind:'talk'|'together';start:number;limit:number};draft?:string;quoting?:Quoted;bookmarks?:Bookmark[]
}
export type IndexEntry=Pick<Room,'id'|'name'|'mode'|'at'|'pinned'>&{puzzle?:number}
export type Library={
  autoUpdate?:boolean;skipUpdate?:string
  schema:1; configs:Config[];cards:Seat[];teams:Team[];rooms:IndexEntry[];user:string;avatar:number;color?:string;recent?:{under:number[];soup:number[]};
  limit:number;strategy:Strategy;selected:Seat[];compact:boolean;muted?:boolean;chosenTab?:'roles'|'models';theme?:'light'|'dark'|'system'
}
export type Job={room:string;abort:AbortController;name:string;stream:string;avatar:number;color?:string;what:string;canStop:boolean}
export const modes:Record<Mode,string>={talk:'自由群聊',life:'日常世界',wolf:'狼人杀',under:'谁是卧底',soup:'海龟汤',identity:'谁是真人',models:'猜模型'}
export const strategyNames:Record<Strategy,string>={natural:'自然接话',order:'依次发言',together:'独立作答',mention:'仅点名'}
export const localNames:Record<Kind,string>={dsh:'DSH',codex:'Codex',agy:'Antigravity',doubao:'豆包',chat:'Chat Completions',responses:'Responses',anthropic:'Anthropic Messages'}
export const effortText:Record<string,string>={'':'跟随默认',none:'无',off:'关闭',minimal:'极低',low:'低',medium:'中',high:'高',xhigh:'超高',max:'最高',ultra:'Ultra',persistent:'持久'}
export const isApi=(c:Kind):c is Protocol=>['chat','responses','anthropic'].includes(c)
export const asConfig=(seat:Seat,configs:Config[]):Config=>{
  const cfg=configs.find(c=>c.id===seat.source)
  if(!cfg) throw new Error(seat.name+' 的连接已移除，请重新绑定')
  return {...cfg,model:seat.model??cfg.model,effort:seat.effort??cfg.effort}
}
export const displayModel=(cfg:Config)=>{
  const known:Record<string,string>={
    'seed-2-2-preview':'豆包 2.2 Turbo','seed-lite-7b':'豆包 2.1 Lite','deepseek-flash':'DeepSeek V4.1 Flash','deepseek-v4-pro':'DeepSeek V4 Pro',
    'gemini-4-neon':'Gemini Neon','gemini-4-carbon':'Gemini Carbon','gemini-helium':'Gemini Helium','gemini-4-hydrogen':'Gemini Hydrogen'
  }
  return known[cfg.model] || (cfg.model.startsWith('gpt-')?cfg.model.replace('gpt-','GPT-').replace(/-(astra|sol|luna|terra)$/,(_,x:string)=>' '+x[0].toUpperCase()+x.slice(1)):cfg.model) || cfg.name
}
export const bindLabel=(seat:Seat,configs:Config[])=>{
  if(seat.manual)return '本地规则'
  try{return displayModel(asConfig(seat,configs))}catch{return '待绑定'}
}
export const defaults:Config[]=[
  {id:'dsh',name:'DeepSeek',kind:'dsh',model:'deepseek-flash',effort:'low',route:'account'},
  {id:'codex',name:'Codex',kind:'codex',model:'gpt-6.3-astra',effort:'low'},
  {id:'agy',name:'Antigravity',kind:'agy',model:'gemini-4-neon',effort:'high'},
  {id:'doubao',name:'豆包',kind:'doubao',model:'seed-2-2-preview',effort:'low'}
]
export const initialModels:Record<Kind,Model[]> = {
  dsh:[{id:'deepseek-flash',name:'DeepSeek V4.1 Flash',efforts:['off','low','high','max']},{id:'deepseek-v4-pro',name:'DeepSeek V4 Pro',efforts:['off','low','high','max']}],
  codex:[{id:'gpt-6.3-astra',name:'GPT-6.3 Astra',efforts:['low','medium','high','xhigh','max','ultra','persistent']}],
  agy:[{id:'gemini-4-neon',name:'Gemini Neon',efforts:['low','medium','high','xhigh']}],
  doubao:[],chat:[],responses:[],anthropic:[]
}
function role(n:number,name:string,job:string,bio:string,tone:string,interest:string,source:string):Seat {
  return {id:'p'+n,name,job,bio,tone,interest,avatar:n,source}
}
export const people:Seat[]=[
  role(0,'林简','策划','总能问到点子上。','做事有条理，先听完别人的想法，常用一个很具体的小问题让讨论继续。说话利落，不爱总结一切。','计划 安排 方案 组织 目标 项目 创业 需求 时间 怎么办 推荐','dsh'),
  role(1,'阿洛','设计师','喜欢留白，也喜欢冒险。','对色彩、光线和气氛敏感。平时随和，谈到审美会坚持自己的判断。喜欢拿生活中的东西打比方。','设计 界面 配色 画 视觉 电影 旅行 好看 UI 布局 创意','agy'),
  role(2,'陈序','工程师','有点慢热，动手很快。','工程师，理性务实，喜欢写小工具解决日常麻烦。话少但有冷幽默，不确定时会提出验证办法。','代码 技术 工程 程序 编程 bug 报错 性能 算法 电脑 实现','codex'),
  role(3,'小满','电台主播','对每件小事都好奇。','爱听故事，活跃但不喧闹。愿意分享具体的生活小事，不假装经历过没发生的事。','朋友 音乐 八卦 旅行 生活 聊天 心情 吃 周末 聚会 无聊 今天','doubao'),
  role(4,'顾北','研究员','习惯再多想一步。','善于从日常细节里找到因果漏洞，喜欢摆证据。不轻易同意，也不为反对而反对。','分析 逻辑 数据 研究 证据 为什么 区别 审查 风险 测试 帮我','codex'),
  role(5,'夏树','作家','擅长把意外写进故事。','想象力丰富，语言松弛，擅写画面和对白。喜欢接着别人没说完的一句往下想，避免华丽空话。','文案 故事 写作 小说 角色 想象 脑洞 游戏 文学 诗 剧情','agy'),
  role(6,'方圆','摄影师','眼神很准，偶尔毒舌。','走街串巷的摄影师，说话直接，好奇事物具体长什么样。嘴上不饶人但会照顾到沉默的人。','照片 摄影 照相 户外 运动 镜头 城市 手机 旅行 吐槽 搞笑','dsh'),
  role(7,'安然','园艺师','很会听人说话。','平和、有主见，养植物，遇到烦恼时会先陪伴，再问对方需要什么。不做过度心理分析，不滥用问句。','心情 难受 情绪 烦恼 生活 累 压力 休息 感情 想家 睡觉 陪','doubao')
]
export const worlds=[
  {name:'沿海合租屋',place:'客厅',time:'周五 · 傍晚',userRole:'刚搬来的新室友',setting:'大家合租了一间面朝海港的老房子。冰箱上贴着轮值表，周五一起做饭。今天阳台上多了一盆没人认领的薄荷。'},
  {name:'深夜书店',place:'窗边长桌',time:'打烊前一小时',userRole:'值夜班的店员',setting:'街角有一家开到凌晨两点的书店，常客和店员都认识。每周有人给二手书夹一张匿名的明信片。'},
  {name:'十七号工作室',place:'茶水间',time:'周一 · 午后',userRole:'工作室合伙人',setting:'一群朋友在旧厂房租了一间工作室，各自接活，一起养一只名叫面包的猫。刚收到一封来自楼上舞蹈教室的邀请。'},
  {name:'自定义世界',place:'',time:'',userRole:'',setting:''}
]
export function catalog():Library {
  return {schema:1,configs:structuredClone(defaults),cards:structuredClone(people),teams:[],rooms:[],user:'我',avatar:11,limit:4,strategy:'natural',selected:[],compact:false,theme:'light'}
}
export function modelSeat(c:Config):Seat{
  const avatar=['dsh','codex','agy','doubao'].indexOf(c.kind)
  return {id:'m-'+c.id,name:c.name,avatar:avatar<0?9:[4,2,5,7][avatar],job:localNames[c.kind],bio:displayModel(c),tone:'按你的自然风格直接回答。表达独立观点，听取伙伴的意见。',interest:'',source:c.id}
}
