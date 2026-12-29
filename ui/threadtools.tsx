import {useState} from 'react'
import {FastForward,GitBranch,Save,Search,Shuffle,Trash2} from 'lucide-react'
import type {Bookmark,Room} from './types.ts'
import {IconButton,Field,Modal,Confirm} from './widgets.tsx'
import {desk} from './desk.ts'
import {clock,dateText,short} from './bridge.ts'
import {eventChoices} from './threads.ts'
import './threadtools.css'

export function jump(id:string){
  const node=document.getElementById('post-'+id)
  if(!node){window.dispatchEvent(new CustomEvent('thread-jump',{detail:id}));return}
  node.scrollIntoView({block:'center',behavior:'instant'})
  node.getAnimations().forEach(a=>a.cancel())
  node.animate([{background:'var(--selected)'},{background:'transparent'}],{duration:1050,easing:'ease-out'})
}
export function SearchLine({r,close}:{r:Room;close:()=>void}){
  const [q,find]=useState('')
  const term=q.trim().toLowerCase()
  const found=r.lines.filter(l=>[l.name,l.text,l.label].some(s=>s?.toLowerCase().includes(term))).reverse().slice(0,120)
  const goto=(id:string)=>{close();requestAnimationFrame(()=>jump(id))}
  return <Modal title="查找消息" close={close} width={520}>
    <div className="search wide"><Search size={16}/><input autoFocus aria-label="查找消息" placeholder="关键词或发言人" value={q} onChange={e=>find(e.target.value)}
      onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&found.length)goto(found[0].id)}}/></div>
    {!found.length&&<p className="sub">没有匹配的消息</p>}
    <div className="line-hits">{found.map(l=>{
      const start=Math.max(0,l.text.toLowerCase().indexOf(term)-40)
      return <button key={l.id} onClick={()=>goto(l.id)}><div className="row"><b className="grow clip">{l.name}</b><small className="sub">{l.day?'第 '+l.day+' 天 · ':''}{dateText(l.at)}　{clock(l.at)}</small></div>
      <p>{start?'…':''}{short(l.text.slice(start),130)}</p></button>
    })}</div>
  </Modal>
}
export function Timeline({r,close}:{r:Room;close:()=>void}){
  const [label,type]=useState(''),[remove,del]=useState<Bookmark>(),[active,pick]=useState<Bookmark>()
  const [name,rename]=useState('')
  const fallback=r.world?'第 '+r.world.day+' 天 · '+(r.world.place||'日常'):dateText(Date.now())+'　'+clock(Date.now())
  const save=()=>{desk.checkpoint(r,label.trim()||fallback);type('')}
  return <Modal title="存档与回溯" close={close} width={492}>
    <div className="row"><input className="grow" maxLength={40} value={label} aria-label="存档名称" placeholder={fallback} onChange={e=>type(e.target.value)}
      onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)save()}}/>
      <button className="btn primary" onClick={save}><Save size={14}/>保存进度</button></div>
    {!r.bookmarks?.length&&<div className="sub">还没有存档</div>}
    <div className="line-hits">{r.bookmarks?.map(b=><div className="row timeline" key={b.id}>
      <div className="col grow"><b className="clip">{b.label}</b>
        <small className="sub">{b.auto?'自动 · ':''}{dateText(b.when)}　{clock(b.when)} · {b.end} 条消息</small>
        {b.last&&<span className="clip">{r.lines[b.end-1].text}</span>}</div>
      <IconButton label="删除存档" onClick={()=>del(b)}><Trash2 size={15}/></IconButton>
      <button className="btn mini" onClick={()=>{pick(b);rename((r.name.slice(0,24)+' · '+b.label).slice(0,45))}}><GitBranch size={14}/>从这里继续</button>
    </div>)}</div>
    {remove&&<Confirm title="删除这个存档？" detail={remove.label} danger ok="删除" close={()=>del(undefined)} submit={()=>{r.bookmarks=r.bookmarks?.filter(b=>b.id!==remove.id);desk.update(r,false);del(undefined)}}/>}
    {active&&<Modal title="从存档新建房间" close={()=>pick(undefined)} width={416} footer={<><button className="btn" onClick={()=>pick(undefined)}>取消</button><button className="btn primary" onClick={()=>{desk.branch(r,active,name);close()}}>新建分支</button></>}>
      <Field label="房间名称"><input aria-label="分支名称" maxLength={45} value={name} onChange={e=>rename(e.target.value)}/></Field>
      <span className="sub">原房间和后续进度将完整保留。</span>
    </Modal>}
  </Modal>
}
export function Events({r,close}:{r:Room;close:()=>void}){
  const [offset,roll]=useState(0)
  const [event,edit]=useState('')
  const items=eventChoices(r,offset)
  return <Modal title="日常插曲" close={close} width={490} footer={<>
    <button className="inline neutral mr-auto" onClick={()=>roll(offset+3)}><Shuffle size={14}/>换一组</button>
    <button className="btn primary" disabled={!event.trim()} onClick={()=>{desk.safe(desk.event(r,event));close()}}><FastForward size={15}/>加入剧情</button>
  </>}>
    <div className="event-options">{items.map(t=><button key={t} className={event===t?'active':''} onClick={()=>edit(t)}>{t}</button>)}</div>
    <textarea rows={3} aria-label="剧情内容" placeholder="自定义插曲" maxLength={1200} value={event} onChange={e=>edit(e.target.value)}/>
  </Modal>
}
