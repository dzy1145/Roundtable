import {useState} from 'react'
import {ArrowUp,BookOpen,Eye,EyeOff,Lightbulb,Pause,Play,SkipForward,Trophy,Vote,LockKeyhole,ChevronRight} from 'lucide-react'
import type {Room} from './types.ts'
import {desk} from './desk.ts'
import {answers,card,choices,partyPhases,person,revealSoup,soupHint,speaker,voting} from './party.ts'
import {Avatar,Confirm,IconButton,Modal} from './widgets.tsx'
import {RoomError,useBottom} from './room.tsx'
import {Recap} from './recap.tsx'
import './party.css'

export function PartyRoom({r}:{r:Room}){
  const g=r.party!,under=g.type==='under'?g:null,soup=g.type==='soup'?g:null
  const turn=speaker(g),me=g.me?person(g,g.me):null,active=turn?person(g,turn):null
  const job=desk.jobs.get(r.id),ballot=voting(g)
  const mine=!!me&&(ballot?!!under?.queue.includes(g.me):turn===g.me)
  const pending=ballot&&under?.queue.some(n=>n!==g.me)
  const [rules,showRules]=useState(false),[open,peek]=useState(false),[finish,ending]=useState(false)
  const [option,choose]=useState(0)
  const [review,recap]=useState(false)
  const log=useBottom([g.log.length,job?.name,g.result])
  const options=under?choices(under,g.me):[]
  const draft=r.draft??''
  const canPost=mine&&(ballot?options.includes(option):!job&&!!draft.trim())
  const submit=(answer?:string)=>{
    if(!mine||!answer&&!canPost)return
    if(ballot)desk.vote(r,option)
    else if(!job)desk.safe(desk.playParty(r,true,{text:answer??draft.trim()}))
    choose(0)
  }
  const word=under&&me?card(under,me.n):''
  const privateInfo=under&&me||soup&&g.me===soup.host
  const phase=partyPhases[g.phase]
  const start=(auto:boolean)=>desk.safe(desk.playParty(r,auto))
  return <div className="split party">
    <section className="party-main">
      <div className="row party-title">
        <button className="inline neutral" onClick={()=>showRules(true)}><BookOpen size={15}/>规则</button>
        <span className="grow"/>
        {soup&&!!soup.story.hints.length&&!g.result&&<button disabled={!!job||soup.hint>=soup.story.hints.length} className="btn mini" onClick={()=>{soupHint(soup);desk.update(r);log.bottom()}}>
          <Lightbulb size={14}/>提示　{soup.hint}/{soup.story.hints.length}</button>}
        {soup&&!g.result&&<button className="btn mini" disabled={!!job} onClick={()=>ending(true)}>揭晓</button>}
        {privateInfo&&!g.result&&<button className="btn mini" onClick={()=>peek(!open)}>{open?<EyeOff size={14}/>:<Eye size={14}/>}{open?'收起':under?'我的词语':'查看汤底'}</button>}
        {under&&!g.result&&!me&&<button className="btn mini" onClick={()=>peek(!open)}>{open?<EyeOff size={14}/>:<Eye size={14}/>}{open?'公开视角':'全知视角'}</button>}
      </div>
      {open&&!g.result&&privateInfo&&<div className="secret-view"><LockKeyhole size={15}/><span>{soup?soup.story.answer:word?'我的词语　'+word:'你是白板，本局没有词语。'}</span></div>}
      <div className="party-history scroll" ref={log.list} onScroll={log.check}>
        {g.log.map((entry,i)=>{
          const p=entry.who?person(g,entry.who):null
          const nextRound=g.log[i-1]?.round!==entry.round
          if(entry.kind==='汤面')return <div key={i} className="soup-story"><small>汤面　·　{soup?.story.level}</small><h2>{soup?.story.title}</h2><p>{entry.text}</p></div>
          return <div key={i}>
            {nextRound&&<div className="round-rule"><span>第 {entry.round} 轮</span></div>}
            {p?<div className={'party-line'+(p.n===g.me?' own':'')+(entry.kind==='回答'?' verdict':'')}>
              <Avatar size={30} n={p.seat.avatar} color={p.seat.color} soft/><div className="grow col"><small>{under&&p.n+' 号　'}{p.seat.name}{p.n===g.me?' · 你':''}{entry.kind==='回答'?' · 主持人':''}</small><span>{entry.text}</span></div>
            </div>:<div className={'party-note'+(entry.kind==='汤底'||entry.kind==='终局'?' finale':'')}><b>{entry.kind}</b><span>{entry.text}</span></div>}
          </div>
        })}
      </div>
      {log.below&&<button className="btn mini latest" onClick={log.bottom}>回到最新</button>}
      <div className="turn-box party-actions">
        <RoomError r={r} action={(pending||!mine)&&!g.result&&!job?()=>start(ballot):undefined} label="重试本步"/>
        {g.result?<div className="row"><Trophy size={18}/><strong className="grow">{g.result}</strong><button className="btn mini" onClick={()=>recap(true)}>{soup?'汤底与问答':'身份与票型'}<ChevronRight size={13}/></button></div>:
          ballot&&under?<div className="block tight">
            <div className="row"><b>{phase}</b><span className="sub grow">已投 {under.votes.length} / {under.votes.length+under.queue.length}</span>
              {job?<button className="btn mini" onClick={()=>desk.stop(r)}><Pause size={14}/>暂停</button>:
              pending&&<button className="btn mini" onClick={()=>start(true)}><Play size={14}/>继续投票</button>}
            </div>
            {mine?<div className="options">
              {options.map(n=><button key={n} aria-pressed={option===n} title={person(under,n).seat.name} className={'btn mini'+(option===n?' active':'')} onClick={()=>choose(n)}>{n} 号</button>)}
              <button className="btn mini primary" disabled={!canPost} onClick={()=>submit()}><Vote size={14}/>确认投票</button></div>:
              <span className="sub">{under.votes.some(v=>v.who===g.me)?'你已投票 · ':''}等待 {under.queue.map(n=>n+' 号').join('、')}</span>}
          </div>:
          job?<div className="row"><span className="dots"><i/><i/><i/></span><span className="grow clip">{job.name} · {job.what}</span><button className="btn" onClick={()=>desk.stop(r)}><Pause size={15}/>暂停</button></div>:
          mine&&soup?.phase==='answer'?<div className="block tight"><b>主持人判定</b><div className="options">{answers.map(a=><button key={a} className={'btn mini'+(a==='猜中'?' primary':'')} onClick={()=>submit(a)}>{a}</button>)}</div></div>:
          mine?<div className="row"><textarea aria-label={soup?'我的问题':'我的描述'} value={draft} placeholder={soup?'提一个问题，或试着还原真相…':under?.phase==='duel'?'补充一条线索，为自己辩解…':'你会怎么描述这个词？'} maxLength={soup?400:180} rows={2}
            onChange={e=>{desk.stage(r,e.target.value);desk.refresh()}}
            onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&!e.shiftKey){e.preventDefault();submit()}}}/>
            <IconButton className="send" label={soup?'提问':'发言'} disabled={!canPost} onClick={()=>submit()}><ArrowUp size={18}/></IconButton></div>:
          <div className="row turn-controls"><div className="grow col"><b className="clip">{active?.seat.name} · {phase}</b><span className="sub">{r.continuous?'连续推进':me&&!me.alive?'已出局 · 观战中':g.me?'推进到我的行动或本轮结束':'旁观 · 按轮推进'}</span></div>
            <button className="btn" onClick={()=>start(false)}><SkipForward size={14}/>单步</button>
            <button className="btn primary" onClick={()=>start(true)}><Play size={14}/>{g.log.length===1?'开始':'继续'}</button></div>}
      </div>
    </section>
    <aside className="party-side scroll">
      <div className="row"><b>{g.result?'终局':'第 '+g.round+' 轮'}</b><span className="grow"/><span className="sub">{soup?soup.count+' / 60 问':g.players.filter(p=>p.alive).length+' / '+g.players.length+' 在场'}</span></div>
      {soup?<details className="case-card" open><summary>汤面<ChevronRight size={14}/></summary><p>{soup.story.face}</p></details>:
        under&&<div className="case-card">{under.spies} 名卧底{under.blank?' · 1 名白板':''}</div>}
      {soup&&soup.hint>0&&<details className="case-card" open><summary>线索<ChevronRight size={14}/></summary>{soup.story.hints.slice(0,soup.hint).map((t,i)=><p key={i}>{t}</p>)}</details>}
      <div className="party-people">{g.players.map(p=>{
        const selected=mine&&ballot&&options.includes(p.n)
        const visible=!!g.result||!p.alive||!g.me&&open
        return <button disabled={!selected} className={'party-person'+(p.n===turn?' current':'')+(!p.alive?' out':'')+(selected&&option===p.n?' marked':'')} key={p.n} onClick={()=>choose(p.n)}>
          <Avatar n={p.seat.avatar} color={p.seat.color} size={30}/><div className="col grow"><b className="clip">{under?p.n+' 号　':''}{p.seat.name}{p.n===g.me?' · 你':''}</b>
          <small className="sub clip">{soup?p.role:under&&visible?p.role+(p.alive?'':' · 出局')+((g.result||!g.me&&open)&&card(under,p.n)?' · '+card(under,p.n):''):ballot&&under?(under.queue.includes(p.n)?'待投票':under.votes.some(v=>v.who===p.n)?'已投票':'辩解席'):g.log.some(e=>e.round===g.round&&e.who===p.n)?'已发言':'等待发言'}</small></div>
          {turn===p.n&&<i/>}
        </button>
      })}</div>
    </aside>
    {rules&&<Modal title="本局规则" width={462} close={()=>showRules(false)}>
      {under?<><p className="smalltext">平民拿到相同的词，{under.spies} 名卧底拿到另一个相近的词。持词者不知道自己的阵营。轮流描述，不能直说手上的词，也不能重复别人的描述。</p>
        {under.blank&&<p className="smalltext">一名白板没有词。白板首轮不会第一个发言，留到最后三人时单独获胜。</p>}
        <p className="smalltext">全员同时投票，不能投自己。最后一票提交后统一开票。最高票出局并公开身份。若部分玩家并列第一，同票者辩解，其他玩家加投。再次平票或全员同票则无人出局。</p>
        <p className="smalltext">平民淘汰全部卧底和白板获胜。卧底人数达到在场人数一半时获胜。12 轮仍未分出胜负则平局。</p></>:
      <><p className="smalltext">猜题人轮流提出可判断是非的问题，一起还原故事。主持人独自掌握汤底，逐题判定，核心经过还原即可判为猜中。</p><p className="smalltext">提示依次公开。猜中、主动揭晓或用完 60 问后，汤底对全桌公开。</p></>}
    </Modal>}
    {review&&<Recap r={r} close={()=>recap(false)}/>}
    {finish&&soup&&<Confirm title="揭晓汤底？" detail="本局将结束，所有人都能看到答案。" ok="揭晓" close={()=>ending(false)} submit={()=>{revealSoup(soup);r.draft='';desk.errors.delete(r.id);desk.update(r);ending(false);log.bottom()}}/>}
  </div>
}
