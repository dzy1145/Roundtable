import test from 'node:test'
import assert from 'node:assert/strict'
import {people} from '../ui/types.ts'
import {upgradeIdentity} from '../ui/identity.ts'
import {newUnder,newSoup,advance,partyPrompt,speaker,card} from '../ui/party.ts'
import {gamePrompt,newGame,player,botMove} from '../ui/wolf.ts'
import {voice} from '../ui/voice.ts'

test('旧房升级只补一次人物，角色和已投的票不动',()=>{
  const seats=people.slice(0,2)
  const g=newUnder({size:4,watch:false,blank:false},seats,{...people[5],name:'我'},()=>.7)
  for(let i=0;i<4;i++)advance(g,{text:'描述'+i})
  advance(g,{pick:g.me===1?2:1},g.me)
  const state=structuredClone(g),r={user:'我',avatar:11,seats,party:g,lines:[{from:'user',name:'我',text:'原话'}]}
  assert.equal(upgradeIdentity(r),true)
  assert.equal(upgradeIdentity(r),false)
  assert.equal(r.user,g.players[g.me-1].seat.name)
  assert.notEqual(r.user,'我')
  assert.equal(r.lines[0].text,'原话')
  assert.equal(r.lines[0].name,r.user)
  assert.equal(card(g,g.me),card(state,g.me))
  assert.deepEqual(g.votes,state.votes)
  assert.deepEqual(g.queue,state.queue)
})
test('角色各有口吻，卧底记住公开票和先前发言，未开票不提前看',()=>{
  const voices=people.map(p=>voice(p,1,['新的一天']))
  assert.ok(new Set(voices).size>=6)
  const g=newUnder({size:4,watch:true,blank:false},people.slice(0,4),people[5])
  for(let i=0;i<4;i++)advance(g,{text:'某个线索'+speaker(g)})
  for(const actor of [2,3,1,4])advance(g,{pick:actor===2||actor===3?1:2},actor)
  const text=partyPrompt(g)
  assert.ok(text.includes('你投了2号')&&text.includes('2号、3号投了你')&&text.includes('某个线索1'))
  assert.ok(text.includes('替自己解围'))
})
test('不同汤面判定影响下一问，提问者拿不到汤底',()=>{
  const opts={mode:'watch',host:people[0].id,topic:-1,custom:{title:'测试',face:'他怎么了？',answer:'不应泄漏的谜底',hints:[]}}
  const g=newSoup(opts,people.slice(0,3),people[3])
  advance(g,{text:'他刚吃过饭吗？'})
  advance(g,{text:'否'})
  assert.match(partyPrompt(g),/换个角度/)
  advance(g,{text:'他吃过面又喝过汤吗？'})
  advance(g,{text:'部分正确'})
  assert.match(partyPrompt(g),/单挑一件/)
  assert.ok(!partyPrompt(g).includes(opts.custom.answer))
})
test('狼人杀普通席只用桌上证据，本地玩家回应刚点自己的人',()=>{
  const g=newGame(6,people,null,()=>.45)
  const p=g.players.find(p=>p.role==='平民')
  const other=g.players.find(x=>x.n!==p.n)
  g.phase='talk';g.queue=[p.n]
  g.logs.push({who:other.n,text:'我想投'+p.n+'号',label:'白天发言',day:g.day})
  const line=botMove(g,()=>.12).text
  assert.ok(line.includes(other.n+'号'))
  const prompt=gamePrompt(g)
  assert.ok(prompt.includes('你没有夜间情报')&&prompt.includes('我想投'+p.n+'号')&&!prompt.includes('狼队为'))
  assert.ok(!line.includes('undefined'))
  assert.equal(player(g,p.n).role,'平民')
})
