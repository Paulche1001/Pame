const { test } = require("node:test");
const assert = require("node:assert/strict");
const Mode = require("../backend/src/modes/quizpokerMode");
const { Hand, cents, decimal, pots, customQuestion } = require("../backend/src/quizpoker");
const bank = require("../backend/src/questions/quizpoker.json");
const question = { question: "Testfrage?", unit: "m", answer: "-0,2", hints: ["eins","zwei","drei"] };

function game(options = {}, count = 3) {
  const people = Array.from({ length: count }, (_,i) => ({ id: "p"+i, name: "Person "+i, playerToken: "private-"+i }));
  const m = new Mode({ emit() {} }, people);
  const host = m.host.id;
  const view = (id = host) => m.getState(id === host ? { role: "admin" } : { playerId: id });
  function act(id, action, data = {}) {
    const payload = { action, version: m.version, sessionId: m.sessionId, playerId: id, ...data };
    if (id === host) m.onAdminAction(payload);
    else m.onPlayerAction(null, payload);
    const s = view();
    assert.equal(s.seats.reduce((n,r) => n + r.balance,0) + (m.hand && !m.hand.paid ? s.pot : 0), s.seats.length * m.config.credit);
    assert.ok(s.seats.every(r => cents(r.balance)));
  }
  const admin = (action,data) => act(host, action, data);
  const mod = action => act(m.moderator(), action);
  function participate() {
    mod("publish");
    for (const row of m.hand.rows) act(row.id,"join");
    assert.equal(m.phase, "estimate");
  }
  function estimates() {
    participate();
    for (const row of m.hand.rows) act(row.id,"estimate",{ value: "-0,3" });
  }
  function finish() {
    let steps = 0;
    while (m.phase !== "results" && steps++ < 100) {
      if (m.phase === "betting") act(m.hand.turn, "check");
      else mod(m.phase);
    }
    assert.equal(m.phase,"results");
  }
  admin("start",{ config: { ...m.config, ...options } });
  return { m, host, view, admin, act, mod, participate, estimates, finish, people };
}

function hand(...balances) {
  const h = new Hand(balances.map((balance,i) => ({ id: String.fromCharCode(65+i), balance })), 0);
  h.nextDecision();
  for (const row of h.rows) h.decide(row.id, true);
  return h;
}

test("Quizpoker validates settings, money, decimal input and the question bank", () => {
  for (const value of [-1,0.01,Infinity,NaN,"2",null,Number.MAX_SAFE_INTEGER+1]) assert.equal(cents(value),false);
  for (const value of ["","1e4","3..5",Infinity,"2,1.3",{},true]) assert.equal(decimal(value),null);
  assert.equal(decimal("-00,25"),"-0.25");
  assert.equal(decimal(".10"),"0.1");
  for (const options of [{credit:0},{ante:10001},{count:1.2},{perAuthor:6},{credit:Number.MAX_SAFE_INTEGER}]) assert.equal(game(options).m.phase,"intro");
  assert.equal(new Set(bank.map(q => q.question)).size,bank.length);
  assert.ok(bank.length >= 10 && bank.every(customQuestion));
  assert.equal(new Set(bank.map(q => q.id)).size,bank.length);
});

test("Quizpoker displays the current solutions with German grouping and decimal separators", async () => {
  const { display } = await import("../frontend/src/lib/quizpoker.js");
  const german = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 20 });
  for (const q of bank) {
    const answer = decimal(q.answer);
    assert.equal(display(answer), german.format(answer), q.question);
  }
  assert.equal(display("43534.125"), "43.534,125");
  assert.equal(display("-1234567.89"), "-1.234.567,89");
});

test("Quizpoker only charges confirmed seats in order and includes sit-outs again next question", () => {
  for (const ante of [0,150]) {
    const {m,view,admin,act,finish} = game({participate:false,ante});
    const [a,b,c] = m.order.map(p=>p.id);
    assert.equal(view().pot,0);
    admin("publish");
    assert.equal(view(b).question.question,m.question.question);
    assert.equal(view().turn,a);
    const version=m.version;
    act(b,"join");
    admin("join");
    act(a,"estimate",{value:0});
    assert.equal(m.version,version);
    admin("pause"); act(a,"join"); admin("resume");
    assert.equal(view().turn,a);
    act(a,"join",{amount:1});
    assert.equal(view().pot,ante);
    act(a,"sitOut");
    act(b,"join",{version});
    assert.equal(view().turn,b);
    act(b,"sitOut");
    assert.equal(view().turn,c);
    assert.ok(view().seats[1].sittingOut);
    act(c,"join");
    assert.equal(view().pot,ante*2);
    assert.equal(m.phase,"estimate");
    act(b,"estimate",{value:5});
    assert.equal(view(b).ownGuess,null);
    for (const id of [a,c]) act(id,"estimate",{value:0});
    assert.equal(view().turn,a);
    act(a,"check");
    assert.equal(view().turn,c);
    finish();
    assert.equal(view().seats[1].balance,m.config.credit);
    assert.equal(view().seats[1].wins,0);
    admin("next"); admin("publish");
    assert.equal(view().turn,b);
    act(b,"join");
    assert.equal(view().pot,ante);
  }
});

test("Quizpoker consumes skipped questions, refunds lone all-ins and awards no wins", () => {
  const {m,view,admin,act} = game({credit:150,ante:150,count:2,participate:false},2);
  for (let i=1;i<=2;i++) {
    admin("publish");
    act(view().turn,i===1?"join":"sitOut");
    assert.equal(view().pot,i===1?150:0);
    act(view().turn,"sitOut");
    assert.equal(m.phase,"solution");
    assert.ok(view().skipped);
    assert.equal(view().question.answer,undefined);
    assert.equal(view().number,i);
    assert.equal(view().pot,0);
    assert.ok(view().seats.every(s=>s.balance===150));
    admin("solution");
    assert.equal(view().question.answer,decimal(m.question.answer));
    assert.deepEqual(view().pots,[]);
    assert.ok(view().seats.every(s=>s.balance===150 && !s.wins));
    admin("next");
  }
  assert.equal(m.phase,"end");
});

test("Quizpoker can skip an expired decision after the reconnect grace period", () => {
  const {m,view,admin,act,people} = game({participate:false});
  admin("publish");
  const id=view().turn;
  const remaining=people.filter(p=>p.id!==id);
  m.setPresence({playerIds:remaining.map(p=>p.id),hostConnected:true});
  admin("skip",{missing:id});
  assert.equal(view().turn,id);
  m.updatePlayers(remaining);
  assert.equal(view().missing.id,id);
  admin("skip",{missing:id});
  assert.equal(view().pot,0);
  act(view().turn,"join"); act(view().turn,"join");
  assert.equal(m.phase,"estimate");
});

test("Quizpoker checks, cent raises, repeated calls, stale turns and one raise per round", () => {
  const h = hand(10,10,10);
  assert.equal(h.beginRound(),"betting");
  assert.equal(h.play("B","bet",2),null);
  for (const target of [0,-1,0.5,11,"1",NaN]) assert.equal(h.play("A","bet",target),null);
  h.play("A","check"); h.play("B","bet",1); h.play("C","call");
  h.play("A","raise",2);
  assert.equal(h.play("B","raise",3),null);
  assert.equal(h.play("B","check"),null);
  h.play("B","call"); h.play("C","raise",3);
  assert.equal(h.play("A","raise",4),null);
  h.play("A","call");
  assert.equal(h.play("B","call"),"hint");
  assert.deepEqual(h.rows.map(r => r.balance),[7,7,7]);
  h.beginRound();
  assert.equal(h.actions("A").min,1);
  assert.equal(h.high,0);
});

test("Quizpoker unmatched excess, short all-in call, single actionable seat and early showdown", () => {
  const h = hand(30,10,5);
  h.beginRound(); h.play("A","bet",30); h.play("B","call");
  assert.deepEqual(h.actions("C"),{ call:5, min:null, max:5 });
  assert.equal(h.play("C","call"),"reveal");
  h.rows.forEach((r,i) => { r.guess = String(2-i); });
  h.settle("0"); h.settle("0");
  assert.deepEqual(h.rows.map(r=>r.balance),[20,10,15]);
  assert.equal(h.rows[0].returned,20);
  const lone = hand(90,10);
  lone.beginRound(); lone.play("A","check");
  assert.equal(lone.play("B","bet",10),"betting");
  assert.equal(lone.actions("A").min,null);
  assert.equal(lone.play("A","call"),"reveal");
});

test("Quizpoker multiple side pots, folded funds, exact decimal tie and odd cent by starting order", () => {
  const h = hand(1,3,7,7,7);
  h.beginRound();
  h.play("A","bet",1); h.play("B","raise",3); h.play("C","raise",7); h.play("D","call"); h.play("E","fold");
  assert.deepEqual(pots(h.rows).map(p=>p.amount),[4,6,8]);
  h.rows.forEach((r,i)=>{ r.guess=["-0.2","-0.3","-1","-2","-0.2"][i]; });
  h.settle("-0.2");
  assert.deepEqual(h.rows.map(r=>r.balance),[4,6,8,0,7]);
  const t = hand(5,5,5);
  t.beginRound(); t.play("A","bet",1); t.play("B","call"); t.play("C","call");
  t.beginRound(); t.play("A","bet",1); t.play("B","call"); t.play("C","fold");
  t.rows.forEach((r,i)=>{ r.guess=["0.1","0.3","0.2"][i]; });
  t.settle("0.2");
  assert.deepEqual(t.rows.map(r=>r.gain),[3,2,0]);
});

test("Quizpoker validates actors, locks estimates, hides future hints, rotates and settles zero pots", () => {
  const {m,view,admin,act,participate,estimates,finish} = game({ participate:false, ante:0, count:2 });
  assert.equal(view().seats.length,3);
  assert.equal(view("p1").question,null);
  assert.equal(view().question.answer,undefined);
  const first = m.hand.rows[0].id;
  act(first,"publish");
  assert.equal(m.phase,"prepare");
  participate();
  admin("estimate",{value:0});
  act(first,"estimate",{value:"-1,2"});
  act(first,"estimate",{value:7});
  assert.equal(view(first).ownGuess,"-1.2");
  assert.equal(view().ownGuess,null);
  assert.ok(view().seats.every(s=>s.guess===undefined));
  for (const p of m.order.slice(1)) act(p.id,"estimate",{value:0});
  assert.equal(m.hand.turn,first);
  for (let round=1;round<=4;round++) {
    assert.equal(view().roundNumber,round);
    assert.equal(view().question.hints.length,round-1);
    assert.equal(view().question.answer,undefined);
    const old = m.version;
    for (const p of m.order) act(p.id,"check");
    assert.equal(m.phase,round===4?"reveal":"hint");
    if (round<4) {
      admin("hint");
      act(first,"bet",{target:1,version:old});
      assert.equal(view().pot,0);
    }
  }
  admin("reveal");
  assert.equal(view().seats.filter(p => p.guess !== undefined).length,1);
  assert.equal(view().question.answer,undefined);
  finish();
  assert.ok(view().seats.some(s=>s.winner && s.gain===0));
  const q = view().question.question;
  admin("next");
  assert.notEqual(view().question.question,q);
  estimates();
  assert.equal(m.hand.turn,m.order[1].id);
  finish(); admin("next");
  assert.equal(m.phase,"end");
});

test("Quizpoker fold win keeps the winning estimate and deviation private, including after reconnect", () => {
  const {m,act,admin,view,estimates,finish} = game();
  estimates();
  const id = m.hand.turn;
  act(id,"bet",{target:51});
  while(m.phase==="betting") act(m.hand.turn,"fold");
  assert.equal(m.phase,"choice");
  act(id,"hide");
  finish();
  const winner = view("observer").seats.find(s=>s.id===id);
  assert.equal(winner.guess,undefined);
  assert.equal(winner.distance,undefined);
  assert.equal(winner.gain,400);
  assert.equal(winner.returned,51);
  assert.equal(view().pot,400);
  assert.equal(winner.balance,10300);
  assert.equal(view("observer").revealOrder.length,3);
  admin("solution");
  assert.equal(view(id).ownGuess,"-0.3");
  assert.equal(view(id).seats.find(s=>s.id===id).wins,1);
});

test("Quizpoker pause, next ante, short stacks, all-ins and ending with refunded open bets", () => {
  const {m,host,act,admin,view,estimates,finish} = game({credit:120,ante:100});
  assert.ok(view().seats.some(p=>p.id===host));
  estimates();
  const turn = m.hand.turn;
  admin("pause");
  act(turn,"bet",{target:1});
  act("p0","resume");
  assert.ok(view().paused);
  assert.equal(view().pot,400);
  admin("resume");
  admin("ante",{amount:155});
  assert.equal(view().config.ante,100);
  assert.equal(view("p1").nextAnte,155);
  act(turn,"fold");
  finish(); admin("next");
  assert.equal(view().config.ante,155);
  assert.equal(view().pot,0);
  estimates();
  assert.equal(m.hand.seat(turn).total,20);
  assert.equal(view().pot,480);
  assert.equal(m.phase,"reveal");
  admin("stop");
  assert.equal(m.phase,"end");
  assert.equal(view().seats.find(p=>p.id===turn).balance,20);
  assert.equal(view().pot,0);
  assert.equal(view().question,null);
});

test("Quizpoker last man standing and fixed mode end after all-in showdown exactly once", () => {
  for (const ending of ["fixed","last"]) {
    const {m,act,admin,finish,view,participate} = game({credit:1,ante:1,ending});
    participate();
    for(const [i,p] of m.order.entries()) act(p.id,"estimate",{value:i ? 1234567 : m.question.answer});
    assert.equal(m.phase,"reveal");
    finish();
    const version=m.version;
    admin("solution",{version:version-1});
    assert.deepEqual(view().seats.map(s=>s.balance),[4,0,0,0]);
    admin("next"); assert.equal(m.phase,"end");
    admin("restart"); assert.equal(m.phase,"intro");
  }
});

test("Quizpoker private creation, author rotation, no author ante and repeat batch without resetting scores", () => {
  const {m,view,act,admin,estimates,finish} = game({source:"own",perAuthor:2,ante:1});
  const first = m.order[0].id;
  act(first,"draft",{index:1,item:question});
  assert.equal(view(first).draft.list[1].answer,"-0,2");
  assert.equal(view("observer").draft,undefined);
  act(first,"submit",{list:[question,{...question,unit:""}]});
  assert.equal(m.submissions.size,0);
  for (const p of m.order) {
    act(p.id,"submit",{ list:[question,question] });
    assert.ok(!JSON.stringify(view("observer")).includes(question.question));
  }
  admin("deal");
  const order = [m.question,...m.deck].map(q=>q.author);
  assert.equal(order.length,8);
  assert.equal(view(first).draft,undefined);
  assert.ok(order.every((id,i)=>!i || id!==order[i-1]));
  for(let n=0;n<8;n++) {
    const id = m.question.author;
    assert.equal(view(id).question.answer,"-0.2");
    assert.equal(view(id).question.privateHints.length,3);
    assert.equal(view("observer").question,null);
    assert.equal(view(id).pot,0);
    assert.ok(!m.hand.seat(id));
    estimates();
    assert.equal(view(id).pot,3);
    finish(); admin("next");
  }
  assert.equal(m.phase,"exhausted");
  const before = view().seats;
  admin("more");
  assert.equal(m.phase,"writing");
  assert.deepEqual(view().seats,before);
  assert.equal(view().authors.length,4);
});

test("Quizpoker prefers eliminated authors when two funded seats remain and switches to preset if necessary", () => {
  const {m,admin,view,act,participate,finish}=game({source:"own",credit:5,ante:5,perAuthor:1},2);
  for(const p of m.order) act(p.id,"submit",{list:[question]});
  admin("deal"); participate();
  const [a,b]=m.hand.rows;
  act(a.id,"estimate",{value:"-0.2"}); act(b.id,"estimate",{value:5});
  finish(); admin("next");
  assert.equal(m.question.author,b.id);
  assert.equal(view(b.id).moderator,true);
  assert.equal(view(b.id).seats.find(p=>p.id===b.id).balance,0);
  participate();
  for (const p of m.hand.rows) act(p.id,"estimate",{value:"-0.2"});
  finish(); admin("next");
  assert.equal(m.phase,"fallback");
  admin("preset");
  assert.equal(m.phase,"prepare");
  assert.ok(!m.question.author);
});

test("Quizpoker disconnections preserve all-in claims and allow controlled continuation after expiry", () => {
  const {m,view,admin,act,estimates,people}=game({participate:false});
  estimates();
  const first=m.hand.turn;
  act(first,"bet",{target:m.hand.seat(first).balance});
  const second=m.hand.turn;
  m.setPresence({playerIds:people.map(p=>p.id).filter(id=>id!==second),hostConnected:true});
  assert.equal(view().missing,undefined);
  m.updatePlayers(people.filter(p=>![first,second].includes(p.id)));
  assert.equal(view().missing.id,second);
  admin("skip",{missing:second});
  act(m.hand.turn,"call");
  assert.equal(m.phase,"reveal");
  assert.ok(!m.hand.seat(first).folded);
  m.setPresence({playerIds:m.players.map(p=>p.id),hostConnected:false});
  m.expireHost();
  const leader=m.leader();
  assert.equal(view(leader).question.answer,undefined);
  act(leader,"reveal");
  assert.equal(m.shown.size,1);
});

test("Quizpoker expired quizmaster can be replaced without exposing answers, even to a playing admin", () => {
  const {m,act,admin,view,people,estimates,finish}=game({source:"own",perAuthor:1});
  for (const p of m.order) act(p.id,"submit",{list:[question]});
  admin("deal");
  if(m.question.author===m.host.id) { estimates(); finish(); admin("next"); }
  const id=m.question.author;
  m.updatePlayers(people.filter(p=>p.id!==id));
  m.setPresence({playerIds:m.players.map(p=>p.id),hostConnected:true});
  assert.equal(view().moderator,true);
  assert.equal(view().question,null);
  assert.equal(m.acceptsIdentity(id,"wrong"),false);
  admin("publish");
  assert.deepEqual(view().question.hints,[]);
  assert.equal(view().question.answer,undefined);
  assert.equal(view().question.privateHints,undefined);
});

test("Quizpoker uses every preset once before recycling and rejects previous sessions", () => {
  const {m,admin,view,estimates,finish}=game({count:bank.length+1,ante:0});
  const seen=new Set(),sessionId=m.sessionId;
  for(let i=0;i<bank.length;i++) {
    seen.add(m.question.id);
    estimates(); finish(); admin("next");
  }
  assert.equal(seen.size,bank.length);
  admin("stop"); admin("restart");
  admin("start",{sessionId,config:view().config});
  assert.equal(m.phase,"intro");
});
