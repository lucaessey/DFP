import './seed-producer.mjs';
import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {newGame,command} from '../src/simulation.js';
import {encode} from '../src/storage.js';
const url='http://127.0.0.1:4188',out='artifacts/people-manual';mkdirSync(out,{recursive:true});
const database='http://127.0.0.1:9000/peopleComments',ns='demo-dfp-comments-default-rtdb';
const browser=await chromium.launch({channel:'msedge',headless:true}),contexts=[],checks=[],errors=[];let current;
const pass=name=>{checks.push(name);console.log('PASS',name);};
const seed=newGame();seed.money=1000;for(const type of ['basement','computer','email'])command(seed,{type});
const saved=encode(seed),balance=seed.money;
async function admin(path='',options={}){const r=await fetch(`${database}${path?'/'+path:''}.json?ns=${ns}`,{headers:{authorization:'Bearer owner','content-type':'application/json'},...options});assert.ok(r.ok);return r.json();}
async function open(viewport={width:390,height:844}){
  const c=await browser.newContext({viewport,hasTouch:true});contexts.push(c);
  await c.addInitScript(data=>{if(window!==window.top||sessionStorage.getItem('manual-seed'))return;localStorage.setItem('dfp.save',data);localStorage.setItem('dfp.producer.email','legacy@example.test');localStorage.setItem('dfp.peopleComments.draft','old private draft');sessionStorage.setItem('manual-seed','1');},saved);
  const page=await c.newPage();current=page;page.on('pageerror',e=>errors.push(e.message));await page.goto(url);await page.locator('#game').waitFor();return page;
}
const tap=(p,a)=>p.locator(`[data-people="${a}"]`).tap();
async function computer(p){await p.locator('[data-tab="elevator"]').tap();await p.locator('[data-action="basement-visit"]').tap();await p.locator('#lounge-computer').tap();}
async function people(p){await p.locator('[data-computer="email"]').tap();await p.locator('[data-computer="people"]').tap();}
async function form(p,text,rating,audience){await p.locator('#comment-text').fill(text);await p.locator('#comment-rating').selectOption(String(rating));await p.locator('#comment-audience').selectOption(audience);if(audience==='producer')await p.locator('[name="acknowledged"]').check();}
async function send(p){await p.locator('#people-form [type="submit"]').tap();await p.locator('.people-receipt').waitFor();}
async function ownerSession(){
  const p=await open();await computer(p);await p.locator('[data-computer="producer-signin"]').tap();assert.equal(await p.locator('#producer-email').inputValue(),'');await p.locator('#producer-email').fill('producer@example.test');await tap(p,'send-link');await p.getByText(/Firebase accepted the email request/).waitFor();
  const data=await (await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-dfp-comments/oobCodes')).json();
  const mail=data.oobCodes.filter(x=>x.email==='producer@example.test').at(-1),link=new URL(url);link.search=new URL(mail.oobLink).search;
  await p.goto(link.href);await p.locator('#producer-email').fill('producer@example.test');await tap(p,'complete-link');await p.getByText(/Producer verified/).waitFor();await p.locator('#producer-link-close').tap();await computer(p);await p.locator('[data-computer="producer"]').tap();return p;
}
try{
  await admin('',{method:'DELETE'}); // Disposable emulator fixtures only.
  const a=await open();
  assert.deepEqual(await a.evaluate(()=>['dfp.producer.email','dfp.peopleComments.draft'].map(k=>localStorage.getItem(k))),[null,null]);
  await computer(a);await people(a);assert.equal(await a.locator('.people-service-notice').count(),0);
  await tap(a,'add');await form(a,'Unsent private note',5,'producer');
  assert.equal(await a.evaluate(()=>localStorage.getItem('dfp.peopleComments.draft')),null);
  await a.getByRole('button',{name:'Cancel',exact:true}).tap();await tap(a,'add');assert.equal(await a.locator('#comment-text').inputValue(),'');
  pass('Old browser entries and cancelled private drafts are cleared');
  await form(a,'The game is slow and needs more tables.',1,'everyone');assert.match(await a.locator('.people-privacy').textContent(),/private until the producer approves/);await send(a);assert.equal(await a.locator('.people-receipt h2').textContent(),'Awaiting Review');
  const b=await open();await computer(b);await people(b);await b.locator('.people-empty').waitFor();
  pass('Everyone submission works without a backend and is invisible in another session before approval');
  await b.locator('#people-audience').selectOption('producer');await tap(b,'add-private');await form(b,'Private note: please add a plant.',4,'producer');assert.match(await b.locator('.people-privacy').textContent(),/Only the game’s producer/);await send(b);assert.equal(await b.locator('.people-receipt h2').textContent(),'Sent to Producer');
  await tap(a,'back');await a.locator('.people-empty').waitFor();pass('Producer receipt is confirmed while the private text stays out of ordinary feeds');
  const owner=await ownerSession();await owner.getByText('Private note: please add a plant.',{exact:true}).waitFor();await tap(owner,'read');await owner.getByText('Private · Producer · Read',{exact:true}).waitFor();
  await owner.reload();await computer(owner);await owner.locator('[data-computer="producer"]').tap();await owner.getByText('Private note: please add a plant.',{exact:true}).waitFor();pass('Verified owner session restores after reload and can read/mark private feedback');
  await owner.locator('#people-audience').selectOption('pending');await owner.locator('#people-stars').selectOption('1');await owner.getByText('The game is slow and needs more tables.',{exact:true}).waitFor();await owner.screenshot({path:`${out}/approval-phone.png`});await tap(owner,'approve');await owner.locator('.people-empty').waitFor();
  await tap(a,'refresh');await a.getByText('The game is slow and needs more tables.',{exact:true}).waitFor();await a.locator('#people-stars').selectOption('5');await a.locator('.people-empty').waitFor();await a.locator('#people-stars').selectOption('1');await a.getByText('The game is slow and needs more tables.',{exact:true}).waitFor();pass('Producer approval publishes into another browser and exact-star filters work');
  await tap(a,'report');await a.getByText('Report sent to the producer for review.',{exact:true}).waitFor();assert.equal(await a.locator('.people-comment').count(),1);
  await owner.locator('#people-audience').selectOption('everyone');await owner.getByText(/Reported/, {exact:false}).waitFor();await tap(owner,'hide');await owner.locator('.people-empty').waitFor();await tap(a,'refresh');await a.locator('.people-empty').waitFor();pass('Reporting flags the owner inbox; only the owner hides the published comment');
  const c=await open();await computer(c);await people(c);await tap(c,'add');await form(c,'This comment will be declined.',2,'everyone');await send(c);
  await owner.locator('#people-audience').selectOption('pending');await owner.locator('#people-stars').selectOption('2');await owner.getByText('This comment will be declined.',{exact:true}).waitFor();await tap(owner,'reject');await owner.locator('.people-empty').waitFor();await tap(a,'refresh');await a.locator('.people-empty').waitFor();pass('Rejecting a pending comment never publishes it');
  const retry=await open();await computer(retry);await people(retry);await tap(retry,'add');await form(retry,'Retry test preserves one comment.',3,'everyone');let committed=false,blockedReceipt=false,patches=0;
  await retry.route('**/peopleComments.json?**',async route=>{if(route.request().method()==='PATCH'&&!committed){patches++;await route.fetch();committed=true;return route.abort('failed');}return route.continue();});
  await retry.route('**/peopleComments/receipts/**',route=>{if(committed&&!blockedReceipt){blockedReceipt=true;return route.abort('failed');}return route.continue();});
  await retry.locator('#people-form [type="submit"]').tap();await retry.getByText(/Connection failed/).waitFor();assert.equal(await retry.locator('#comment-text').inputValue(),'Retry test preserves one comment.');assert.ok(await retry.locator('#people-form [type="submit"]').isEnabled());
  assert.equal(await retry.evaluate(()=>localStorage.getItem('dfp.peopleComments.draft')),null);assert.equal(await retry.locator('#comment-text').inputValue(),'Retry test preserves one comment.');await send(retry);assert.equal(await retry.locator('.people-receipt h2').textContent(),'Awaiting Review');
  const records=Object.values(await admin('internal/records'));assert.equal(records.filter(r=>r.text==='Retry test preserves one comment.').length,1);assert.equal(patches,1);pass('Lost write confirmation retains the draft; in-memory retry confirms the same record without another charge or submission');
  const failure=await open();await failure.route('**/identitytoolkit.googleapis.com/**',r=>r.abort());await computer(failure);await people(failure);await tap(failure,'add');await form(failure,'This draft must survive sign-in trouble.',5,'everyone');await failure.locator('#people-form [type="submit"]').tap();await failure.getByText(/Player sign-in failed/).waitFor();assert.ok(await failure.locator('#people-form [type="submit"]').isEnabled());assert.equal(await failure.locator('#comment-text').inputValue(),'This draft must survive sign-in trouble.');pass('Anonymous sign-in failures keep the draft and restore usable controls');
  const fixtures={};for(let n=0;n<45;n++){const id=(n+100).toString(16).padStart(48,'0'),key=`${Date.now()+n}_${id}`,row={id,text:`Approved fixture ${n}`,rating:n%5+1,createdAt:Date.now()+n};fixtures[`public/all/${key}`]=row;fixtures[`public/${row.rating}/${key}`]=row;}
  await admin('',{method:'PATCH',body:JSON.stringify(fixtures)});await a.locator('#people-stars').selectOption('all');await a.locator('.people-comment').nth(19).waitFor();assert.equal(await a.locator('.people-comment').count(),20);await tap(a,'more');await a.locator('.people-comment').nth(39).waitFor();await tap(a,'more');await a.locator('.people-comment').nth(44).waitFor();assert.equal(await a.locator('.people-comment').count(),45);
  assert.equal(new Set(await a.locator('.people-text').allTextContents()).size,45);await a.screenshot({path:`${out}/comments-phone.png`});await a.setViewportSize({width:844,height:390});assert.equal(await a.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await a.screenshot({path:`${out}/comments-landscape.png`});pass('Bounded pagination returns 20/20/5 distinct rows and controls fit portrait and landscape');
  await tap(a,'add');await form(a,'Offline draft is still here.',5,'producer');await a.context().setOffline(true);await a.getByText(/You’re offline/).waitFor();assert.ok(await a.locator('#people-form [type="submit"]').isDisabled());await a.evaluate(()=>navigator.serviceWorker.ready);await a.reload();await a.locator('#game').waitFor();await computer(a);await people(a);await tap(a,'add');assert.equal(await a.locator('#comment-text').inputValue(),'');assert.equal(await a.evaluate(()=>localStorage.getItem('dfp.peopleComments.draft')),null);assert.equal(await a.evaluate(()=>JSON.parse(JSON.parse(localStorage.getItem('dfp.save')).data).money),balance);await a.context().setOffline(false);pass('Offline gameplay reload clears the draft and preserves the purchased computer, basement and saved balance');
  await owner.locator('#people-audience').selectOption('producer');await owner.locator('#people-stars').selectOption('all');await owner.getByText('Private note: please add a plant.',{exact:true}).waitFor();await owner.context().setOffline(true);await owner.getByText('Producer Sign-in',{exact:true}).last().waitFor();assert.equal(await owner.getByText('Private note: please add a plant.',{exact:true}).count(),0);await owner.context().setOffline(false);await owner.locator('[data-computer="desktop"]').tap();await owner.locator('[data-computer="producer"]').tap();await owner.getByText('Private note: please add a plant.',{exact:true}).waitFor();await tap(owner,'signout');await owner.getByText(/Signed out/).waitFor();assert.equal(await owner.getByText('Private note: please add a plant.',{exact:true}).count(),0);pass('Offline and sign-out clear private views and reconnect reauthorizes the owner');
  assert.deepEqual(errors,[]);writeFileSync(`${out}/report.json`,JSON.stringify({checks,errors},null,2));console.log(`${checks.length} browser checks passed.`);
}catch(e){await current?.screenshot({path:`${out}/failure.png`}).catch(()=>{});throw e;}finally{await Promise.all(contexts.map(c=>c.close()));await browser.close();}
