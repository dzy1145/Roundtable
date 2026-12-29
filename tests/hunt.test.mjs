import test from 'node:test'
import assert from 'node:assert/strict'
import {people} from '../ui/types.ts'
import {humanSeat} from '../ui/identity.ts'
import {newHunt,nextHunt,huntVote,targets,living,submitLine,nextSpeaker,applyHuntReply,startHuntVote,
  huntPending,huntRound,huntPrompt,huntJournal,changeTopic} from '../ui/hunt.ts'

const random=seed=>()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
function make(size,seed=45){
  const rng=random(seed),s=people.slice(0,1)
  return newHunt(size,s,humanSeat(s,rng),rng)
}
function discuss(g,rng){
  let turns=0
  for(let n=nextSpeaker(g,rng);n;n=nextSpeaker(g,rng)){
    assert.notEqual(n,g.me)
    assert.ok(living(g).includes(n))
    applyHuntReply(g,n,'刚才谁在跟风',huntRound(g).debate.length)
    assert.ok(++turns<=4)
  }
  startHuntVote(g)
}
function open(g,rng=random(90)){
  for(const n of huntPending(g))submitLine(g,n,'开场 '+n)
  discuss(g,rng)
}
test('3–12 人，随机座号，真人能一直藏到最后两人，每轮只淘汰一人',()=>{
  for(let size=3;size<=12;size++)for(let i=0;i<15;i++){
    let g=make(size,size*11549+i*92319)
    const removed=[]
    assert.equal(new Set(g.players.map(p=>p.avatar)).size,size)
    assert.equal(g.players.filter(p=>p.manual).length,1)
    assert.ok(g.players[g.me-1].manual)
    for(let round=1;round<=size-2;round++){
      open(g)
      assert.equal(g.phase,'vote')
      const victim=living(g).find(n=>n!==g.me)
      const stale=huntPending(g).find(n=>n!==g.me)
      const before=huntPrompt(g,stale)
      huntVote(g,g.me,victim)
      assert.equal(huntPrompt(g,stale),before)
      assert.ok(!huntJournal(g).at(-1).includes(' → '))
      assert.throws(()=>huntVote(g,g.me,victim))
      g=JSON.parse(JSON.stringify(g))
      for(const n of huntPending(g).reverse()){
        assert.ok(removed.every(x=>!targets(g,n).includes(x)))
        assert.equal(g.phase,'vote')
        huntVote(g,n,n===victim?g.me:victim)
      }
      assert.equal(huntRound(g).out,victim)
      assert.equal(living(g).length,size-round)
      removed.push(victim)
      assert.throws(()=>submitLine(g,victim,'抢话'))
      if(round<size-2){
        assert.equal(g.phase,'between')
        nextHunt(g)
        assert.ok(removed.every(n=>!huntPending(g).includes(n)))
        const n=huntPending(g).find(n=>n!==g.me)
        assert.ok(huntPrompt(g,n).includes('投票'))
      }
    }
    assert.equal(g.phase,'done')
    assert.ok(g.result.includes('赢了'))
    assert.equal(new Set(g.rounds.map(r=>r.topic)).size,size-2)
    assert.throws(()=>nextHunt(g))
  }
})
test('真人被投走立即结束，包括 3 人局。禁止自投、重复写票或 AI 代答',()=>{
  for(let size=3;size<=12;size++){
    const g=make(size)
    assert.throws(()=>applyHuntReply(g,g.me,'代答'))
    open(g)
    assert.throws(()=>huntVote(g,g.me,g.me))
    for(const n of huntPending(g).filter(n=>n!==g.me))applyHuntReply(g,n,g.me+' 号')
    assert.equal(g.phase,'vote')
    assert.equal(g.result,'')
    huntVote(g,g.me,targets(g,g.me)[0])
    assert.equal(g.result,'你被认出来了')
    assert.throws(()=>nextHunt(g))
  }
})
test('平票先辩解，非平票者加投，再平则只从并列者中抽签',()=>{
  let g=make(4)
  open(g)
  ;[2,1,1,2].forEach((v,i)=>huntVote(g,i+1,v))
  assert.equal(g.phase,'defense')
  assert.deepEqual(huntPending(g),[1,2])
  assert.throws(()=>submitLine(g,3,'不能抢话'))
  submitLine(g,2,'我不服')
  assert.ok(!huntJournal(g).join('').includes('我不服'))
  g=structuredClone(g)
  submitLine(g,1,'我也不服')
  assert.deepEqual(huntPending(g),[3,4])
  assert.throws(()=>huntVote(g,1,2))
  assert.throws(()=>huntVote(g,3,4))
  huntVote(g,3,1)
  assert.ok(!huntJournal(g).join('').includes('加投'))
  huntVote(g,4,2,()=>.99)
  assert.equal(huntRound(g).out,2)
  assert.ok(huntRound(g).draw)
  assert.ok(huntJournal(g).join('').includes('抽签出局'))
})
test('全员同票时全体重投，不会卡死在零人投票的阶段',()=>{
  for(let size=3;size<=12;size++){
    const g=make(size)
    open(g)
    const loop=()=>huntPending(g).forEach(n=>huntVote(g,n,n%size+1))
    loop()
    assert.equal(huntPending(g).length,size)
    huntPending(g).forEach(n=>submitLine(g,n,'你看我干嘛'))
    assert.equal(huntPending(g).length,size)
    loop()
    assert.ok(huntRound(g).out&&huntRound(g).draw)
  }
})
test('点名会接话，生成中插话还有机会回应，讨论有限，给每个模型的公开记录无真人标记',()=>{
  const g=make(6)
  const original=huntRound(g).topic
  changeTopic(g)
  assert.notEqual(huntRound(g).topic,original)
  const others=huntPending(g).filter(n=>n!==g.me),n=others[0]
  const prior=huntPrompt(g,n)
  submitLine(g,g.me,'这句绝对不能提前泄漏')
  assert.equal(huntPrompt(g,n),prior)
  assert.throws(()=>changeTopic(g))
  assert.throws(()=>huntPrompt(g,g.me))
  others.forEach(i=>submitLine(g,i,'说了句'+i))
  assert.throws(()=>startHuntVote(g))
  submitLine(g,g.me,'@'+g.players[n-1].name+' 你刚才是不是说反了')
  assert.equal(nextSpeaker(g),n)
  const prompt=huntPrompt(g,n)
  assert.ok(prompt.includes('是不是说反了'))
  assert.ok(!/human|manual|用户|DeepSeek|待提交|· 你|林简/.test(prompt))
  applyHuntReply(g,n,'没说反',1)
  applyHuntReply(g,others[1],'真有意思',2)
  submitLine(g,g.me,'你俩商量好的吧')
  applyHuntReply(g,others[2],'你说谁呢',3)
  const final=nextSpeaker(g)
  assert.ok(final&&final!==g.me)
  applyHuntReply(g,final,'我可没商量',5)
  assert.equal(nextSpeaker(g),0)
  startHuntVote(g)
  assert.equal(g.phase,'vote')
})
