import {test,expect,beforeEach,afterEach} from 'vitest'
import {randomUUID as uuid} from 'node:crypto'
import {runtime,origin,secret,hash} from './runtime'
import {jakartaDate,shift,type Dashboard,type Family,type Page,type History} from '../packages/shared/src'
const today=jakartaDate(new Date()),last=shift(today,-1)
const w=uuid(),owner=uuid(),member=uuid(),viewer=uuid(),other=uuid(),foreign=uuid(),a=uuid(),b=uuid(),food=uuid(),salary=uuid(),parent=uuid(),outside=uuid()
const tokens={[owner]:secret(),[member]:secret(),[viewer]:secret(),[foreign]:secret()}
let env:Awaited<ReturnType<typeof runtime>>
beforeEach(async()=>{
 env=await runtime(undefined,async db=>{
 await db.batch([
 db.prepare("INSERT INTO workspaces(id,name) VALUES(?,'Family'),(?,'Other')").bind(w,other),
 ...[[owner,w,'owner'],[member,w,'member'],[viewer,w,'viewer'],[foreign,other,'owner']].flatMap(([user,workspace,role])=>[
 db.prepare("INSERT INTO members(id,name,workspace,role) VALUES (?,'User',?,?)").bind(user,workspace,role),
 db.prepare("INSERT INTO sessions VALUES (?,?,unixepoch()+900,unixepoch())").bind(hash(tokens[user!]!),user)
 ]),
 ...[[a,w,owner,1000000],[b,w,owner,200000],[outside,other,foreign,1234]].map(([wallet,workspace,user,amount])=>db.prepare("INSERT INTO wallets(id,workspace,name,normalized,kind,color,icon,owner,included,opening,opened) VALUES(?,?,'wallet',?,'bank','blue','bank',?,1,?,?)").bind(wallet,workspace,wallet,user,amount,last)),
 ...[[parent,'expense',null],[food,'expense',parent],[salary,'income',null]].map(([id,kind,root])=>db.prepare("INSERT INTO categories(id,workspace,name,normalized,kind,color,icon,parent) VALUES(?,?,'category',?,?,'blue','cart',?)").bind(id,w,id,kind,root))
 ])
 })
})
afterEach(async()=>{await env?.mf.dispose()})
const tx='/transactions'
async function call(path:string,data?:unknown,actor:string=owner,key:string=uuid(),method=data?'POST':'GET'){
 const response=await env.mf.dispatchFetch('http://localhost/api/v1/workspaces/'+w+path,{method,headers:{Origin:origin,'Content-Type':'application/json',Authorization:'Bearer '+tokens[actor],'Idempotency-Key':key},body:JSON.stringify(data)})
 return {status:response.status,...await response.json() as {data:{id:string};error?:{code:string}}}
}
async function read<T>(path:string,data?:unknown):Promise<T>{
 const r=await call(path,data)
 expect(r.status,r.error?.code).toBe(200)
 return r.data as T
}
const dashboard=(day=today)=>read<Dashboard>('/dashboard?from='+day+'&to='+day)
async function balances(){
 const family=await read<Family>('/foundation')
 return [a,b].map(id=>family.wallets.find(wallet=>wallet.id===id)?.balance)
}
const transfer={kind:'transfer',day:today,amount:'300000',wallet:a,destination:b}
const expense={kind:'expense',day:today,amount:'100000',wallet:a,category:food}
const income={kind:'income',day:today,amount:'600000',wallet:b,category:salary}
async function post(payload:object,actor=owner){
 const r=await call(tx,payload,actor)
 expect(r.status,r.error?.code).toBe(201)
 return r.data.id
}
test('upgrade preserves each opening exactly once. Transfer changes neither total nor income nor expenses',async()=>{
 expect(await env.db.prepare('SELECT sum(opening) AS n FROM wallets').first('n')).toBe(0)
 expect(await balances()).toEqual(['1000000','200000'])
 const initial=await dashboard(last)
 expect(initial.periodEnd).toBe('1200000')
 expect(initial.summary.income).toBe('0')
 await post(transfer)
 expect(await balances()).toEqual(['700000','500000'])
 const result=await dashboard()
 expect(result.current).toBe('1200000')
 expect(result.summary).toEqual({flow:'0',income:'0',expenses:'0',savingsBps:null})
 expect((await call('/wallets/'+a+'/archive',{version:1})).error?.code).toBe('NON_ZERO')
})
test('fee, partial refund, category grouping and civil dates match the independent fixture',async()=>{
 const first=await post({...transfer,fee:'2500'})
 const original=await post(expense)
 const refund=await post({kind:'refund',related:original,wallet:a,amount:'20000',day:today})
 expect(await balances()).toEqual(['617500','500000'])
 const result=await dashboard()
 expect(result.summary).toEqual({income:'0',expenses:'82500',flow:'-82500',savingsBps:null})
 expect(result.spending).toEqual([{category:parent,amount:'80000'},{category:null,amount:'2500'}])
 expect((await dashboard(last)).periodEnd).toBe('1200000')
 expect((await call(tx+'/'+original+'/void',{version:1})).error?.code).toBe('HAS_REFUND')
 expect((await call(tx+'/'+refund+'/void',{version:1})).status).toBe(200)
 expect((await call(tx+'/'+first+'/void',{version:1})).status).toBe(200)
 expect(await balances()).toEqual(['900000','200000'])
 expect((await dashboard()).summary.expenses).toBe('100000')
})
test('atomic fee replacement, owner correction, stale writes, linked immutable history',async()=>{
 const record=await post({...transfer,fee:'5000'},member)
 const update={...transfer,wallet:b,destination:a,amount:'100000',version:1,fee:'100'}
 const changed=await call(tx+'/'+record,update,owner,uuid(),'PATCH')
 expect(changed.status).toBe(200)
 expect(await balances()).toEqual(['1100000','99900'])
 expect((await call(tx+'/'+record,update,owner,uuid(),'PATCH')).status).toBe(412)
 const history=await read<History>(tx+'/'+changed.data.id+'/history')
 expect(history.versions.map(x=>x.status)).toEqual(['posted','voided'])
 expect(history.versions[0]?.creator).toBe(member)
 const fee=(await dashboard()).recent.find(x=>x.kind==='fee')!
 expect((await call(tx+'/'+fee.id+'/void',{version:1})).status).toBe(409)
 expect((await call(tx+'/'+changed.data.id+'/void',{version:1})).status).toBe(200)
 expect(await balances()).toEqual(['1000000','200000'])
})
test('same key race is exactly-once, a different payload conflicts and intentional duplicates require confirmation',async()=>{
 const key=uuid(),both=await Promise.all([call(tx,income,owner,key),call(tx,income,owner,key)])
 expect(both.map(r=>r.status).sort()).toEqual([200,201])
 expect(both[0]?.data.id).toBe(both[1]?.data.id)
 expect((await call(tx,expense,owner,key)).error?.code).toBe('KEY_REUSED')
 expect((await call(tx,income)).error?.code).toBe('POSSIBLE_DUPLICATE')
 await post({...income,confirmDuplicate:true})
 expect(await balances()).toEqual(['1000000','1400000'])
})
test('concurrent refund claims cannot exceed an expense',async()=>{
 const related=await post(expense)
 const refund={related,amount:'60000',day:today,kind:'refund',wallet:a}
 const results=await Promise.all(['One','Two'].map(description=>call(tx,{...refund,description})))
 expect(results.map(r=>r.status).sort()).toEqual([201,409])
 expect((await call(tx,refund)).error?.code).toBe('REFUND_LIMIT')
 expect((await dashboard()).summary.expenses).toBe('40000')
})
test('lost authorizations, invalid IDs, dates and closed months fail safely',async()=>{
 const entry=await post(expense)
 expect((await call(tx+'/'+entry+'/void',{version:1},member)).status).toBe(403)
 expect((await call(tx,income,viewer)).status).toBe(403)
 expect((await call(tx+'/'+entry,undefined,foreign)).status).toBe(404)
 for(const extra of [{wallet:outside},{member:foreign},{day:shift(today,1)},{category:salary},{kind:'opening'},{amount:'0'}]){
 expect((await call(tx,{...expense,...extra})).status).toBe(422)
 }
 await env.db.prepare('INSERT INTO financial_periods VALUES(?,?,1)').bind(w,today.slice(0,7)).run()
 expect((await call(tx,income)).error?.code).toBe('PERIOD_CLOSED')
 expect((await call(tx+'/'+entry+'/void',{version:1})).error?.code).toBe('PERIOD_CLOSED')
 expect(await balances()).toEqual(['900000','200000'])
})
test('injected failure on the second row rolls back transfer, fee, revision and audit',async()=>{
 await env.db.prepare("CREATE TRIGGER stop_fee BEFORE INSERT ON transactions WHEN NEW.kind='fee' BEGIN SELECT RAISE(ABORT,'synthetic failure'); END").run()
 const key=uuid()
 expect((await call(tx,{...transfer,fee:'1'},owner,key)).status).toBeGreaterThanOrEqual(400)
 expect(await balances()).toEqual(['1000000','200000'])
 expect(await env.db.prepare('SELECT count(*) n FROM audit WHERE operation=?').bind(key).first('n')).toBe(0)
 expect(await env.db.prepare('SELECT revision FROM workspaces WHERE id=?').bind(w).first('revision')).toBe(0)
})
test('overdraft guard, cursor pagination and private literal search',async()=>{
 const big={...expense,amount:'1200000',merchant:'A%_B',tags:'kids'}
 expect((await call(tx,big)).error?.code).toBe('OVERDRAFT')
 await post({...big,confirmOverdraft:true,notes:'Check cash count'})
 await post(income)
 const filters={from:today,to:today,limit:1}
 const first=await read<Page>(tx+'/search',filters)
 const second=await read<Page>(tx+'/search',{...filters,cursor:first.next})
 expect(second.items[0]?.id).not.toBe(first.items[0]?.id)
 expect(second.next).toBeNull()
 const match=await read<Page>(tx+'/search',{...filters,q:'%_',tag:'kids',category:parent})
 expect(match.items[0]?.amount).toBe('1200000')
 expect((await dashboard()).summary.savingsBps).toBe('-10000')
})
test('draft, pending, rejected and voided never affect posted reports. Large sums stay exact',async()=>{
 for(const status of ['draft','pending_review','rejected','voided']){
 await env.db.prepare("INSERT INTO transactions(id,workspace,day,kind,category,amount,member,creator,created,wallet,status) VALUES(?,?,?,'income',?,1,?,?,1,?,?)").bind(uuid(),w,today,salary,member,member,b,status).run()
 }
 expect((await dashboard()).summary.income).toBe('0')
 await env.db.prepare(`WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n<9010)
 INSERT INTO transactions(id,workspace,day,kind,category,amount,member,creator,created,wallet)
 SELECT 'synthetic-'||n,?,?,'income',?,999999999999,?,?,1,? FROM seq`).bind(w,today,salary,owner,owner,b).run()
 const sum=9010n*999999999999n
 expect((await dashboard()).summary.income).toBe(String(sum))
 expect((await balances())[1]).toBe(String(sum+200000n))
})
