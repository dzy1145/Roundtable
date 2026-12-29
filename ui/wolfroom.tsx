import {useState} from 'react'
import {ArrowUp,BookOpen,ChevronRight,Crown,Eye,EyeOff,LockKeyhole,Moon,Pause,Play,SkipForward,Sun,Trophy} from 'lucide-react'
import type {Room} from './types.ts'
import {desk} from './desk.ts'
import {action,visible,night,reveal,living,phaseText,player,rules,commonRules,rolesFor} from './wolf.ts'
import {Avatar,IconButton,Modal,Switch} from './widgets.tsx'
import {RoomError,useBottom} from './room.tsx'

export function WolfRoom({r}:{r:Room}){
  const g=r.game!,a=action(g),myTurn=!!a&&a.actor===g.me
  const job=desk.jobs.get(r.id)
  const dark=night(g.phase),hidden=dark&&!(g.vision&&!g.me)&&!myTurn
  const shown=visible(g)
  const log=useBottom([shown.length])
  const [draft,type]=useState(r.draft??''),[option,select]=useState<number|null>(null),[how,rulebook]=useState(false),[identity,look]=useState(false),[replay,summary]=useState(false)
  const current=g.me?player(g,g.me):null
  const phase=g.winner?'终局':hidden?'夜间行动':phaseText[g.phase]
  const valid=!!a&&(a.speak?!!draft.trim():a.options.some(o=>o.n===option))
  const manual=!!g.players.find(p=>p.n!==g.me)?.seat.manual
  const submit=()=>{
    if(!valid||job||!myTurn)return
    r.draft=''
    desk.safe(desk.play(r,true,a?.speak?{text:draft.trim()}:{pick:option!}))
    select(null);type('')
  }
  return <div className="split wolf">
    <section className="wolf-left">
      <div className="row game-actions">
        <button className="inline neutral" onClick={()=>rulebook(true)}><BookOpen size={15}/>规则</button>
        <div className="grow"/><span className="sub">{manual?'本地规则局':'模型对局'}</span>
        {current?<button className="btn mini" onClick={()=>look(!identity)}>{identity?<EyeOff size={14}/>:<Eye size={14}/>}{identity?current.n+' 号 · '+current.role:'我的身份'}</button>:
        !g.winner&&<div className="row"><span>全知</span><Switch label="全知视角" value={g.vision} set={v=>{g.vision=v;desk.update(r)}}/></div>}
      </div>
      <div className={'table-zone'+(dark?' night':'')}>
        <div className="oval">
          <div className="board-center">
            {g.winner?<Trophy size={29}/>:dark?<Moon size={28}/>:<Sun size={29}/>}
            <span>第 {g.day} {dark?'夜':'天'}</span>
            <b>{g.winner||phase}</b>
            <small>{living(g).length} / {g.size} 存活</small>
          </div>
          {g.players.map(p=>{
            const angle=(p.n-(g.me||1))*2*Math.PI/g.size+Math.PI/2
            const on=g.queue[0]===p.n&&!hidden,me=g.me===p.n
            const clickable=myTurn&&a&&!a.speak&&['attack','inspect','poison','vote','revote','pass','shoot','elect','reelect'].includes(g.phase)&&a.options.some(o=>o.n===p.n)
            const revealRole=reveal(g,p.n)&&(!g.me||identity||!!g.winner)
            return <button className={'chair'+(on?' speaking':'')+(!p.alive?' dead':'')+(me?' mine':'')+(clickable&&option===p.n?' pick':'')} key={p.n}
              disabled={!clickable} aria-label={p.n+' 号 '+p.seat.name} onClick={()=>select(p.n)} style={{left:(50+50*Math.cos(angle))+'%',top:(50+50*Math.sin(angle))+'%'}}>
              <span className="face"><Avatar n={p.seat.avatar} size={40}/><i>{p.n}</i>{g.mayor===p.n&&<Crown size={15}/>}</span>
              <b>{me?'你':p.seat.name}</b>
              <span className="roleName">{revealRole?p.role:(!p.alive?'出局':me?'我的座位':'')}{revealRole&&!p.alive?' · 出局':''}</span>
            </button>
          })}
        </div>
      </div>
      <div className="turn-box">
        <RoomError r={r} label="本步用本地规则" action={!myTurn&&a?()=>desk.safe(desk.play(r,false,undefined,true)):undefined}/>
        {g.winner?<div className="row"><b className="grow">{g.winner}</b><button className="btn primary" onClick={()=>summary(true)}>对局复盘<ChevronRight size={15}/></button></div>
          :job?<div className="row"><span className="dots"><i/><i/><i/></span><span className="grow">{hidden?'天黑请闭眼':(job.name?job.name+' · ':'')+job.what}</span><button className="btn" onClick={()=>desk.stop(r)}><Pause size={15}/>暂停</button></div>
          :myTurn&&a?<div className="block tight">
            <strong>{a.hint}</strong>
            {a.speak?<div className="row"><textarea aria-label="我的发言" value={draft} autoFocus onChange={e=>{type(e.target.value);desk.stage(r,e.target.value)}} placeholder="轮到你了…" maxLength={1200} rows={2}
              onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();submit()}}}/>
              <IconButton label="发言" className="send" disabled={!valid} onClick={submit}><ArrowUp size={18}/></IconButton></div>:
              <div className="options">{a.options.map(o=><button className={'btn mini'+(option===o.n?' active':'')} key={o.n} onClick={()=>select(o.n)}>{o.label}</button>)}
                <button className="btn mini primary" onClick={submit} disabled={!valid}>确认</button></div>}
          </div>:<div className="row turn-controls">
            <div className="grow col"><b>{hidden?'入夜':a?player(g,a.actor).seat.name+' · '+a.hint:phase}</b><span className="sub">{r.continuous?'连续推进':current?(current.alive?'推至我的行动或次夜':'已出局 · 观战中'):'旁观 · 按天推进'}</span></div>
            <button className="btn" onClick={()=>desk.safe(desk.play(r,false))}><SkipForward size={14}/>单步</button>
            <button className="btn primary" onClick={()=>desk.safe(desk.play(r,true))}><Play size={14}/>{g.day===1&&g.logs.length<=g.size+2?'开始':'继续'}</button>
          </div>}
      </div>
    </section>
    <aside className="game-log"><div className="row"><strong className="grow">{g.winner?'完整记录':'对局记录'}</strong>{!g.winner&&<span className="sub">{g.me?'个人视角':g.vision?'全知视角':'公开信息'}</span>}</div>
      <div className="scroll" ref={log.list} onScroll={log.check}>
        {shown.map((item,i)=>{
          const who=item.who?player(g,item.who):null
          const hide=!!g.me&&!identity&&!g.winner&&item.label==='身份'
          return <div key={i} className={'game-event'+(item.to?' private':'')+(who?' spoken':'')}>
            <span>{who&&<Avatar size={23} n={who.seat.avatar}/>}{item.to&&<LockKeyhole size={12}/>}{item.to&&(!g.me||g.winner)?item.to.join('、')+' 号 · ':''}{who?who.n+' 号 '+who.seat.name+' · ':''}{item.label}</span>
            {hide?<button className="inline" onClick={()=>look(true)}>查看身份</button>:<div>{item.text}</div>}
          </div>
        })}
      </div>
    </aside>
    {how&&<Modal title="本局规则" close={()=>rulebook(false)} width={460}>
      <div className="roster">{rolesFor(g.size).map((role,i)=><span key={i}>{role}</span>)}</div>
      <p className="smalltext">{rules(g.size)}{commonRules}</p>
      <p className="smalltext">狼人依次提议，票数相同时随机决定目标。预言家每夜查一人。投票阶段可弃票。警长决定白天发言顺序，出局后可移交或撕毁警徽。第 12 天仍未分胜负则为平局。</p>
    </Modal>}
    {replay&&<Modal title={g.winner} close={()=>summary(false)} width={490}>
      {g.players.map(p=><div className="row" key={p.n}><Avatar n={p.seat.avatar} size={30}/><b className="grow">{p.n} 号　{p.seat.name}</b><span>{p.role}</span><span className="sub">{p.dead||'存活'}</span></div>)}
    </Modal>}
  </div>
}
