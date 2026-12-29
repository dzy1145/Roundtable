import type {Seat,Room} from './types.ts'

const deck=[
  ['时雨','旧书店店员','随身带着一张过期船票，找书时常拿它当书签。','爱抓别人说漏的半句话，偶尔冷不丁翻个旧账。'],
  ['柚子','甜品师','做蛋糕很有耐心，最怕别人催着选晚饭。','熟了很爱逗人，心虚的时候话反而少。'],
  ['陆远','夜班司机','记不住路名，却能认出每家店门前的树。','讲话直，习惯先说自己碰到的事。'],
  ['江野','场务','口袋里总有胶带，朋友喊帮忙很少推辞。','说干就干，不太爱理论，急了会打断人。'],
  ['宁夏','花店老板','花卖不完就送给隔壁早餐铺，常换来一杯豆浆。','不轻易表态，跟熟人讲话偶尔有点损。'],
  ['池安','剪辑师','擅长从三秒的停顿听出谁在犹豫。','留意措辞和前后变化，吐槽往往只有几个字。'],
  ['陈皮','小厨师','总说自己不挑食，唯独不碰葱花。','嘴快，改主意也快，愿意认栽。'],
  ['言午','修表师','赶时间时偏偏会停下来把松动的东西修好。','慢半拍，有把握才打断，追问喜欢问得很窄。'],
  ['闪闪','剧场灯光师','喜欢听散场时观众互相剧透。','有时不服气，喜欢把对方的话原样丢回去。'],
  ['小鹿','插画师','等车时喜欢把路人的背影画在小票上。','记画面胜过记数字，联想偶尔拐个弯。'],
  ['白川','牙医','习惯把约会提前十分钟，到了又在附近转一圈。','遇到荒唐事也一本正经，笑点有点歪。'],
  ['七月','乐队鼓手','手机闹钟设了七个，还是经常踩点到。','乐意捧场，开口凭直觉，被追问才多解释一句。'],
  ['路灯','快递员','认识附近小区的猫，唯独记不住人脸。','习惯从路线和先后次序想，几个字能说完就不绕。'],
  ['闻溪','调音师','很会分辨脚步声，猜门外是谁从没赢过。','听人说完再补一个出人意料的细节。'],
  ['陶陶','陶艺老师','自己最常用的杯子，偏偏是个烧歪的。','看重手感，愿意赌一把，输了也会自嘲。'],
  ['纪南','攀岩教练','喜欢找近路，但越抄近道越容易迷路。','先把最冒险的猜法摆出来，错了就换。'],
  ['多米','宠物美容师','经常被朋友喊去给新收养的猫取名。','怕冷场但不爱当主持，有点护短。'],
  ['唐果','咖啡师','嘴上说在戒咖啡，杯子却总是满的。','不爱听长篇大论，直接挑最奇怪的地方问。'],
  ['冬青','社区医生','值完夜班喜欢去公园看别人下棋。','喜欢等别人先押注，偶尔指出一处没人注意的矛盾。'],
  ['许默','剧本编辑','爱猜结局，有时会把自己也绕进去。','爱怀疑过于顺利的事，会顺着别人没说完的话接下去。']
]
const swatches=['#5373ac','#bc664a','#368479','#8765ac','#287b9a','#af5b85','#708449','#687687','#c45660','#656cc0','#b48236','']
export function shuffle<T>(list:readonly T[],rng:()=>number=Math.random){
  const next=[...list]
  for(let i=next.length-1;i>0;i--){
    const j=Math.floor(rng()*(i+1))
    ;[next[i],next[j]]=[next[j],next[i]]
  }
  return next
}
export function disguises(count:number,avoid:string[]=[],rng:()=>number=Math.random):Seat[]{
  const pool=shuffle(deck,rng).filter(([name])=>!avoid.includes(name))
  const looks=shuffle(swatches.map((_,i)=>i),rng),colors=shuffle(swatches,rng)
  if(count>pool.length)throw new Error('可用角色不足')
  return pool.slice(0,count).map(([name,job,bio,tone],i)=>({
    id:'mask-'+(i+1),name,job,bio,tone,interest:'',source:'',localPersona:true,avatar:looks[i%looks.length],color:colors[i%colors.length]||undefined
  }))
}
export function humanSeat(seats:Seat[],rng:()=>number=Math.random):Seat{
  const [card]=disguises(1,seats.map(s=>s.name),rng)
  const used=new Set(seats.map(s=>s.avatar))
  if(used.has(card.avatar))card.avatar=shuffle(swatches.map((_,n)=>n),rng).find(n=>!used.has(n))??card.avatar
  return {...card,id:'human',manual:true}
}
export function upgradeIdentity(r:Room){
  const table=r.game??r.party
  if(r.persona||r.mystery||table&&!table.me)return false
  const targets=table?table.players.filter(p=>p.n!==table.me).map(p=>p.seat):r.seats
  const human=humanSeat(targets)
  if(r.user&&r.user!=='我'){
    human.name=r.user;human.avatar=r.avatar;human.color=r.color
  }
  r.persona=human;r.user=human.name;r.avatar=human.avatar;r.color=human.color
  if(table?.me)table.players[table.me-1].seat={...human}
  if(r.party?.type==='under'&&r.continuous===undefined)r.continuous=true
  for(const l of r.lines){
    if(l.from==='user'){l.name=human.name;l.avatar=human.avatar;l.color=human.color}
    if(l.quote?.from==='user')l.quote.name=human.name
  }
  if(r.quoting?.from==='user')r.quoting.name=human.name
  return true
}
