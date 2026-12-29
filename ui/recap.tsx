import {useState} from 'react'
import {ChevronRight} from 'lucide-react'
import type {Room,Seat} from './types.ts'
import {Avatar,Modal} from './widgets.tsx'
import {card} from './party.ts'
import './recap.css'

function Ballots({text,kind}:{text:string;kind:string}){
  const groups=new Map<string,string[]>()
  for(const [,who,target] of text.matchAll(/(\d+)\s*→\s*(\d+|弃票)/g)){
    groups.set(target,[...(groups.get(target)??[]),who])
  }
  if(!groups.size)return <p>{text}</p>
  const rows=Array.from(groups).sort((a,b)=>b[1].length-a[1].length)
  return <section className="ballot-result">
    <b>{kind}</b>
    {rows.map(([pick,from])=><div className="tally-row" key={pick}>
      <strong>{pick==='弃票'?pick:pick+' 号'}</strong>
      <span className="tally-bar"><i style={{width:from.length/rows[0][1].length*100+'%'}}/></span>
      <span>{from.length} 人</span><span className="sub">{from.map(n=>n+' 号').join('、')}</span>
    </div>)}
  </section>
}
function Spoken({n,seat,text,label}:{n:number;seat:Seat;text:string;label?:string}){
  return <div className="review-line">
    <Avatar n={seat.avatar} size={30} color={seat.color} soft/>
    <div><small>{n} 号 {seat.name}　{label}</small><p>{text}</p></div>
  </div>
}
export function Recap({r,close}:{r:Room;close:()=>void}){
  const g=r.game,p=r.party,soup=p?.type==='soup'?p:null,under=p?.type==='under'?p:null
  const [round,choose]=useState(1)
  if(!g?.winner&&!p?.result)return null
  const logs=g?.logs.filter(l=>l.day===round&&!['入夜','身份','本局规则','终局','投票','讨论'].includes(l.label))
  const events=p?.log.filter(e=>e.round===round&&!['终局','身份','发牌','汤底','汤面'].includes(e.kind))
  const rounds=Array.from(new Set(g?g.logs.map(l=>l.day):p!.log.map(e=>e.round))).filter(n=>n>0)
  const peers=(g?.players??p!.players)
  const me=g?.me??p?.me
  return <Modal title={soup?'汤底与问答':'身份与票型'} width={624} close={close}>
    <div className="review-outcome"><h2>{g?.winner||p?.result}</h2>
      {soup?<><p>{soup.story.face}</p><p><b>汤底　</b>{soup.story.answer}</p><small>{soup.count} 问　{peers[soup.host-1].seat.name} 主持　{Math.max(0,soup.hint)} 条提示</small></>:
      <div className="review-seats">{peers.map(a=><div className="row" key={a.n}>
        <Avatar n={a.seat.avatar} color={a.seat.color} size={29}/>
        <div className="col grow"><b className="clip">{a.n} 号　{a.seat.name}{me===a.n?' · 你':''}</b>
          <small>{[a.role,under?card(under,a.n):'',g?.players[a.n-1].dead||(!a.alive?'出局':'')].filter(Boolean).join(' · ')}</small></div>
      </div>)}</div>}
    </div>
    <div className="options review-tabs">{rounds.map(n=><button key={n} className={'btn mini'+(n===round?' active':'')} aria-pressed={n===round} onClick={()=>choose(n)}>第 {n} {g?'天':'轮'}</button>)}</div>
    <div className="review-record" key={round}>
      {soup&&events?.map((e,i)=>{
        if(e.kind==='回答')return null
        if(e.kind==='提问'&&e.who){
          const answer=events.slice(i+1).find(x=>x.kind==='回答')?.text
          return <Spoken key={i} n={e.who} seat={peers[e.who-1].seat} label={answer??'未作答'} text={e.text}/>
        }
        return <p key={i}><b>{e.kind}　</b>{e.text}</p>
      })}
      {under&&events?.map((e,i)=>e.who?
        <Spoken key={i} n={e.who} seat={peers[e.who-1].seat} text={e.text} label={e.kind==='平票辩解'?'辩解':''}/>:
        e.kind.endsWith('开票')?<Ballots key={i} text={e.text} kind={e.kind}/>:<p key={i}><b>{e.kind}　</b>{e.text}</p>)}
      {g&&logs?.map((l,i)=>l.who?null:l.label.endsWith('票型')?<Ballots key={i} kind={l.label} text={l.text}/>:
        <p key={i}><b>{l.label}　</b>{l.text}</p>)}
      {g&&logs?.some(l=>l.who)&&<details><summary>当日发言<ChevronRight size={15}/></summary>
        {logs.map((l,i)=>l.who&&<Spoken key={i} n={l.who} seat={peers[l.who-1].seat} label={l.label} text={l.text}/>)}
      </details>}
    </div>
  </Modal>
}
