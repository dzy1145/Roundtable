import test from 'node:test'
import assert from 'node:assert/strict'
import {action,move,newGame,botMove,parseMove,gamePrompt,player,reveal,record,visible,outcome} from '../ui/wolf.ts'
import {people} from '../ui/types.ts'
function seeded(seed){return ()=>((seed=(seed*1664525+1013904223)>>>0)/2**32)}
const me={...people[0],name:'我'}
test('800 局双规格完整推进，无卡死，无身份串席',()=>{
  const seen=new Set()
  const wins=new Set()
  for(const size of [6,9])for(let run=0;run<400;run++){
    const rand=seeded(run+98)
    let g=newGame(size,[people[1]],run%2?me:null,rand)
    assert.equal(new Set(g.players.map(p=>p.seat.id)).size,size)
    assert.equal(new Set(g.players.map(p=>p.seat.name)).size,size)
    let ticks=0
    while(!g.winner){
      assert.ok(++ticks<600)
      const a=action(g)
      assert.ok(a)
      const actor=player(g,a.actor)
      assert.ok(actor.alive||['pass','shoot','last'].includes(g.phase))
      assert(!visible(g).some(e=>e.to&&!e.to.includes(g.me)))
      const log=record(g,a.actor)
      assert.ok(log.every(e=>!e.to||e.to.includes(a.actor)))
      assert.equal(log.filter(e=>e.label==='身份').length,1)
      if(g.me&&!g.vision&&player(g,g.me).role!=='狼人')assert.equal(g.players.filter(p=>reveal(g,p.n)).length,1)
      if(g.phase==='attack')assert.ok(a.options.every(o=>player(g,o.n).role!=='狼人'))
      if(g.phase==='save'&&g.day>1)assert.notEqual(a.actor,g.victim)
      if(a.phase==='poison')assert(!g.saved&&g.toxin)
      if(g.phase==='shoot')assert.notEqual(actor.dead,'中毒')
      if(g.phase==='inspect'&&run<20)assert(!gamePrompt(g).includes('狼队选择'))
      if(g.phase==='talk'&&actor.role==='平民'&&run<30)assert(!gamePrompt(g).includes('狼队为'))
      seen.add(g.phase)
      const input=botMove(g,rand)
      move(g,input,rand)
      if(ticks===12)g=JSON.parse(JSON.stringify(g))
    }
    wins.add(g.winner)
    assert.equal(action(g),null)
    assert.equal(visible(g).length,g.logs.length)
    if(g.winner!=='平局')assert.equal(g.winner,outcome(g))
  }
  assert.ok(wins.has('好人阵营获胜')&&wins.has('狼人阵营获胜'))
  for(const k of ['attack','inspect','save','poison','run','campaign','withdraw','elect','sheriffPK','reelect','direction','talk','vote','defend','revote','last','shoot','pass'])assert.ok(seen.has(k),'missing '+k)
})
test('非法投票不推进，不把模型自由文本当作行动',()=>{
  const g=newGame(6,people,me,()=>.42)
  const p=action(g),saved=JSON.stringify(g)
  assert.throws(()=>move(g,{pick:p.actor}))
  assert.throws(()=>parseMove(p,'9号和1号都可能有问题'))
  assert.throws(()=>parseMove(p,'99号'))
  assert.deepEqual(parseMove(p,'我选择 '+p.options[0].n+' 号。'),{pick:p.options[0].n})
  assert.equal(JSON.stringify(g),saved)
})
test('九人局警长权重与猎人中毒',()=>{
 const g=newGame(9,people,me,seeded(12))
 const hunter=g.players.find(x=>x.role==='猎人')
 g.day=2;g.phase='poison';g.victim=0;g.queue=[g.players.find(x=>x.role==='女巫').n]
 move(g,{pick:hunter.n})
 assert.equal(hunter.alive,false)
 assert.equal(g.phase,'talk')
 const others=g.players.filter(x=>x.alive&&x.role==='平民').map(x=>x.n)
 const voters=g.players.filter(x=>x.alive&&x.role==='狼人').map(x=>x.n)
 g.mayor=voters[0];g.phase='vote';g.queue=voters.slice(0,2)
 move(g,{pick:others[0]});move(g,{pick:others[1]})
 assert.equal(player(g,others[0]).alive,false)
 assert.equal(player(g,others[1]).alive,true)
})
test('女巫身份外不可见夜间目标，投票结果同时公布',()=>{
 const g=newGame(6,people,null,seeded(1))
 move(g,{pick:action(g).options[0].n})
 const plain=g.players.find(x=>x.role==='平民')
 assert.ok(!record(g,plain.n).some(e=>e.label==='狼队'))
 assert.ok(!visible(g).some(e=>e.to))
 g.vision=true
 assert.ok(visible(g).some(e=>e.to))
})
