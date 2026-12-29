import type {Seat} from './types.ts'

// Stable verbal habits per character. Vary the immediate intention, not their identity.
const voices=[
  '想法变了会直接认。先把决定撂出来，有人追问才说缘由。',
  '偶尔抓住一句话里的怪词开个玩笑。真遇到在意的事语气反而认真。',
  '打字很省，冷不丁来一句，没必要时连句号也懒得打。',
  '在意朋友刚说了什么，跟得上玩笑，也会半路改口。',
  '有点不服输，很难被空话说服。反问只问一个点。',
  '脑子里常先冒出一个具体画面，会把日常小事讲得很偏心。',
  '嘴快，怀疑就直说。认真解释时倒会把话讲短。',
  '不急着抢话。喜欢帮被忽略的人接上话，但有自己的偏好。',
  '很敢猜，先抛个大胆的想法，看别人什么反应。',
  '有点较真，注意先后顺序，听出话里的漏洞会顺手戳一下。'
]
const instincts=[
  '这次如果有一句话让你卡住，就揪住它，别管剩下的话题。',
  '心里有偏好就亮出来，别为了显得周全同时替两边说话。',
  '能只说半句就让别人接住的地方，不用解释明白。',
  '要是刚被质疑，先回质疑。别把所有人的话挨个点评。',
  '想一件只对这一刻有用的小事。没把握也可以押一个，别装全知。',
  '认真听眼前这个人，敢顺着玩笑走，也可以就事反驳。',
  '不要刻意活跃气氛。可以说个让朋友意外的选择，也可以短短地认同。'
]
function hash(s:string){
  let h=2166136261
  for(const ch of s)h=Math.imul(h^ch.charCodeAt(0),16777619)
  return h>>>0
}
export function voice(s:Seat,beat:number,recent:string[],game=true){
  const index=hash(s.name+s.tone.slice(0,20)),mood=hash(s.name+beat+recent.at(-1))
  const mode=game?'你是这桌的玩家，正在为自己的输赢打算。':'你在朋友的聊天框里打字，跟桌上的人有来有回。'
  const avoid=recent.slice(-3).map(x=>x.trim().slice(0,8)).filter(Boolean)
  return [mode,'你平时的说话习惯：'+voices[index%voices.length]+' 以自己的角色设定为准，别把职业当口头禅。',
    instincts[mood%instincts.length],
    '别写主持串词、攻略、点评报告或服务话术。别硬塞网络梗、语气词和表情。句子长短随说话的念头走。',
    avoid.length?'刚才已经有人这样起头：'+JSON.stringify(avoid)+'。换自己的说法。':''
  ].filter(Boolean).join('\n')
}
export function ownHistory(n:number,said:{who?:number;text:string}[],votes:string[]){
  const earlier=said.filter(e=>e.who===n).slice(-3).map(e=>e.text.slice(0,130))
  const rows=votes.slice(-3).map(v=>{
    const pairs=Array.from(v.matchAll(/(\d+)\s*→\s*(\d+|弃票)/g))
    const own=pairs.find(p=>+p[1]===n)?.[2]
    const against=pairs.filter(p=>+p[2]===n).map(p=>p[1]+'号')
    return [own?(own==='弃票'?'你弃票':'你投了'+own+'号'):'',against.length?against.join('、')+'投了你':''].filter(Boolean).join('，')
  }).filter(Boolean)
  return [earlier.length?'你之前亲口说过：'+JSON.stringify(earlier):'',rows.length?'上一轮公开票里与你有关的部分：'+rows.join(' / '):'',
    earlier.length||rows.length?'记得自己的立场。可以改口，但得有桌上刚发生的事让你动摇。':''].filter(Boolean).join('\n')
}
export function speech(raw:string,who:string,n?:number){
  let t=raw.trim().replace(/^[“"「]|[」”"]$/gu,'').trim()
  const labels=[who,...(n?[n+'号',n+' 号',n+'号 '+who,n+' 号 '+who]:[])].filter(Boolean)
  for(const name of labels){
    if(t.startsWith(name+'：')||t.startsWith(name+':')){t=t.slice(name.length+1).trim();break}
  }
  return t
}
