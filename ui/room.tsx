import {memo,useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react'
import {History,MessageCirclePlus,Reply,Search,Dices,ArrowDown,ArrowUp,AtSign,Bookmark,BookmarkCheck,BookOpen,CalendarPlus,Check,ChevronDown,ChevronRight,Download,Ellipsis,Feather,LoaderCircle,MapPin,MessageSquarePlus,PanelRight,Pause,Pin,Play,Plus,RefreshCw,Settings2,Trash2,UsersRound,X} from 'lucide-react'
import type {Room,Line,Seat,World,Note} from './types.ts'
import {bindLabel,modelSeat,modes,strategyNames} from './types.ts'
import {desk} from './desk.ts'
import {clock,dateText,uid} from './bridge.ts'
import {Avatar,Avatars,CopyButton,Field,IconButton,Markdown,Modal,ModeIcon,Select,Confirm,Segmented} from './widgets.tsx'
import {PersonalCard} from './person.tsx'
import {MysteryRoom} from './mysteryroom.tsx'
import {HuntRoom} from './huntroom.tsx'
import {SeatEditor,buttons} from './connections.tsx'
import {Setup,StrategyFields} from './lobby.tsx'
import {WolfRoom} from './wolfroom.tsx'
import {PartyRoom} from './partyroom.tsx'
import {Pace} from './pace.tsx'
import {Events,jump,SearchLine,Timeline} from './threadtools.tsx'
import {bookmark,quote} from './threads.ts'

export function EditorInRoom({r,seat,close}:{r:Room;seat:Seat;close:()=>void}){
  return <SeatEditor value={seat} scope="房间伙伴" room={r} close={close} onSave={next=>{
    r.seats=r.seats.map(x=>x.id===seat.id?next:x)
    r.lines=r.lines.map(l=>l.from===seat.id?{...l,avatar:next.avatar,color:next.color}:l)
    for(const p of (r.game??r.party)?.players??[])if(p.seat.id===seat.id)p.seat=next
    desk.update(r)
  }}/>
}
export function RoomControls({r,close}:{r:Room;close:()=>void}){
  const [name,rename]=useState(r.name),[strategy,style]=useState(r.strategy),[limit,cap]=useState(r.limit)
  const [ctx,context]=useState(r.context),[remove,confirm]=useState(false)
  const [edit,show]=useState<Seat|null>(null),[more,add]=useState(false)
  const isTalk=r.mode==='talk'||r.mode==='life'
  const saving=desk.jobs.has(r.id)
  const save=()=>{
    r.name=name.trim()||r.name;r.context=ctx;r.strategy=strategy;r.limit=limit
    desk.update(r);close()
  }
  const available=[...desk.lib.cards,...desk.lib.configs.map(modelSeat)].filter(s=>!r.seats.some(x=>x.id===s.id||x.name===s.name))
  const table=r.game??r.party
  const members=table?table.players.filter(p=>p.n!==table.me).map(p=>p.seat):r.seats
  return <Modal title="房间设置" close={close} footer={<><IconButton className="red mr-auto" label="删除房间" disabled={saving} onClick={()=>confirm(true)}><Trash2 size={17}/></IconButton>{buttons(close,save)}</>}>
    <Field label="房间名称"><input aria-label="房间名称" value={name} maxLength={45} onChange={e=>rename(e.target.value)}/></Field>
    {isTalk&&<StrategyFields value={strategy} limit={limit} change={(s,n)=>{style(s);cap(n)}}/>}
    {isTalk&&<Field label="房间约定"><textarea rows={3} value={ctx} maxLength={4000} onChange={e=>context(e.target.value)}/></Field>}
    {!r.mystery&&!r.hunt&&<Field label="伙伴与模型" optional={isTalk&&<IconButton label="邀请伙伴" disabled={saving||r.seats.length>=12} onClick={()=>add(true)}><Plus size={16}/></IconButton>}>
      <div className="groupbox">
        {members.map(s=><div className="row members" key={s.id}>
          <button className="row personline grow" disabled={saving||s.manual} onClick={()=>show(s)}><Avatar n={s.avatar} color={s.color} size={28}/><span className="grow clip">{s.name}</span><span className="sub">{bindLabel(s,desk.lib.configs)}</span><ChevronRight size={14}/></button>
          {isTalk&&r.seats.length>1&&<IconButton label={'移出 '+s.name} disabled={saving} onClick={()=>{r.seats=r.seats.filter(x=>x.id!==s.id);r.pending=undefined;desk.update(r)}}><X size={13}/></IconButton>}
        </div>)}
      </div>
    </Field>}
    <div className="row"><button className="btn mini" onClick={()=>{r.pinned=!r.pinned;desk.update(r)}}><Pin size={14}/>{r.pinned?'取消置顶':'置顶'}</button>
      <button className="btn mini" onClick={()=>desk.safe(desk.export(r))}><Download size={14}/>导出记录</button></div>
    {edit&&<EditorInRoom r={r} seat={edit} close={()=>show(null)}/>}
    {more&&<Modal title="邀请伙伴" close={()=>add(false)} width={410}>
      {!available.length&&<span className="sub">没有可邀请的伙伴</span>}
      {available.map(s=><button className="choice" key={s.id} onClick={()=>{r.seats.push({...s});desk.update(r);add(false)}}><Avatar n={s.avatar} color={s.color}/><span className="grow">{s.name}</span><span className="sub">{bindLabel(s,desk.lib.configs)}</span><Plus size={14}/></button>)}
    </Modal>}
    {remove&&<Confirm title="永久删除房间？" detail={'「'+r.name+'」的消息、草稿、记忆、进度和本地备份都将删除，无法恢复。'} ok="永久删除" danger close={()=>confirm(false)} submit={()=>desk.safe(desk.remove(r.id))}/>}
  </Modal>
}
export function RoomError({r,action,label='重试'}:{r:Room;action?:()=>void;label?:string}){
  const error=desk.errors.get(r.id)
  if(!error)return null
  return <div className="error-row"><span className="grow">{error}</span>
    {action&&<button className="inline" onClick={action}><RefreshCw size={13}/>{label}</button>}
    <IconButton label="关闭错误" onClick={()=>{desk.errors.delete(r.id);desk.refresh()}}><X size={14}/></IconButton></div>
}
export const Bubble=memo(function Bubble({line,r,keep,saved,onQuote}:{line:Line;r:Room;keep?:(line:Line)=>void;saved?:boolean;onQuote?:(l:Line)=>void}){
  if(line.from==='system'){
    return line.label?<div className="system-note"><b>{line.label}</b><span>{line.text}</span></div>:<div className="stamp">{line.text}</div>
  }
  const user=line.from==='user'
  return <div className={'bubble-row'+(user?' self':'')}>
    <Avatar n={line.avatar} color={line.color} size={38} soft/>
    <div className="message-block">
      <div className="message-head"><b>{line.name}</b>
        {line.label&&<span className="small-label">{line.label}</span>}
        {line.model&&<span>{line.model}</span>}
        <time>{clock(line.at)}</time>
        <div className="msg-tool">{onQuote&&<IconButton label="引用回复" onClick={()=>onQuote(line)}><Reply size={15}/></IconButton>}<CopyButton text={line.text}/>{r.world&&keep&&<IconButton label={saved?'已记住':'加入共同记忆'} onClick={()=>keep(line)}>{saved?<BookmarkCheck size={15}/>:<Bookmark size={15}/>}</IconButton>}</div>
      </div>
      {line.quote&&<button className="quoted" title="定位原消息" onClick={()=>jump(line.quote!.id)}><b>{line.quote.name}</b><span className="clip">{line.quote.text}</span></button>}
      <div className="bubble">{user?<div className="raw">{line.text}</div>:line.label==='未应用的回复'?<details><summary>模型原文<ChevronRight size={14}/></summary><pre>{line.text}</pre></details>:<Markdown text={line.text}/>}</div>
    </div>
  </div>
})
export function useBottom(deps:unknown[]){
  const list=useRef<HTMLDivElement>(null),pinned=useRef(true)
  const [below,button]=useState(false)
  const check=()=>{
    const node=list.current
    if(!node)return
    pinned.current=node.scrollHeight-node.scrollTop-node.clientHeight<75
    button(!pinned.current)
  }
  const bottom=()=>{const node=list.current;if(node){node.scrollTop=node.scrollHeight;pinned.current=true;button(false)}}
  useLayoutEffect(()=>{if(pinned.current)bottom()},deps)
  return {list,below,bottom,check}
}
export function Transcript({r,empty,onRemember,onQuote}:{r:Room;empty?:React.ReactNode;onQuote?:(l:Line)=>void;onRemember?:(l:Line)=>void}){
  const job=desk.jobs.get(r.id)
  const [end,page]=useState<number|null>(null)
  const stop=end??r.lines.length,first=Math.max(0,stop-120)
  const scroll=useBottom([stop,end,end===null?job?.stream:undefined,end===null?job?.name:undefined])
  const last=r.lines.at(-1)
  const latest=()=>{page(null);requestAnimationFrame(scroll.bottom)}
  useLayoutEffect(()=>{if(last?.from==='user')latest()},[last?.id])
  useEffect(()=>{
    const locate=(e:Event)=>{
      const id=(e as CustomEvent<string>).detail
      const index=r.lines.findIndex(l=>l.id===id)
      if(index<0)return
      page(index+60>=r.lines.length?null:Math.min(r.lines.length,Math.max(120,index+60)))
      requestAnimationFrame(()=>{if(document.getElementById('post-'+id))jump(id)})
    }
    window.addEventListener('thread-jump',locate)
    return ()=>window.removeEventListener('thread-jump',locate)
  },[r])
  return <div className="transcript">
    <div className="scroll messages" ref={scroll.list} onScroll={scroll.check}>
      <div className="thread">
        {!r.lines.length&&!job&&empty}
        {first>0&&<button className="inline neutral history-page" onClick={()=>{page(first);requestAnimationFrame(scroll.bottom)}}><ArrowUp size={13}/>较早消息</button>}
        {r.lines.slice(first,stop).map((line,j)=>{
          const i=j+first
          return <div id={'post-'+line.id} key={line.id}>
            {(j===0||dateText(line.at)!==dateText(r.lines[i-1].at)||line.day!==r.lines[i-1].day)&&
              <div className="stamp">{line.day?'第 '+line.day+' 天 · ':''}{dateText(line.at)}</div>}
            <Bubble r={r} line={line} keep={onRemember} onQuote={onQuote} saved={r.world?.notes.some(n=>n.id===line.id)}/>
          </div>
        })}
        {end!==null&&<button className="inline neutral history-page" onClick={()=>{page(end+120>=r.lines.length?null:end+120);requestAnimationFrame(()=>{if(scroll.list.current)scroll.list.current.scrollTop=0})}}>较新消息<ArrowDown size={13}/></button>}
        {end===null&&job&&<div className="bubble-row pending">
          {job.name?<Avatar n={job.avatar} color={job.color} size={38} soft/>:<LoaderCircle size={20} className="spin"/>}
          <div className="message-block"><div className="message-head"><b>{job.name||job.what}</b>{job.name&&<span>{job.what}</span>}<span className="dots"><i/><i/><i/></span></div>
            {job.stream&&<div className="raw">{job.stream.split('[[')[0]}</div>}</div>
        </div>}
      </div>
    </div>
    {(scroll.below||end!==null)&&<IconButton className="to-bottom" label="回到底部" onClick={latest}><ArrowDown size={16}/></IconButton>}
  </div>
}
function Notes({r,close,initial}:{r:Room;close:()=>void;initial?:Line}){
  const [world,set]=useState<World>(()=>structuredClone(r.world!))
  const [tab,choose]=useState<'notes'|'roles'|'scene'>('notes')
  const [owner,scope]=useState(initial?world.notes.find(n=>n.id===initial.id)?.owner??'all':'all'),[text,write]=useState(initial?(world.notes.find(n=>n.id===initial.id)?.text??initial.name+'：'+initial.text.slice(0,1700)):'')
  const [draftId,setDraftId]=useState(initial?.id)
  const [current,select]=useState<Note|null>(initial?world.notes.find(n=>n.id===initial.id)??null:null)
  const [pick,person]=useState(r.seats[0].id)
  function saveNote(){
    const n:Note={id:current?.id??draftId??uid(),text:text.trim(),owner,sticky:true,day:current?.day??initial?.day??world.day,when:current?.when??Date.now()}
    set({...world,notes:[...world.notes.filter(k=>k.id!==n.id),n]});select(null);write('');setDraftId(undefined)
  }
  const confirm=()=>{
    const w={...world}
    if(text.trim()){
      const id=current?.id??draftId??uid()
      w.notes=[...w.notes.filter(k=>k.id!==id),{id,text:text.trim(),owner,sticky:true,day:current?.day??initial?.day??world.day,when:current?.when??Date.now()}]
    }
    if(w.day!==r.world!.day||w.place!==r.world!.place||w.time!==r.world!.time){
      bookmark(r,'第 '+r.world!.day+' 天 · 转场前',true)
      r.world=w;desk.add(r,'system',[w.place,w.time].filter(Boolean).join(' · ')||'新的一天')
    }
    r.world=w;desk.update(r);close()
  }
  return <Modal title="世界记忆" close={close} footer={buttons(close,confirm)} width={564}>
    <Segmented value={tab} items={[['notes','经历'],['roles','身份与关系'],['scene','世界设定']]} set={choose}/>
    {tab==='notes'&&<>
      <div className="row"><div className="grow"><Select title="记忆归属" values={['all',...r.seats.map(s=>s.id)]} value={owner} set={scope}
        labels={{all:'共同记忆',...Object.fromEntries(r.seats.map(s=>[s.id,s.name+' 的记忆']))}}/></div>
        <button className="btn mini" disabled={!text.trim()} onClick={saveNote}><Check size={15}/>{current?'更新':'记下'}</button></div>
      <textarea aria-label="记忆内容" value={text} onChange={e=>write(e.target.value)} rows={3} maxLength={1800} placeholder="值得记住的事"/>
      <div className="notes">
        {world.notes.length===0&&<div className="sub">还没有记录</div>}
        {world.notes.slice().reverse().map(n=><div key={n.id} className="memory">
          <div className="row"><span className="sub grow">第 {n.day||1} 天 · {n.owner==='all'?'共同记忆':r.seats.find(s=>s.id===n.owner)?.name??'离开的伙伴'}</span>
            <IconButton label={n.sticky?'取消固定':'固定'} onClick={()=>set({...world,notes:world.notes.map(k=>k.id===n.id?{...k,sticky:!k.sticky}:k)})}><Pin size={13} fill={n.sticky?'currentColor':'none'}/></IconButton>
            <IconButton label="移除记忆" onClick={()=>{if(current?.id===n.id){select(null);write('')}set({...world,notes:world.notes.filter(x=>x.id!==n.id)})}}><X size={14}/></IconButton>
          </div>
          <button onClick={()=>{select(n);scope(n.owner);write(n.text)}}>{n.text}</button>
        </div>)}
      </div>
    </>}
    {tab==='roles'&&<>
      <div className="roster">{r.seats.map(s=><button className={pick===s.id?'selected':''} key={s.id} onClick={()=>person(s.id)}><Avatar n={s.avatar} color={s.color} size={26}/>{s.name}</button>)}</div>
      <Field label="在这个世界的身份"><input maxLength={120} placeholder={r.seats.find(s=>s.id===pick)?.job} value={world.roles[pick]??''} onChange={e=>set({...world,roles:{...world.roles,[pick]:e.target.value}})}/></Field>
      <Field label="和其他人的关系"><textarea rows={5} maxLength={1800} placeholder="刚刚认识" value={world.bonds[pick]??''} onChange={e=>set({...world,bonds:{...world.bonds,[pick]:e.target.value}})}/></Field>
    </>}
    {tab==='scene'&&<>
      <Field label="世界背景"><textarea rows={5} maxLength={8000} value={world.setting} onChange={e=>set({...world,setting:e.target.value})}/></Field>
      <Field label="我的身份"><input maxLength={120} value={world.userRole} onChange={e=>set({...world,userRole:e.target.value})}/></Field>
      <div className="grid2"><Field label="地点"><input value={world.place} maxLength={50} onChange={e=>set({...world,place:e.target.value})}/></Field>
        <Field label="时间"><input maxLength={50} value={world.time} onChange={e=>set({...world,time:e.target.value})}/></Field></div>
      <div className="row"><span className="grow">第 {world.day} 天</span><button className="btn" onClick={()=>set({...world,day:world.day+1})}><CalendarPlus size={14}/>推进一天</button></div>
    </>}
  </Modal>
}
function Talk({r,side,settings}:{r:Room;side:boolean;settings:()=>void}){
  const w=r.world
  const [draft,setDraft]=useState(r.draft??''),[menu,mention]=useState(false),[edit,show]=useState<Seat|null>(null)
  const [notes,openNotes]=useState<Line|true|null>(null)
  const [event,startEvent]=useState(false)
  const job=desk.jobs.get(r.id),field=useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(()=>{
    if(field.current){field.current.style.height='1px';field.current.style.height=Math.min(field.current.scrollHeight,136)+'px'}
  },[draft])
  useEffect(()=>{field.current?.focus()},[r.id])
  const type=(text:string)=>{setDraft(text);desk.stage(r,text);mention(text.endsWith('@')||text.endsWith('＠'))}
  const send=()=>{
    if(!draft.trim())return
    desk.safe(desk.send(r,draft));setDraft('');mention(false);field.current?.focus()
  }
  const at=(name:string)=>{type(draft.replace(/[@＠]$/,'')+'@'+name+' ');mention(false);field.current?.focus()}
  const quotePost=useCallback((l:Line)=>{r.quoting=quote(l);desk.stage(r,r.draft??'');desk.refresh();field.current?.focus()},[r])
  const rememberPost=useCallback((line:Line)=>{if(!desk.jobs.has(r.id))openNotes(line);else desk.notify('本轮结束后可编辑记忆')},[r])
  return <div className="split">
    <div className="chat">
      {w&&<button className="scene" disabled={!!job} onClick={()=>openNotes(true)}><MapPin size={14}/>第 {w.day} 天{w.place&&'　'+w.place}{w.time&&' · '+w.time}<ChevronRight size={13}/></button>}
      <Transcript r={r} onQuote={quotePost} empty={<div className="start-screen">
        <Avatars seats={r.seats} size={47} max={7}/><h2>{r.name}</h2>
        <p>{w?.setting||r.context||r.seats.map(s=>s.name).join('、')}</p>
        <button className="btn" onClick={()=>desk.safe(desk.send(r,'',[r.seats[0]]))}><Feather size={15}/>由{r.seats[0].name}开场</button>
      </div>} onRemember={rememberPost}/>
      <div className="composer-wrap"><div className="composer-align">
        <RoomError r={r} action={r.pending?()=>desk.safe(desk.resume(r)):undefined} label="继续"/>
        {!job&&r.pending&&!desk.errors.has(r.id)&&<div className="row paused"><span className="grow">发言已暂停</span><button className="inline" onClick={()=>desk.safe(desk.resume(r))}><Play size={13}/>继续</button>
          <IconButton label="结束本轮" onClick={()=>{r.pending=undefined;desk.update(r)}}><X size={13}/></IconButton></div>}
        <div className="composer">
          {r.quoting&&<div className="quoted"><b>{r.quoting.name}</b><span className="clip grow">{r.quoting.text}</span><IconButton label="取消引用" onClick={()=>{r.quoting=undefined;desk.stage(r,draft);desk.refresh()}}><X size={14}/></IconButton></div>}
          <textarea aria-label="消息" ref={field} maxLength={40000} rows={1} value={draft} placeholder={job?'插一句…':w?'说点什么，或写下你的动作…':r.strategy==='mention'?'@ 一位伙伴…':'发消息…'} onChange={e=>type(e.target.value)}
            onKeyDown={e=>{
              if(e.nativeEvent.isComposing||e.keyCode===229)return
              if(e.key==='Escape'){mention(false);return}
              if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();send()}
            }}/>
          <div className="row compose-actions">
            <IconButton label="点名" onClick={()=>mention(!menu)}><AtSign size={17}/></IconButton>
            {w&&<IconButton label="日常插曲" disabled={!!job} onClick={()=>startEvent(true)}><Dices size={17}/></IconButton>}
            <button className="inline neutral" onClick={settings}>{strategyNames[r.strategy]}<ChevronDown size={13}/></button>
            <div className="grow"/>
            {job&&<button className="btn mini" onClick={()=>desk.stop(r)}><Pause size={13}/>暂停</button>}
            <IconButton label={job?'插话':'发送'} className="send" disabled={!draft.trim()} onClick={send}><ArrowUp size={20} strokeWidth={2.4}/></IconButton>
          </div>
          {menu&&<><button className="catch" aria-label="收起点名" onClick={()=>mention(false)}/><div className="menu mention">
            {r.seats.map(s=><button key={s.id} onClick={()=>at(s.name)}><Avatar n={s.avatar} color={s.color} size={24}/>{s.name}</button>)}
            <button onClick={()=>at('全体')}><UsersRound size={17}/>全体</button></div></>}
        </div>
      </div></div>
    </div>
    {side&&<aside className="panel scroll">
      <h3>伙伴 <IconButton label="管理伙伴" onClick={settings}><Settings2 size={15}/></IconButton></h3>
      {r.seats.map(s=><div className="member-action" key={s.id}>
        <button className="row member" onClick={()=>show(s)} disabled={!!job}><Avatar n={s.avatar} color={s.color} size={33} soft/><span className="col grow"><strong className="clip">{s.name}</strong><small className="sub clip">{bindLabel(s,desk.lib.configs)}</small></span></button>
        {job?.name===s.name?<LoaderCircle size={14} className="spin"/>:<IconButton label={'请'+s.name+'接话'} disabled={!!job} onClick={()=>desk.safe(desk.send(r,'',[s]))}><MessageCirclePlus size={15}/></IconButton>}
      </div>)}
      {w&&<><div className="divider"/><h3>世界记忆<IconButton label="编辑世界记忆" disabled={!!job} onClick={()=>openNotes(true)}><BookOpen size={15}/></IconButton></h3>
        <div className="sub smalltext">{w.setting}</div>
        {r.seats.map(s=>w.bonds[s.id]&&<div className="bond" key={s.id}><b>{s.name}</b><span>{w.bonds[s.id]}</span></div>)}
        {w.notes.slice(-3).reverse().map(n=><button className="mini-note" key={n.id} disabled={!!job} onClick={()=>openNotes(true)}><span>第 {n.day??1} 天 · {n.owner==='all'?'共同':r.seats.find(p=>p.id===n.owner)?.name}</span>{n.text}</button>)}
      </>}
    </aside>}
    {edit&&<EditorInRoom r={r} seat={edit} close={()=>show(null)}/>}
    {notes&&<Notes r={r} initial={notes===true?undefined:notes} close={()=>openNotes(null)}/>}
    {event&&<Events r={r} close={()=>startEvent(false)}/>}
  </div>
}
export function RoomView({r}:{r:Room}){
  const [side,toggle]=useState(true),[options,show]=useState(false),[again,setup]=useState(false)
  const [timeline,openTimeline]=useState(false),[find,search]=useState(false)
  useEffect(()=>{
    function key(e:KeyboardEvent){
      if((r.mode==='talk'||r.mode==='life')&&e.ctrlKey&&e.key.toLowerCase()==='f'&&!document.querySelector('dialog[open]')){
        e.preventDefault();search(true)
      }
    }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  },[r.id])
  const talk=r.mode==='talk'||r.mode==='life'
  return <div className="room">
    <div className="room-top">
      <span className="room-symbol"><ModeIcon mode={r.mode} size={19}/></span>
      <button className="col room-name" onClick={()=>show(true)}><strong className="clip">{r.name}</strong><span className="sub">{r.mode==='identity'&&r.mystery?'旧版身份局':modes[r.mode]} · {r.hunt?r.hunt.players.length+' 人局':r.mystery?r.mystery.labels.length?r.mystery.labels.length+' 款模型':r.mystery.players.length+' 人局':r.game?r.game.size+' 人局':r.seats.length+' 位伙伴'}</span></button>
      <div className="grow"/>
      <PersonalCard r={r}/>
      {!talk&&!r.game?.winner&&!r.party?.result&&!r.mystery?.result&&!r.hunt?.result&&<Pace r={r}/>}
      {(r.game?.winner||r.party?.result||r.mystery?.result||r.hunt?.result)&&<button className="btn mini" onClick={()=>setup(true)}><RefreshCw size={14}/>再来一局</button>}
      {talk&&<IconButton label="查找消息" onClick={()=>search(true)}><Search size={17}/></IconButton>}
      {talk&&<IconButton label="存档与回溯" disabled={desk.jobs.has(r.id)} onClick={()=>openTimeline(true)}><History size={17}/></IconButton>}
      {talk&&<IconButton label="用此队伍新建房间" onClick={()=>setup(true)}><MessageSquarePlus size={17}/></IconButton>}
      {talk&&<IconButton label={side?'收起侧栏':'展开侧栏'} onClick={()=>toggle(!side)}><PanelRight size={17}/></IconButton>}
      {!talk&&<IconButton label="导出记录" onClick={()=>desk.safe(desk.export(r))}><Download size={17}/></IconButton>}
      <IconButton label="房间设置" onClick={()=>show(true)}><Ellipsis size={20}/></IconButton>
    </div>
    {talk?<Talk r={r} side={side} settings={()=>show(true)}/>:r.hunt?<HuntRoom r={r}/>:r.mystery?<MysteryRoom r={r}/>:r.party?<PartyRoom r={r}/>:<WolfRoom r={r}/>}
    {timeline&&<Timeline r={r} close={()=>openTimeline(false)}/>}
    {find&&<SearchLine r={r} close={()=>search(false)}/>}
    {options&&<RoomControls r={r} close={()=>show(false)}/>}
    {again&&<Setup initial={r.seats} again={talk?undefined:r} close={()=>setup(false)}/>}
  </div>
}
