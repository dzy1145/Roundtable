import {useState} from 'react'
import {Gauge} from 'lucide-react'
import type {Room} from './types.ts'
import {desk} from './desk.ts'
import {Field,Modal,Segmented,Switch} from './widgets.tsx'

export function Pace({r}:{r:Room}){
  const [open,show]=useState(false)
  const [auto,run]=useState(!!r.continuous),[max,limit]=useState(r.cap??0)
  const calls=r.calls??0
  const invalid=max!==0&&(!Number.isInteger(max)||max<1||max>999||max<calls)
  function save(){
    r.cap=max||undefined;r.continuous=auto
    if(desk.errors.get(r.id)?.startsWith('已达到本局'))desk.errors.delete(r.id)
    desk.update(r,false);show(false)
  }
  if(r.game?.players.some(p=>p.n!==r.game?.me&&p.seat.manual))return null
  return <>
    <button className="btn mini" disabled={desk.jobs.has(r.id)} aria-label="对局节奏" title="对局节奏与模型调用上限"
      onClick={()=>{run(!!r.continuous);limit(r.cap??0);show(true)}}><Gauge size={15}/>{r.mystery||r.hunt?'本局':r.continuous?'连续':'分轮'} · {calls}{r.cap?'/'+r.cap:''} 次</button>
    {open&&<Modal title="对局节奏" close={()=>show(false)} width={425} footer={<><button className="btn" onClick={()=>show(false)}>取消</button><button className="btn primary" disabled={invalid} onClick={save}>保存</button></>}>
      {!r.mystery&&!r.hunt&&<Field label="自动推进"><Segmented value={auto?'auto':'round'} items={[['round',r.game?'每天暂停':'每轮暂停'],['auto','连续到终局']]} set={v=>run(v==='auto')}/></Field>}
      <div className="row"><span className="grow">限制本局模型调用</span><Switch label="限制本局模型调用" value={max!==0} set={v=>limit(v?Math.min(calls+20,999):0)}/></div>
      {max!==0&&<Field label="最多调用"><input aria-label="最多调用" type="number" min={Math.max(1,calls)} max={999} value={Number.isFinite(max)?max:''} onChange={e=>limit(e.target.valueAsNumber||NaN)}/></Field>}
      <p className="sub">本局已发起 {calls} 次请求，含中断和失败。轮到你、请求失败或达到上限时暂停。</p>
    </Modal>}
  </>
}
