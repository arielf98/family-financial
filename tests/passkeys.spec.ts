import {test, expect, type Page} from '@playwright/test'
import {runtime} from './runtime'
async function authenticator(page:Page){
 const cdp=await page.context().newCDPSession(page)
 await cdp.send('WebAuthn.enable')
 const {authenticatorId}=await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}})
 return {cdp,authenticatorId}
}
test('local passkey enrollment, replay, logout and discoverable login',async ({page})=>{
 const {mf,code,db}=await runtime(18787)
 try{
 const {cdp,authenticatorId}=await authenticator(page)
 await page.goto('/')
 await page.getByRole('button',{name:'Gunakan undangan'}).click()
 await page.getByLabel('Kode undangan').fill(code)
 const verify=page.waitForResponse(r=>r.url().endsWith('/auth/verify')&&r.request().method()==='POST')
 await page.getByRole('button',{name:'Daftarkan passkey'}).click()
 const answer=await verify
 expect(answer.status()).toBe(200)
 const token=(await answer.json()).data.token
 const headers={Origin:'http://localhost:5173',Authorization:'Bearer '+token}
 const replay=await page.request.post(answer.url(),{headers,data:answer.request().postDataJSON()})
 expect(replay.status()).toBe(401)
 await expect(page.getByText('Keluarga Nusa').first()).toBeVisible()
 expect(await db.prepare('SELECT count(*) n FROM categories').first('n')).toBeGreaterThan(45)
 await page.getByRole('button',{name:'Keluar',exact:true}).first().click()
 await expect(page.getByRole('button',{name:'Masuk dengan passkey'})).toBeVisible()
 expect((await page.request.get(new URL('session',answer.url()).href,{headers})).status()).toBe(401)
 await cdp.send('WebAuthn.setUserVerified',{authenticatorId,isUserVerified:false})
 await page.getByRole('button',{name:'Masuk dengan passkey'}).click()
 await expect(page.getByRole('alert')).toBeVisible({timeout:8000})
 await cdp.send('WebAuthn.setUserVerified',{authenticatorId,isUserVerified:true})
 await page.getByRole('button',{name:'Masuk dengan passkey'}).click()
 await expect(page.getByText('Keluarga Nusa').first()).toBeVisible()
 }finally{await mf.dispose()}
})
