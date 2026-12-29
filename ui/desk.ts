import {rpc, load, save, message, uid, clock, dateText, short} from './bridge.ts'
import {catalog,asConfig,displayModel,isApi,modes,initialModels} from './types.ts'
import {humanSeat,upgradeIdentity} from './identity.ts'
import {newHunt,huntVote,huntPhases,huntPending,huntPrompt,huntRound,huntJournal,nextSpeaker,submitLine,applyHuntReply,startHuntVote,nextHunt,changeTopic} from './hunt.ts'
import type {MysteryOptions} from './mystery.ts'
import {newMystery,askQuestion,beginBallot,aiSeat,myTurn,computerTurns,mysteryPrompt,submitAI,replyToQuestion,cast,mysteryJournal} from './mystery.ts'
import type {Seat,Room,Job,Config,Library,Model,Line,Client,World,Note,Mode,Team} from './types.ts'
import {acceptTurn,schedule,dialoguePrompt,parseDialogue} from './dialogue.ts'
import {newGame,move,action,botMove,parseMove,gamePrompt,phaseText,player,visible,night} from './wolf.ts'
import type {Move} from './wolf.ts'
import {newUnder,newSoup,voting,speaker,person,partyPhases,partyPrompt,parseParty,advance,publicJournal} from './party.ts'
import type {PartyMove,UnderOptions,SoupOptions} from './party.ts'
import {pairs,soups} from './puzzles.ts'
import {bookmark,forkRoom} from './threads.ts'
import type {Bookmark} from './types.ts'

export type Page='home'|'settings'|'connections'|'teams'|'room'
export type NewRoom={mode:Mode;name:string;context:string;seats:Seat[];world?:World;wolf?:{size:6|9;watch:boolean;local:boolean};under?:UnderOptions;soup?:SoupOptions;mystery?:MysteryOptions;hunt?:number}
const SYM='system'
const nap=(duration:number)=>new Promise(resolve=>setTimeout(resolve,duration))
function renameDuplicates(seats:Seat[],user:string){
  const names=new Set<string>([user])
  return seats.map(s=>{
    let count=1,name=s.name
    while(names.has(name))name=s.name+' '+(++count)
    names.add(name)
    return {...s,name}
  })
}
class Desk{
  lib:Library=catalog()
  loaded=false
  fatal=''
  page:Page='home'
  current=''
  rooms=new Map<string,Room>()
  clients:Client[]=[]
  models:Record<string,Model[]>={}
  jobs=new Map<string,Job>()
  errors=new Map<string,string>()
  unsaved=new Map<string,unknown>()
  toast=''
  toastTimer=0
  version=0
  listeners=new Set<()=>void>()
  saves=new Set<Promise<void>>()
  drafts=new Map<string,number>()
  stage(r:Room,value:string){
    r.draft=value
    clearTimeout(this.drafts.get(r.id))
    this.drafts.set(r.id,window.setTimeout(()=>{
      if(this.rooms.has(r.id))this.update(r,false)
    },550))
  }
  retrySave=()=>{
    for(const [key,value] of this.unsaved)this.persist(key,value)
    void Promise.allSettled([...this.saves]).then(()=>this.refresh())
  }
  token=0
  get room(){return this.rooms.get(this.current)}
  subscribe=(fn:()=>void)=>{this.listeners.add(fn);return ()=>{this.listeners.delete(fn)}}
  snapshot=()=>this.version
  refresh=()=>{this.version++;this.listeners.forEach(x=>x())}
  notify=(s:string)=>{this.toast=s;clearTimeout(this.toastTimer);this.toastTimer=window.setTimeout(()=>{this.toast='';this.refresh()},3400);this.refresh()}
  error=(e:unknown)=>this.notify(message(e))
  safe=(p:Promise<unknown>)=>{p.catch(this.error)}
  private persist(key:string,data:unknown){
    const saved=save(key,data).then(()=>{this.unsaved.delete(key)}).catch(e=>{this.unsaved.set(key,data);this.notify('保存失败 · '+message(e))})
    this.saves.add(saved);void saved.finally(()=>this.saves.delete(saved))
  }
  async start(){
    try{
      const loaded=await load<Library>('library')
      if(loaded?.schema===1){
        this.lib=loaded
        if(loaded.recent){
          delete loaded.recent
          // Discard legacy cross-room play history from both index generations.
          await save('library',loaded);await save('library',loaded)
        }
      }
      else if(loaded)throw new Error('此版本不能读取本地数据')
      this.loaded=true;this.refresh()
      await rpc('ready')
      this.safe(this.rescan())
    }catch(e){this.fatal=message(e);this.refresh()}
  }
  async rescan(){
    this.clients=await rpc<Client[]>('clients')
    this.refresh()
    await Promise.all(this.lib.configs.filter(c=>c.id===c.kind&&['agy','codex','doubao'].includes(c.kind)&&this.clients.some(x=>x.kind===c.kind&&x.path&&x.signedIn!==false))
      .map(c=>this.listModels(c).catch(()=>undefined)))
  }
  catalogFor(c:Config){return this.models[c.id]??initialModels[c.kind]}
  async listModels(c:Config){
    const items=await rpc<Model[]>('models',{config:c})
    if(!items.length)throw new Error('没有可显示的模型，可手动填写 ID')
    this.models[c.id]=items;this.refresh();return items.length
  }
  status(c:Config){
    if(isApi(c.kind))return c.base&&c.model?'已配置':'待配置'
    const found=this.clients.find(x=>x.kind===c.kind)
    return !found?'检测中':!found.path?'未找到':found.signedIn===false?'待登录':found.signedIn===true?'已登录':'已检测'
  }
  saveLib=()=>{this.persist('library',this.lib);this.refresh()}
  update(r:Room,touch=true){
    if(this.erasing.has(r.id))return
    clearTimeout(this.drafts.get(r.id));this.drafts.delete(r.id)
    this.rooms.set(r.id,r)
    if(touch)r.at=Date.now()
    this.persist('room-'+r.id,r)
    if(touch){
      this.lib.rooms=[{id:r.id,mode:r.mode,name:r.name,at:r.at,pinned:r.pinned,puzzle:r.party?.index},...this.lib.rooms.filter(x=>x.id!==r.id)]
      this.saveLib()
    }else this.refresh()
  }
  setPage(page:Page){
    this.token++;this.page=page;this.current='';this.refresh()
  }
  async open(id:string){
    const go=++this.token
    const room=this.rooms.get(id)??await load<Room>('room-'+id)
    if(!room)throw new Error('房间记录不存在')
    if(go!==this.token)return
    this.rooms.set(id,room);this.current=id;this.page='room'
    if(room.game&&!this.jobs.has(id))room.game.auto=false
    if(upgradeIdentity(room))this.update(room,false)
    this.refresh()
  }
  erasing=new Set<string>()
  async remove(id:string){
    if(this.erasing.has(id))return
    if(this.jobs.has(id))throw new Error('请先停止本房间的任务')
    this.erasing.add(id)
    clearTimeout(this.drafts.get(id));this.drafts.delete(id)
    try{
      await Promise.allSettled([...this.saves])
      const key='room-'+id
      await rpc('settleRoom',{room:id})
      const clean={...this.lib,rooms:this.lib.rooms.filter(x=>x.id!==id)}
      // Remove from the in-memory index before RPC so a different room finishing
      // in the background cannot put this one back into the fallback index.
      const previous=this.lib.rooms.find(x=>x.id===id)
      this.lib.rooms=clean.rooms;delete this.lib.recent
      try{await rpc('eraseRoom',{key,library:clean})}catch(e){
        if(previous)this.lib.rooms.push(previous)
        this.saveLib()
        throw e
      }
      this.unsaved.delete(key)
      this.rooms.delete(id);this.errors.delete(id)
      if(this.current===id)this.setPage('home')
      this.saveLib()
    }finally{this.erasing.delete(id)}
  }
  toggle(s:Seat){
    const index=this.lib.selected.findIndex(x=>x.id===s.id)
    if(index>=0)this.lib.selected.splice(index,1)
    else if(this.lib.selected.length<12)this.lib.selected.push({...s})
    else {this.notify('一支队伍最多 12 位伙伴');return}
    this.saveLib()
  }
  saveTeam(name:string,seats:Seat[]){
    const team:Team={id:uid(),name,seats:structuredClone(seats)}
    this.lib.teams.unshift(team);this.saveLib()
  }
  create(input:NewRoom){
    const human=humanSeat(input.seats)
    const seats=renameDuplicates(structuredClone(input.seats),human.name)
    if(!seats.length)throw new Error('请先选择伙伴')
    const r:Room={id:uid(),name:input.name.trim()||modes[input.mode],persona:human,user:human.name,avatar:human.avatar,color:human.color,
      seats,mode:input.mode,context:input.context,at:Date.now(),lines:[],limit:this.lib.limit,strategy:this.lib.strategy,
      world:input.world}
    if(input.hunt){
      r.hunt=newHunt(input.hunt,seats,human)
      r.persona=r.hunt.players[r.hunt.me-1]
    }else if(input.mystery){
      r.mystery=newMystery(input.mystery,seats,this.lib.configs,human)
      r.persona=r.mystery.players[r.mystery.me-1]
    }
    if(input.under||input.soup){
      const size=input.under?pairs.length:soups.length
      const latest=this.lib.rooms.filter(x=>x.mode===input.mode&&x.puzzle!==undefined&&x.puzzle>=0)
      const skip=Array.from(new Set(latest.map(x=>x.puzzle!))).slice(0,size-1).reverse()
      const g=r.party=input.under?newUnder({...input.under,skip},seats,human)
        :newSoup({...input.soup!,skip},seats,human)
      if(g.type==='under'&&g.me)r.continuous=true
    }
    if(input.wolf){
      const {size,watch,local}=input.wolf
      if(seats.length>size-(watch?0:1))throw new Error('已选伙伴超过空闲席位，请减少人数或选择更大的局')
      const members=seats.map(s=>({...s,manual:local}))
      r.game=newGame(size,members,watch?null:human)
    }
    this.update(r);void this.open(r.id)
    return r
  }
  add(r:Room,from:Seat|'user'|'system',text:string,label?:string,model?:string){
    const who=typeof from==='string'?{name:from===SYM?'房间':r.user,id:from,avatar:r.avatar,color:r.color}:from
    const l:Line={id:uid(),from:who.id,name:who.name,avatar:who.avatar,color:who.color,at:Date.now(),text,label,model,day:r.world?.day}
    r.lines.push(l)
    return l
  }
  begin(r:Room,what:string){
    if(this.erasing.has(r.id))throw new Error('正在删除房间')
    if(this.jobs.has(r.id))throw new Error('房间正在运行')
    const job:Job={what,room:r.id,abort:new AbortController(),stream:'',name:'',avatar:0,canStop:true}
    this.errors.delete(r.id);this.jobs.set(r.id,job);this.refresh();return job
  }
  finish(r:Room,job:Job,e?:unknown){
    if(this.jobs.get(r.id)!==job)return
    if(e&&!job.abort.signal.aborted)this.errors.set(r.id,message(e))
    this.jobs.delete(r.id)
    if(r.game)r.game.auto=false
    this.update(r)
  }
  stop(r:Room,drop=false){
    const job=this.jobs.get(r.id)
    if(!job?.canStop)return
    job.abort.abort()
    if(drop)r.pending=undefined
    this.finish(r,job)
  }
  async ask(actor:Seat,prompt:string,job:Job,display=true,stream=true,gameRoom?:Room){
    const cfg=asConfig(actor,this.lib.configs)
    if(!isApi(cfg.kind)){
      const status=this.status(cfg)
      if(status==='待登录'||status==='未找到')throw new Error(cfg.name+' '+status+'，请在「模型连接」中处理，或为伙伴更换模型')
    }
    if(gameRoom){
      if(gameRoom.cap&&(gameRoom.calls??0)>=gameRoom.cap)throw new Error('已达到本局调用上限，可在「对局节奏」中调整')
      gameRoom.calls=(gameRoom.calls??0)+1
      this.update(gameRoom,false)
    }
    if(display){job.name=actor.name;job.avatar=actor.avatar;job.color=actor.color;job.stream='';this.refresh()}
    const reply=await rpc<string>('ask',{config:cfg,prompt,room:job.room},job.abort.signal,stream&&display?d=>{
      job.stream+=d;this.refresh()
    }:undefined)
    job.abort.signal.throwIfAborted()
    return {reply,model:displayModel(cfg)}
  }
  private writeReply(r:Room,s:Seat,raw:string,model:string){
    const b=parseDialogue(raw)
    this.add(r,s,b.text,undefined,model)
    if(r.world){
      const w=r.world
      if(b.memory&&!w.notes.some(n=>n.text===b.memory&&n.owner===s.id)){
        const note:Note={id:uid(),text:b.memory,owner:s.id,when:Date.now(),day:w.day,sticky:false}
        w.notes.push(note)
      }
      if(b.bond)w.bonds[s.id]=b.bond
    }
    return b
  }
  async send(r:Room,text:string,forced?:Seat[]){
    if(!text.trim()&&!forced?.length)return
    if(this.jobs.has(r.id))this.stop(r,true)
    if(text.trim()){
      this.add(r,'user',text.trim()).quote=r.quoting
      r.draft='';r.quoting=undefined
    }
    r.pending=schedule(r,text,forced)
    this.errors.delete(r.id);this.update(r)
    if(r.pending)await this.resume(r)
  }
  checkpoint(r:Room,label:string){
    if(this.jobs.has(r.id))return
    bookmark(r,label.trim()||'存档 '+((r.bookmarks?.length??0)+1))
    this.update(r);this.notify('已存档')
  }
  branch(r:Room,mark:Bookmark,name?:string){
    const copy=forkRoom(r,mark,name)
    this.update(copy);void this.open(copy.id)
  }
  async event(r:Room,text:string){
    if(!text.trim()||!r.world||this.jobs.has(r.id))return
    bookmark(r,'第 '+r.world.day+' 天 · 插曲前',true)
    this.add(r,'system',text.trim(),'插曲')
    r.pending=schedule(r,text)
    this.errors.delete(r.id);this.update(r)
    if(r.pending)await this.resume(r)
  }
  async resume(r:Room){
    const job=this.begin(r,'正在思考')
    const prompt=(seat:Seat,history=r.lines)=>{
      const card=seat.localPersona?undefined:this.lib.cards.find(x=>x.id===seat.id)
      return dialoguePrompt(r,card?{...seat,tone:card.tone}:seat,history)
    }
    try{
      while(r.pending){
        const p=r.pending
        if(p.kind==='together'){
          const ids=p.ids.slice(p.next)
          const history=r.lines.slice(0,p.start)
          job.what='独立作答中';this.refresh()
          const results=await Promise.allSettled(ids.map(async id=>{
            const seat=r.seats.find(s=>s.id===id)!
            const result=await this.ask(seat,prompt(seat,history),job,false,false)
            parseDialogue(result.reply);return {seat,...result}
          }))
          job.abort.signal.throwIfAborted()
          const retry:string[]=[]
          results.forEach((item,index)=>{
            if(item.status==='fulfilled')this.writeReply(r,item.value.seat,item.value.reply,item.value.model)
            else retry.push(ids[index])
          })
          if(retry.length){p.next=0;p.ids=retry;throw new Error(retry.length+' 位伙伴未能回复。'+message((results.find(x=>x.status==='rejected') as PromiseRejectedResult).reason))}
          r.pending=undefined
        }else{
          const seat=r.seats.find(s=>s.id===p.ids[p.next])
          if(!seat)throw new Error('待发言伙伴已离开')
          const {reply,model}=await this.ask(seat,prompt(seat),job)
          const body=this.writeReply(r,seat,reply,model)
          acceptTurn(r,body.text,body.request)
        }
        job.stream='';job.name='';this.update(r)
        if(r.pending){await nap(420);job.abort.signal.throwIfAborted()}
      }
      this.finish(r,job)
    }catch(e){this.finish(r,job,e)}
  }
  async play(r:Room,auto:boolean,human?:Move,localOnce=false){
    const g=r.game!
    const job=this.begin(r,'推演中')
    g.auto=auto
    try{
      if(human){
        if(action(g)?.actor!==g.me||!g.me)throw new Error('尚未轮到你')
        move(g,human);this.update(r)
      }
      let turns=0
      let start=g.day
      while(!g.winner){
        const a=action(g)!
        if(a.actor===g.me)break
        if(turns>0&&(!auto||!r.continuous&&g.day!==start))break
        const p=player(g,a.actor)
        const hidden=night(g.phase)&&!(g.vision&&!g.me)
        job.what=hidden?'夜间行动中':phaseText[g.phase]
        job.name=hidden?'':p.seat.name;job.avatar=p.seat.avatar
        this.refresh()
        let choice:Move
        if(p.seat.manual||localOnce){
          await nap(a.speak?600:200);job.abort.signal.throwIfAborted();choice=botMove(g)
        }else{
          const {reply}=await this.ask(p.seat,gamePrompt(g),job,false,false,r)
          choice=parseMove(a,reply)
        }
        move(g,choice);turns++;this.update(r)
        if(!r.continuous&&turns>65)break
      }
      this.finish(r,job)
    }catch(e){this.finish(r,job,e)}
  }
  async simultaneous(r:Room,job:Job,actors:number[],act:(n:number)=>Promise<void>){
    job.name='';job.stream='';this.refresh()
    const results=await Promise.allSettled(actors.map(act))
    job.abort.signal.throwIfAborted()
    const failed=results.find(x=>x.status==='rejected')
    if(failed?.status==='rejected')throw failed.reason
  }
  vote(r:Room,pick:number){
    const g=r.party!
    if(g.type!=='under'||!g.me||!voting(g))return
    const round=g.round
    try{
      advance(g,{pick},g.me)
      this.update(r)
      if(!this.jobs.has(r.id)&&!g.result&&!voting(g)&&(r.continuous||round===g.round))this.safe(this.playParty(r,true))
    }catch(e){this.error(e)}
  }
  async playParty(r:Room,auto:boolean,human?:PartyMove){
    const g=r.party!
    const job=this.begin(r,'游戏进行中')
    try{
      const round=g.round
      if(human){
        if(!g.me||speaker(g)!==g.me)throw new Error('还没轮到你')
        advance(g,human)
        r.draft=''
        this.update(r)
      }
      let turns=0
      while(!g.result&&(r.continuous||g.round===round)){
        if(turns&&(!auto||!r.continuous&&turns>=50))break
        if(g.type==='under'&&voting(g)){
          job.what=partyPhases[g.phase]
          const actors=g.queue.filter(n=>n!==g.me)
          await this.simultaneous(r,job,actors,async n=>{
            const {reply}=await this.ask(person(g,n).seat,partyPrompt(g,n),job,false,false,r)
            job.abort.signal.throwIfAborted()
            advance(g,parseParty(g,reply,n),n)
            this.update(r)
          })
          if(voting(g))break // All outstanding ballots now belong to the player.
          turns++
          continue
        }
        if(speaker(g)===g.me)break
        const p=person(g,speaker(g))
        job.name=p.seat.name;job.avatar=p.seat.avatar;job.what=partyPhases[g.phase]
        this.refresh()
        const {reply}=await this.ask(p.seat,partyPrompt(g),job,false,false,r)
        job.abort.signal.throwIfAborted()
        advance(g,parseParty(g,reply));turns++;this.update(r)
        if(auto&&!voting(g)&&(r.continuous||g.round===round)&&!g.result){await nap(240);job.abort.signal.throwIfAborted()}
      }
      this.finish(r,job)
    }catch(e){this.finish(r,job,e)}
  }
  huntInput(r:Room,action:'say'|'vote'|'next'|'change'|'pass',value:string|number=''){
    const g=r.hunt!
    const before=g.phase
    try{
      if(action==='say')submitLine(g,g.me,String(value))
      if(action==='vote')huntVote(g,g.me,Number(value))
      if(action==='next')nextHunt(g)
      if(action==='change')changeTopic(g)
      if(action==='pass'&&before!=='debate')return
      r.draft='';this.update(r)
      if(this.jobs.has(r.id)||action==='next'||action==='change')return
      const needed=g.phase==='debate'||huntPending(g).some(n=>n!==g.me)
      if(needed&&(!this.errors.has(r.id)||before!==g.phase))this.safe(this.playHunt(r))
    }catch(e){this.error(e)}
  }
  async playHunt(r:Room){
    const g=r.hunt!,job=this.begin(r,huntPhases[g.phase])
    const signal=job.abort.signal
    const request=async(n:number)=>{
      const heard=huntRound(g).debate.length
      const {reply}=await this.ask(g.players[n-1],huntPrompt(g,n),job,false,false,r)
      signal.throwIfAborted()
      applyHuntReply(g,n,reply,heard);this.update(r)
    }
    try{
      while(!g.result&&g.phase!=='between'){
        signal.throwIfAborted()
        const phase=g.phase
        job.what=huntPhases[phase];this.refresh()
        if(phase==='debate'){
          // Leave space for interjections. Never switch a half-typed message into a ballot.
          await nap(nextSpeaker(g,()=>0)?1300:2800);signal.throwIfAborted()
          const n=nextSpeaker(g)
          if(n)await request(n)
          else if(r.draft?.trim())break
          else{r.draft='';startHuntVote(g);this.update(r)}
          continue
        }
        const actors=huntPending(g).filter(n=>n!==g.me)
        if(!actors.length)break
        await this.simultaneous(r,job,actors,request)
        if(g.phase===phase)break
      }
      this.finish(r,job)
    }catch(e){
      const reason=message(e)
      const known=reason.startsWith('已达到本局')||reason.startsWith('有临时会话')||reason.includes('选票')
      this.finish(r,job,new Error(known?reason:'有玩家未完成，请检查模型连接后继续'))
    }
  }
  mysteryInput(r:Room,action:'question'|'answer'|'vote'|'begin',value:string|number=''){
    const g=r.mystery!
    const phase=g.phase
    try{
      if(action==='question')askQuestion(g,String(value))
      else if(action==='begin')beginBallot(g)
      else{
        if(!myTurn(g))throw new Error('这一轮你已提交')
        if(action==='answer')replyToQuestion(g,g.me,String(value))
        else cast(g,g.me,Number(value))
      }
      r.draft=''
      this.update(r)
      if(phase!==g.phase&&!this.jobs.has(r.id)&&computerTurns(g).length)this.safe(this.playMystery(r))
    }catch(e){this.error(e)}
  }
  async playMystery(r:Room){
    const g=r.mystery!
    const job=this.begin(r,'匿名作答')
    try{
      while(computerTurns(g).length){
        const phase=g.phase
        job.what=phase==='vote'?'同时交票':'匿名作答'
        await this.simultaneous(r,job,computerTurns(g),async n=>{
          const seat=aiSeat(g,n)
          const prompt=mysteryPrompt(g,n)
          const {reply}=await this.ask(seat,prompt,job,false,false,r)
          job.abort.signal.throwIfAborted()
          submitAI(g,n,reply)
          this.update(r)
        })
        if(phase===g.phase)break
      }
      this.finish(r,job)
    }catch(e){
      const reason=message(e)
      const safe=reason.startsWith('已达到本局')||reason.startsWith('有临时会话')||reason.includes('回答中包含模型名')
      this.finish(r,job,new Error(safe?reason:'有匿名席位未完成，请检查连接或重试缺席者'))
    }
  }
  async export(r:Room){
    const lines=['# '+r.name,'',modes[r.mode]+' · '+dateText(Date.now()),'']
    if(r.hunt)lines.push(...huntJournal(r.hunt))
    else if(r.mystery)lines.push(...mysteryJournal(r.mystery))
    else if(r.party)for(const row of publicJournal(r.party))lines.push(row,'')
    else if(r.game) for(const event of visible(r.game)){
      lines.push('**'+(event.who?player(r.game,event.who).seat.name:event.label)+'**　'+event.text,'')
    }
    else for(const l of r.lines)lines.push('**'+l.name+'**　'+dateText(l.at)+' '+clock(l.at)+(l.day?'　第 '+l.day+' 天':'')+(l.label?'　'+l.label:''),'',...(l.quote?['> '+l.quote.name+'　'+l.quote.text.replaceAll('\n','\n> '),'']:[]),l.text,'')
    if(await rpc<boolean>('export',{name:short(r.name,60),text:lines.join('\n')}))this.notify('已导出')
  }
  async close(){
    this.jobs.forEach(j=>{if(j.canStop)j.abort.abort()})
    await rpc('flushed',{ok:await this.flush()})
  }
  async flush(){
    for(const key of [...this.drafts.keys()]){
      const r=this.rooms.get(key)
      if(r)this.update(r,false)
    }
    await Promise.allSettled([...this.saves])
    if(this.unsaved.size){
      for(const [key,value] of this.unsaved)this.persist(key,value)
      await Promise.allSettled([...this.saves])
    }
    return this.unsaved.size===0&&!this.drafts.size&&!this.saves.size
  }
}
export const desk=new Desk()
window.addEventListener('desk-closing',()=>{void desk.close()})
