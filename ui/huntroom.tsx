import {useRef,useState} from 'react'
import {ArrowUp,ArrowRight,AtSign,BookOpen,ChevronRight,Pause,Play,RefreshCw,Trophy,Vote} from 'lucide-react'
import {desk} from './desk.ts'
import {Avatar,IconButton,Modal} from './widgets.tsx'
import {RoomError,useBottom} from './room.tsx'
import {electorate,huntName,huntPending,huntPhases,huntRound,huntRule,isBallot,living,nextSpeaker,targets} from './hunt.ts'
import type {Hunt,HuntRound} from './hunt.ts'
import type {Room} from './types.ts'
import './hunt.css'

function PlayerLine({game:g,n,text}:{game:Hunt;n:number;text:string}){
  const p=g.players[n-1]
  return <div className={'party-line'+(n===g.me?' own':'')}>
    <Avatar n={p.avatar} color={p.color} size={32} soft/>
    <div className="col grow"><small>{huntName(g,n)}{n===g.me?' · 你':''}</small><span>{text}</span></div>
  </div>
}
function Ballots({game:g,box,extra=false}:{game:Hunt;box:Record<number,number>;extra?:boolean}){
  const counts=Object.values(box).reduce<Record<number,number>>((a,n)=>{a[n]=(a[n]??0)+1;return a},{})
  return <div className="hunt-results">
    <div className="row"><b>{extra?'加投':'票数'}</b>
      {Object.keys(counts).map(Number).sort((a,b)=>counts[b]-counts[a]).map(n=><span key={n}>{g.players[n-1].name} {counts[n]} 票</span>)}
    </div>
    <details><summary>投票去向</summary>
      <div className="ballot-grid">{Object.entries(box).map(([from,to])=>
        <div key={from} className="row"><span>{huntName(g,+from)}</span><ArrowRight size={12}/><span>{huntName(g,to)}</span></div>
      )}</div>
    </details>
  </div>
}
function Round({game:g,round:t,i}:{game:Hunt;round:HuntRound;i:number}){
  const revealed=t.seats.every(n=>t.opening[n])
  const defended=t.tied.length>0&&t.tied.every(n=>t.defense[n])
  return <article className="hunt-round">
    <div className="round-rule"><span>第 {i+1} 轮</span></div>
    <h2>{t.topic}</h2>
    {revealed&&t.seats.map(n=><PlayerLine game={g} key={n} n={n} text={t.opening[n]}/>)}
    {!!t.debate.length&&<div className="round-rule">自由讨论</div>}
    {t.debate.map((l,j)=><PlayerLine game={g} key={j} n={l.who} text={l.text}/>)}
    {(!!t.out||!!t.tied.length)&&<Ballots game={g} box={t.votes}/>}
    {!!t.tied.length&&<div className="party-note"><b>平票辩解</b>{t.tied.map(n=>g.players[n-1].name).join('、')}</div>}
    {defended&&t.tied.map(n=><PlayerLine game={g} key={n} n={n} text={t.defense[n]}/>)}
    {defended&&!!t.out&&<Ballots game={g} box={t.runoff} extra/>}
    {!!t.out&&<div className="party-note finale">
      <b>{t.draw?'再平票 · 抽签出局':'投票出局'}</b>{huntName(g,t.out)} · {t.out===g.me?'真人':'AI'}
    </div>}
  </article>
}
function VoteBox({room:r}:{room:Room}){
  const g=r.hunt!,[pick,choose]=useState(0)
  return <div className="row hunt-pick">
    {targets(g,g.me).map(n=><button key={n} className={'btn mini'+(pick===n?' active':'')} aria-pressed={pick===n}
      onClick={()=>choose(n)}>{huntName(g,n)}</button>)}
    <button className="btn primary" disabled={!pick} onClick={()=>desk.huntInput(r,'vote',pick)}><Vote size={15}/>确认投票</button>
  </div>
}
export function HuntRoom({r}:{r:Room}){
  const g=r.hunt!,t=huntRound(g),job=desk.jobs.get(r.id)
  const [rules,show]=useState(false),[review,recap]=useState(false),[index,focus]=useState(0)
  const input=useRef<HTMLTextAreaElement>(null)
  const alive=living(g),total=electorate(g).length,pending=huntPending(g),mine=pending.includes(g.me)
  const debate=g.phase==='debate',draft=r.draft??'',voting=isBallot(g)
  const fresh=g.phase==='opening'&&!Object.keys(t.opening).length
  const idle=debate&&!job&&!nextSpeaker(g,()=>0)
  const unfinished=debate||!fresh&&pending.some(n=>n!==g.me)
  const log=useBottom([g.rounds.length,g.phase,t.debate.length])
  const next=()=>desk.safe(desk.playHunt(r))
  const submit=()=>{if(draft.trim())desk.huntInput(r,'say',draft)}
  const stage=(text:string)=>{desk.stage(r,text);desk.refresh()}
  const hint=debate?'插一句…':g.phase==='defense'?'替自己辩一句…':'你会怎么说？'
  return <div className="split party hunt">
    <section className="party-main">
      <div className="row party-title"><button className="inline neutral" onClick={()=>show(true)}><BookOpen size={15}/>规则</button>
        <span className="grow"/><span className="sub">第 {g.rounds.length} 轮　{huntPhases[g.phase]}</span>
      </div>
      <div className="party-history scroll" ref={log.list} onScroll={log.check}>
        {g.rounds.map((turn,i)=><Round key={i} round={turn} game={g} i={i}/>)}
      </div>
      {log.below&&<button className="btn mini latest" onClick={log.bottom}>回到最新</button>}
      <div className="turn-box party-actions">
        <RoomError r={r} action={unfinished&&!job&&!idle?next:undefined}/>
        {g.result?<div className="row"><Trophy size={18}/><strong className="grow">{g.result}</strong><button className="btn mini" onClick={()=>recap(true)}>查看本局<ChevronRight size={13}/></button></div>:
          g.phase==='between'?<div className="row"><b className="grow">还剩 {alive.length} 人</b>
            <button className="btn primary" onClick={()=>desk.huntInput(r,'next')}>下一轮<ArrowRight size={15}/></button></div>:
          <div className="block tight">
            <div className="row">
              <b>{debate?'自由讨论':fresh?'开场发言':(voting?'已交票 ':g.phase==='defense'?'已辩解 ':'已发言 ')+(total-pending.length)+' / '+total}</b>
              <span className="grow sub">{job&&<span className="dots"><i/><i/><i/></span>}</span>
              {job?<button className="btn mini" onClick={()=>desk.stop(r)}><Pause size={14}/>暂停</button>:
                fresh?<button className="inline neutral" onClick={()=>desk.huntInput(r,'change')}><RefreshCw size={13}/>换话题</button>:
                idle?<button className="btn mini" onClick={()=>desk.huntInput(r,'pass')}>先不说</button>:
                unfinished&&!desk.errors.has(r.id)&&<button className="btn mini" onClick={next}><Play size={14}/>继续</button>}
            </div>
            {mine&&voting?<VoteBox room={r} key={g.phase}/>:mine||debate?<div className="row">
              <textarea ref={input} aria-label="我的发言" value={draft} maxLength={180} rows={2} placeholder={hint}
                onChange={e=>stage(e.target.value)}
                onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();submit()}}}/>
              <IconButton className="send" label="发送发言" disabled={!draft.trim()} onClick={submit}><ArrowUp size={18}/></IconButton>
            </div>:null}
          </div>}
      </div>
    </section>
    <aside className="party-side scroll">
      <div className="row"><b>在场 {alive.length} / {g.players.length}</b><span className="grow"/><span className="sub">你是真人</span></div>
      <div className="party-people">{g.players.map((p,i)=>{
        const n=i+1,out=!alive.includes(n),mention=debate&&!out&&n!==g.me
        return <div className={'party-person'+(out?' out':n===g.me?' current':'')} key={n}>
          <Avatar n={p.avatar} color={p.color} size={33} soft/>
          <div className="col grow"><b className="clip">{huntName(g,n)}{n===g.me?' · 你':''}</b>
            <small className="sub">{out?'第 '+(g.rounds.findIndex(round=>round.out===n)+1)+' 轮出局':p.job}</small>
          </div>
          {mention&&<IconButton label={'点名 '+p.name} onClick={()=>{stage((draft+'@'+p.name+' ').slice(0,180));input.current?.focus()}}><AtSign size={14}/></IconButton>}
        </div>
      })}</div>
    </aside>
    {rules&&<Modal title="谁是真人" close={()=>show(false)} width={410}>
      <b>{huntRule}</b>
      <p>每人先说一句，再聊几句，一起投票。</p>
      <p className="sub">平票的人各辩一句，其他人加投。全员平票就一起重投。再平票则抽签。</p>
    </Modal>}
    {review&&<Modal title={g.result} close={()=>recap(false)} width={580}>
      {g.rounds.length>1&&<div className="options">{g.rounds.map((_,i)=>
        <button key={i} className={'btn mini'+(index===i?' active':'')} onClick={()=>focus(i)}>第 {i+1} 轮</button>)}</div>}
      <Round game={g} round={g.rounds[index]} i={index}/>
    </Modal>}
  </div>
}
