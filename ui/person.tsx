import {useState} from 'react'
import {ChevronDown,Check} from 'lucide-react'
import type {Room,Seat} from './types.ts'
import {Avatar,AvatarPick,Modal} from './widgets.tsx'
import {desk} from './desk.ts'

export function PersonalCard({r}:{r:Room}){
  const [edit,show]=useState<Seat|null>(null)
  const table=r.game??r.party
  const card=r.persona
  if(!card||table&&!table.me)return null
  const save=()=>{
    if(!edit)return
    r.persona=edit;r.avatar=edit.avatar;r.color=edit.color
    r.lines=r.lines.map(l=>l.from==='user'?{...l,avatar:edit.avatar,color:edit.color}:l)
    if(table?.me)table.players[table.me-1].seat={...edit}
    if(r.mystery)r.mystery.players[r.mystery.me-1]={...edit}
    if(r.hunt)r.hunt.players[r.hunt.me-1]={...edit}
    desk.update(r,false);show(null)
  }
  return <>
    <button aria-label="我的角色卡" className="own-card" title={card.name+' · '+card.job} onClick={()=>show({...card})}>
      <Avatar n={card.avatar} color={card.color} size={26}/><strong>{card.name}</strong><ChevronDown size={13}/>
    </button>
    {edit&&<Modal title="我的角色卡" width={520} close={()=>show(null)} footer={<>
      <button className="btn" onClick={()=>show(null)}>取消</button>
      <button className="btn primary" onClick={save}><Check size={15}/>保存</button></>}>
      <div className="row form-head"><Avatar n={edit.avatar} color={edit.color} size={76} soft/>
        <div className="col grow"><h2>{edit.name}</h2><span>{[edit.job,r.world?.userRole].filter(Boolean).join(' · ')}</span></div>
      </div>
      <div className="smalltext">{edit.bio}</div>
      <div className="sub">{edit.tone}</div>
      <AvatarPick value={edit.avatar} color={edit.color} set={avatar=>show({...edit,avatar})} tint={color=>show({...edit,color})}/>
    </Modal>}
  </>
}
