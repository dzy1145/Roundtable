import {useState} from 'react'
import {Check,ArrowUp,ArrowRight,BookOpen,ChevronRight,Pause,Play,RefreshCw,Trophy,Vote,X} from 'lucide-react'
import type {Room,Seat} from './types.ts'
import {desk} from './desk.ts'
import {Avatar,IconButton,Modal,Select} from './widgets.tsx'
import {RoomError,useBottom} from './room.tsx'
import type {Mystery} from './mystery.ts'
import {answerers,candidates,computerTurns,isIdentity,letter,leaders,matchModels,myTurn,numbers,pending,scoreboard,variants} from './mystery.ts'
import './mystery.css'

function Face({s,size=29}:{s:Seat;size?:number}){
  return <Avatar n={s.avatar} color={s.color} size={size} soft/>
}
const playerName=(g:Mystery,n:number)=>n+' 号 '+g.players[n-1].name+(n===g.me?' · 你':'')
function Topic({g,index}:{g:Mystery;index:number}){
  const q=g.questions[index],identity=isIdentity(g),contest=g.variant==='contest',blind=g.variant==='blind'
  return <article className="quiz-round">
    <div className="round-rule"><span>第 {index+1} 题</span></div>
    <h2>{q.topic}</h2>
    {q.revealed&&answerers(g).map(n=>{
      const actor=g.players[n-1]
      return <div className="party-line quiz-answer" key={n}>
        {identity?<Face s={actor}/>:!contest&&<i className="letter">{letter(n)}</i>}
        <div className="col grow">
          {identity?<small>{playerName(g,n)}</small>:contest&&<small>匿名回答</small>}
          <span>{q.answers[n]}</span>
          {blind&&g.result&&<small className={g.order[n-1]===g.match[n]?'hit':'miss'}>{g.labels[g.order[n-1]-1]}　{g.order[n-1]===g.match[n]?'猜对了':'你选了 '+g.labels[g.match[n]-1]}</small>}
        </div>
      </div>
    })}
    {q.closed&&!blind&&<>
      <div className="party-note finale"><b>{identity?(g.variant==='human'?'真人':'模仿者'):'本轮模型'}</b>
        <span>{identity?playerName(g,g.target):g.labels[g.order[index]-1]}</span>
        {g.variant==='human'&&<span>最高票　{leaders(g).map(n=>n+' 号').join('、')}</span>}
        {g.variant==='robot'&&<span>你的选择　{q.votes[g.me]} 号</span>}
      </div>
      <div className="ballot-grid">
        {numbers(g.players.length).map(n=><div key={n} className="row">
          <Face s={g.players[n-1]} size={24}/><span className="clip">{g.players[n-1].name}{n===g.me?' · 你':''}</span><ArrowRight size={13}/>
          <span className="clip">{identity?q.votes[n]+' 号':g.labels[q.votes[n]-1]}</span>
          {q.votes[n]===(identity?g.target:g.order[index])&&<Check size={14} className="hit"/>}
        </div>)}
      </div>
    </>}
  </article>
}
function Scores({g}:{g:Mystery}){
  return <div className="party-people">{scoreboard(g).map(p=><div className="row score-row" key={p.n}><Face s={g.players[p.n-1]} size={26}/><span className="grow clip">{p.name}{p.n===g.me?' · 你':''}</span><b>{p.points} 分</b></div>)}</div>
}
function Picks({g,r}:{g:Mystery;r:Room}){
  const values=['',...numbers(g.labels.length).map(String)]
  const labels=Object.fromEntries([['','选择模型'],...g.labels.map((x,i)=>[String(i+1),x])])
  const select=(n:number,value:number)=>{
    const other=numbers(g.models.length).find(i=>g.match[i]===value)
    if(other&&other!==n)g.match[other]=g.match[n]||0
    g.match[n]=value;desk.update(r,false)
  }
  return <div className="blind-picks">
    {numbers(g.models.length).map(n=><div className="row" key={n}>
      <b className="letter">{letter(n)}</b>
      {g.result?<div className="grow col"><b>{g.labels[g.order[n-1]-1]}</b><small className={g.match[n]===g.order[n-1]?'hit':'miss'}>{g.match[n]===g.order[n-1]?'猜对了':'你选了 '+g.labels[g.match[n]-1]}</small></div>:
      <Select title={'答案 '+letter(n)} value={String(g.match[n]||'')} labels={labels} values={values} set={v=>select(n,Number(v))}/>}
    </div>)}
  </div>
}
function PromptBox({r,onDone,follow}:{r:Room;onDone:()=>void;follow:boolean}){
  const g=r.mystery!,unused=g.topics.filter(t=>!g.questions.some(q=>q.topic===t))
  const [i,next]=useState(0)
  const fallback=unused[i%unused.length]??''
  const [changed,touched]=useState(false)
  const draft=changed?r.draft??fallback:r.draft||fallback
  const ask=()=>{
    if(!draft.trim())return
    desk.mysteryInput(r,'question',draft)
    if(g.phase==='reply')onDone()
  }
  return <div className="block tight">
    <div className="row">
      <b className="grow">{follow?'继续追问':g.phase==='score'?'下一题':'给大家出题'}</b>
      <button className="inline neutral" onClick={()=>{next(i+1);touched(false);delete r.draft;desk.update(r,false)}}><RefreshCw size={13}/>换一题</button>
      {follow&&<IconButton label="取消追问" onClick={()=>{delete r.draft;desk.update(r,false);onDone()}}><X size={15}/></IconButton>}
    </div>
    <textarea aria-label="本轮题目" maxLength={600} rows={2} value={draft} placeholder={fallback}
      onChange={e=>{touched(true);desk.stage(r,e.target.value);desk.refresh()}}
      onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&!e.shiftKey){e.preventDefault();ask()}}}/>
    <div className="row"><span className="grow"/><button className="btn primary" disabled={!draft.trim()} onClick={ask}>出题<ArrowRight size={15}/></button></div>
  </div>
}
function GuessBallot({r}:{r:Room}){
  const g=r.mystery!,[pick,choose]=useState(0),identity=isIdentity(g)
  return <div className="block tight">
    <div className="options">{candidates(g,g.me).map(n=>
      <button key={n} aria-pressed={pick===n} className={'btn mini'+(pick===n?' active':'')} onClick={()=>choose(n)}>{identity?playerName(g,n):g.labels[n-1]}</button>)}</div>
    <div className="row"><span className="grow"/><button className="btn primary" disabled={!pick} onClick={()=>desk.mysteryInput(r,'vote',pick)}><Vote size={15}/>{identity?'确认投票':'锁定猜测'}</button></div>
  </div>
}

const help={
  human:'只有你是真人。最多答 3 题，大家一起投票。只有你单独票数最高才输。',
  robot:'有人故意用机器口吻回答。最多问 3 题，你投中就赢。',
  blind:'同一道题会发给所有候选模型。最多追问两次，字母代号不变。每个模型只能选一次，重复选择会交换位置。',
  contest:'每题随机抽一款模型回答，可能重复。你和伙伴分别猜本轮的模型，所有猜测收齐后公布。猜对得一分，累计分最高者获胜。'
}
export function MysteryRoom({r}:{r:Room}){
  const g=r.mystery!,identity=isIdentity(g),blind=g.variant==='blind',job=desk.jobs.get(r.id)
  const [rules,show]=useState(false),[follow,more]=useState(false),[review,recap]=useState(false)
  const [focus,setFocus]=useState(0)
  const q=g.questions.at(-1),active=g.phase==='vote'||g.phase==='reply',mine=myTurn(g),missing=pending(g)
  const log=useBottom([g.questions.length,g.phase,follow])
  const draft=r.draft??''
  const next=()=>desk.safe(desk.playMystery(r))
  const answer=()=>{if(draft.trim())desk.mysteryInput(r,'answer',draft)}
  const ready=g.phase==='decide'
  const finish=()=>{
    if(!blind){desk.mysteryInput(r,'begin');return}
    try{matchModels(g,g.match);desk.update(r)}catch(e){desk.error(e)}
  }
  const total=g.phase==='vote'?g.players.length:answerers(g).length
  return <div className="split party mystery">
    <section className="party-main">
      <div className="row party-title"><button className="inline neutral" onClick={()=>show(true)}><BookOpen size={15}/>规则</button>
        <span className="grow"/><span className="sub">{variants[g.variant]}　{g.questions.length} / {g.limit} 题</span>
      </div>
      <div className="party-history scroll" ref={log.list} onScroll={log.check}>
        {!q&&<div className="quiz-opening"><h2>{variants[g.variant]}</h2><p>{help[g.variant]}</p></div>}
        {g.questions.map((_,i)=><Topic key={i} g={g} index={i}/>)}
      </div>
      {log.below&&<button className="btn mini latest" onClick={log.bottom}>回到最新</button>}
      <div className="turn-box party-actions">
        <RoomError r={r}/>
        {g.result?<div className="row"><Trophy size={18}/><strong className="grow">{g.result}</strong><button className="btn mini" onClick={()=>recap(true)}>查看本局<ChevronRight size={13}/></button></div>:
          g.phase==='topic'||g.phase==='score'||follow?
          <PromptBox r={r} follow={follow} onDone={()=>more(false)}/>:
          ready?<div className="row">
            {g.questions.length<g.limit&&<button className="btn" onClick={()=>more(true)}>继续追问</button>}
            <span className="grow"/>
            <button className="btn primary" onClick={finish} disabled={blind&&answerers(g).some(n=>!g.match[n])}>
              {blind?'揭晓配对':'开始投票'}<ArrowRight size={15}/>
            </button>
          </div>:
          active&&<div className="block tight">
            <div className="row">
              <b>{g.phase==='vote'?'已交票':'已作答'} {total-missing.length} / {total}</b>
              <span className="grow sub">{job&&<span className="dots"><i/><i/><i/></span>}</span>
              {job?<button className="btn mini" onClick={()=>desk.stop(r)}><Pause size={14}/>暂停</button>:
                !!computerTurns(g).length&&<button className="btn mini" onClick={next}><Play size={14}/>继续未完成席位</button>}
            </div>
            {mine&&g.phase==='reply'?<div className="row">
              <textarea aria-label="我的回答" value={draft} maxLength={240} rows={2} placeholder={r.user+' 的回答'}
                onChange={e=>{desk.stage(r,e.target.value);desk.refresh()}}
                onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&!e.shiftKey){e.preventDefault();answer()}}}/>
              <IconButton className="send" label="提交回答" onClick={answer} disabled={!draft.trim()}><ArrowUp size={18}/></IconButton>
            </div>:mine?<GuessBallot r={r}/>:null}
          </div>}
      </div>
    </section>
    <aside className="party-side scroll">
      {identity?<><b>{g.variant==='human'?'你的身份 · 真人':'寻找模仿者'}</b>
        <div className="party-people">{g.players.map((s,i)=><div className="party-person" key={i}>
          <Face s={s} size={34}/><div className="col grow"><b className="clip">{playerName(g,i+1)}</b>
            <small className="sub">{s.job}{g.result&&g.target===i+1?(g.variant==='human'?' · 真人':' · 模仿者'):''}</small>
          </div>
        </div>)}</div></>:<>
        <b>{blind&&q?.revealed?'配对':'候选模型'}</b>
        {blind&&q?.revealed?<Picks g={g} r={r}/>:<div className="candidate-list">{g.labels.map(l=><span key={l}>{l}</span>)}</div>}
        {!blind&&<><div className="divider"/><b>积分榜</b><Scores g={g}/></>}
      </>}
    </aside>
    {rules&&<Modal title={variants[g.variant]} close={()=>show(false)} width={420}><p className="smalltext">{help[g.variant]}</p></Modal>}
    {review&&<Modal title={g.result} close={()=>recap(false)} width={590}>
      {g.questions.length>1&&<div className="options">{g.questions.map((_,i)=><button key={i} className={'btn mini'+(focus===i?' active':'')} onClick={()=>setFocus(i)}>第 {i+1} 题</button>)}</div>}
      <Topic g={g} index={focus}/>
    </Modal>}
  </div>
}
