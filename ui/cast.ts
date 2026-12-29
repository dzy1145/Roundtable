import type {Seat} from './types.ts'

// A spare seat borrows the connection, never the first player's identity or history.
const extras=[
  ['许知','擅长观察细节，先说自己的发现，再留一点余地。'],
  ['陆遥','直觉敏锐，喜欢做大胆假设，被人指出矛盾时乐于改口。'],
  ['阿澈','说话简短，爱挑出一句话里的前提，偶尔带一点冷幽默。'],
  ['晚晴','平静，记得谁在什么时刻说过什么，偏爱用具体例子。'],
  ['周舟','很好奇，愿意顺着少数人的想法多走一步。'],
  ['青禾','谨慎，先排除不可能的情况。总想到日常的小细节。'],
  ['易桐','容易注意到语气的变化，喜欢给别人留台阶。'],
  ['白露','不跟风，思路跳跃。只在很有把握时给出明确结论。'],
  ['阿岚','常抓住时间和空间的线索，语气随和，乐于接受反驳。'],
  ['江照','喜欢寻找两件事的共同点，用朴素的语言说清理由。'],
  ['程星','善用生活常识，直截了当，偶尔轻轻调侃一句。'],
  ['南乔','总是先回想最新线索，善于把别人忽略的一句话接下去。']
]
export function roster(seats:Seat[],size:number,me:number,human:Seat|null,kind:string):Seat[]{
  if(!seats.length)throw new Error('至少需要一位伙伴')
  const names=new Set(seats.map(s=>s.name)),avatars=new Set(seats.map(s=>s.avatar))
  if(me&&human){names.add(human.name);avatars.add(human.avatar)}
  const spare=extras.filter(([name])=>!names.has(name))
  let index=0
  return Array.from({length:size},(_,i)=>{
    if(i+1===me&&human)return {...human,id:'human'}
    const template=seats[index%seats.length],n=index++-seats.length
    const s={...template,id:kind+'-'+(i+1)}
    if(n>=0){
      const [name,tone]=spare[n]??extras[n%extras.length]
      s.name=name
      while(names.has(s.name))s.name+='·'+(i+1)
      s.tone=tone
      s.avatar=extras.findIndex((_,i)=>!avatars.has(i))
      if(s.avatar<0)s.avatar=(i+2)%12
      s.job='玩家';s.bio='';s.interest=''
      names.add(s.name);avatars.add(s.avatar)
    }
    return s
  })
}
