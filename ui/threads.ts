import type {Bookmark,Line,Quoted,Room} from './types.ts'

export function quote(line:Line):Quoted{
  return {id:line.id,from:line.from,name:line.name,text:line.text.length>1600?line.text.slice(0,1600)+'…':line.text}
}
export function bookmark(r:Room,label:string,auto=false):Bookmark{
  if(r.game||r.party||r.mystery)throw new Error('仅聊天和日常世界可存档')
  const mark:Bookmark={id:crypto.randomUUID(),label,when:Date.now(),auto,end:r.lines.length,last:r.lines.at(-1)?.id,
    seats:structuredClone(r.seats),world:structuredClone(r.world),context:r.context,strategy:r.strategy,limit:r.limit}
  const list=r.bookmarks??=[]
  list.unshift(mark)
  if(auto){
    const old=list.filter(b=>b.auto).slice(6)
    r.bookmarks=list.filter(b=>!old.includes(b))
  }
  return mark
}
export function forkRoom(r:Room,b:Bookmark,name?:string):Room{
  if(!r.bookmarks?.some(m=>m.id===b.id)||r.lines[b.end-1]?.id!==b.last)throw new Error('这段记录已变动，无法回溯')
  const {mode,user,avatar,color}=r
  return {id:crypto.randomUUID(),name:name?.trim()||(r.name.slice(0,26)+' · '+b.label.slice(0,16)),mode,user,avatar,color,persona:structuredClone(r.persona),at:Date.now(),
    seats:structuredClone(b.seats),world:structuredClone(b.world),lines:structuredClone(r.lines.slice(0,b.end)),
    context:b.context,strategy:b.strategy,limit:b.limit}
}

// Events never assign actions to the player. They are editable before entering the shared history.
const shared=[
  '窗外突然下起阵雨，门口只剩一把伞。',
  '有人在桌上放了一小盒刚烤好的饼干，盒盖背面写着「记得给最后回来的人留一块」。',
  '明天意外地空出了一整个下午，天气预报说会是晴天。',
  '附近的旧货市集寄来一张空白摊位牌，明早开市。',
  '隔壁传来断断续续的练琴声，同一句已经重来了六次。',
  '邻居敲门借一盏台灯，说今晚要赶一件特别的礼物。',
  '窗台多了一只湿漉漉的小鸟，它抖了抖翅膀，没飞走。',
  '一张洗出来的合照从旧杂志里滑出来，背面只写着一个日期。',
  '有人送错了一大束向日葵，收件人的名字只写了一个姓。',
  '附近那家开了很久的小店贴出告示，今天是最后一天营业。'
]
const special:[RegExp,string[]][]=[
  [/合租|室友|海港/,[
    '冰箱上的轮值表被风吹掉了，今晚冰箱里只有番茄、鸡蛋和一大把罗勒。',
    '海港停电十分钟。阳台外的船灯一盏一盏亮了起来。',
    '房东发来十年前这间房子的照片，阳台上竟然也摆着一盆薄荷。',
    '楼下新开的早餐铺送来四张试吃券，只限明早七点前。'
  ]],
  [/书店|书架|图书/,[
    '有人送来一箱旧书。每一本都在第 33 页夹着一张车票。',
    '一位常客把忘在窗台的杯子取走了，留下两朵用书签折的花。',
    '店里最后一盏阅读灯坏了，来借插座的客人正好带着一小串彩灯。',
    '明晚有一场只有三个人报名的读书会，主讲人临时失声了。'
  ]],
  [/工作室|厂房/,[
    '一张新画的平面图压在茶杯下，空白处有一小串猫爪印。',
    '楼上的舞蹈教室送来一面落地镜，问这里能否暂放两天。',
    '旧厂房的天窗修好了，一束阳光正好落在大家常坐的那张长桌上。'
  ]]
]
export function eventChoices(r:Room,offset:number){
  const scene=r.world?.setting??''
  const deck=[...special.filter(([regex])=>regex.test(scene)).flatMap(([,items])=>items),...shared]
  const fresh=deck.filter(t=>!r.lines.some(l=>l.label==='插曲'&&l.text===t))
  const pool=fresh.length>=3?fresh:deck
  return [0,1,2].map(i=>pool[(i+offset)%pool.length])
}
