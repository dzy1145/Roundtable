import test from 'node:test'
import assert from 'node:assert/strict'
import {people,defaults} from '../ui/types.ts'
import {newMystery,askQuestion,beginBallot,cast,pending,myTurn,computerTurns,replyToQuestion,submitAI,mysteryPrompt,matchModels,mysteryJournal,distinctModels,scoreboard} from '../ui/mystery.ts'
import {humanSeat} from '../ui/identity.ts'
const rng=seed=>()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
const s=people.slice(0,3)
const make=(variant,size=5,seed=3)=>newMystery({variant,size,rounds:3},s,defaults,humanSeat(s,rng(seed)),rng(seed+1000))
test('随机身份不占模型席位，匿名身份局不向模型暴露用户、票型和别人的未交卷回答',()=>{
  const names=new Set()
  for(let j=0;j<250;j++){
    let g=make(j%2?'human':'robot',4+j%9,j*9991)
    const me=g.players[g.me-1]
    assert.ok(me.manual&&me.name&&me.job&&me.bio&&!me.source)
    assert.ok(g.variant==='human'?g.target===g.me:g.target!==g.me)
    assert.equal(new Set(g.players.map(p=>p.name)).size,g.players.length)
    names.add(me.name)
    askQuestion(g,'哪家店最好吃？')
    assert.throws(()=>mysteryPrompt(g,g.me))
    assert.equal(computerTurns(g).length,g.players.length-1)
    replyToQuestion(g,g.me,'这条不应提前公开')
    assert.ok(!myTurn(g))
    assert.throws(()=>replyToQuestion(g,g.me,'重复'))
    assert.ok(!mysteryJournal(g).join('').includes('这条不应提前公开'))
    g=structuredClone(g)
    for(const n of computerTurns(g).reverse()){
      const text=mysteryPrompt(g,n)
      assert.ok(!text.includes('这条不应提前公开')&&!text.includes('用户')&&!text.includes('human'))
      assert.ok(!text.includes('林简')&&!text.includes('DeepSeek'))
      submitAI(g,n,'楼下那家 '+n)
    }
    assert.equal(g.phase,'decide')
    assert.ok(mysteryJournal(g).join('').includes('这条不应提前公开'))
    askQuestion(g,'哪一道？')
    for(const n of computerTurns(g)){
      assert.ok(mysteryPrompt(g,n).includes('这条不应提前公开'))
      submitAI(g,n,'拌面')
    }
    replyToQuestion(g,g.me,'炸酱面')
    beginBallot(g)
    assert.throws(()=>cast(g,g.me,g.me))
    const judge=computerTurns(g)[0],prior=mysteryPrompt(g,judge)
    cast(g,g.me,g.me===1?2:1)
    assert.equal(mysteryPrompt(g,judge),prior)
    assert.ok(!mysteryJournal(g).join('').includes(' → '))
    for(const n of computerTurns(g).reverse())submitAI(g,n,n===1?'2':'1')
    assert.equal(g.phase,'done')
    assert.ok(mysteryJournal(g).join('').includes(' → '))
  }
  assert.ok(names.size>12)
})
test('盲测相同提示、重载续问、屏蔽模型自报名字，交卷前不揭示配对',()=>{
  assert.equal(distinctModels([...s,{...s[0],effort:'max'}],defaults).length,3)
  assert.throws(()=>newMystery({variant:'blind'},[s[0]],defaults,humanSeat(s)))
  const g=make('blind')
  askQuestion(g,'说一句好玩的')
  assert.equal(myTurn(g),false)
  const first=mysteryPrompt(g,1)
  assert.equal(first,mysteryPrompt(g,2))
  assert.throws(()=>submitAI(g,1,'我是 DeepSeek'))
  assert.deepEqual(computerTurns(g),[1,2,3])
  submitAI(g,3,'内容三')
  assert.deepEqual(computerTurns(g),[1,2])
  assert.ok(!mysteryJournal(g).join('').includes('内容三'))
  submitAI(g,2,'内容二');submitAI(g,1,'内容一')
  askQuestion(g,'再来一句')
  const copy=JSON.parse(JSON.stringify(g))
  for(const n of computerTurns(copy)){
    const prompt=mysteryPrompt(copy,n)
    assert.equal(prompt.includes('内容三'),n===3)
    submitAI(copy,n,'第'+n+'个')
  }
  assert.deepEqual(copy.order,g.order)
  assert.ok(!mysteryJournal(copy).join('').includes(g.labels[0]))
  assert.throws(()=>matchModels(copy,{1:1,2:1,3:2}))
  matchModels(copy,{1:g.order[0],2:g.order[1],3:g.order[2]})
  assert.equal(copy.result,'猜中 3 / 3 个模型')
  assert.ok(mysteryJournal(copy).join('').includes(g.labels[0]))
})
test('一起竞猜按题同步投票、累计得分、角色自己发言',()=>{
  const g=make('contest')
  for(let i=0;i<3;i++){
    askQuestion(g,'题目'+i)
    assert.deepEqual(computerTurns(g),[1])
    submitAI(g,1,'回答'+i)
    assert.ok(myTurn(g))
    assert.equal(pending(g).length,4)
    const right=g.order[i]
    for(const n of computerTurns(g))submitAI(g,n,String(right%3+1))
    assert.equal(g.phase,'vote')
    assert.equal(scoreboard(g)[0].points,i)
    cast(g,g.me,right)
    assert.equal(scoreboard(g)[0].points,i+1)
    assert.equal(g.phase,i===2?'done':'score')
  }
  assert.ok(g.result.includes(g.players[g.me-1].name))
  assert.throws(()=>askQuestion(g,'不能再问'))
})
