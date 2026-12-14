const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });
app.use(express.static("public"));

const rooms = new Map();
const places = ["Woods","Central supply area","Rocky shelter","Water source","Open fields"];
const outcomes = {
 "Woods":[["You found a quiet hiding place among the trees.",10],["You found useful supplies beneath the trees.",15],["A sudden rain shower slowed you down.",-10]],
 "Central supply area":[["You discovered a useful supply pack.",15],["The supply area was already empty.",0],["You safely searched and found a small item.",5]],
 "Rocky shelter":[["You found an excellent sheltered spot.",10],["You rested and recovered energy.",15],["You spent time finding a suitable place.",-5]],
 "Water source":[["You found a clean water source.",15],["You had to search a little longer.",-5],["You found a safe place to rest.",10]],
 "Open fields":[["You discovered a new route.",10],["You found some supplies.",15],["Difficult terrain slowed you down.",-10]]
};
const cleanName = n => String(n || "").trim().slice(0,20);
function publicRoom(r) {
 return {code:r.code,hostId:r.hostId,status:r.status,round:r.round,currentTurn:r.currentTurn,turnState:r.turnState,
  settings:r.settings,players:[...r.players.values()].map(p=>({id:p.id,name:p.name,height:p.height,weight:p.weight,alive:p.alive,energy:p.energy,supplies:p.supplies,points:p.points,location:p.location,connected:p.connected,result:p.result})),
  encounters:[...r.encounters.values()].map(e=>({id:e.id,players:e.players,location:e.location,choices:e.choices})),history:r.history.slice(-30),winnerName:r.winnerName};
}
function broadcast(r){io.to(r.code).emit("partyState",publicRoom(r))}
function error(socket,m){socket.emit("errorMessage",m)}
function getRoom(socket){const code=socket.data.code;return code&&rooms.get(code)}
function nextTurn(r){
 if(r.status!=="game")return;
 const living=[...r.players.values()].filter(p=>p.alive);
 if(living.length<=1){r.status="finished";r.winnerName=living[0]?.name||"No winner this time!";broadcast(r);return}
 const order=r.order.filter(id=>r.players.get(id)?.alive);
 if(r.turnIndex>=order.length){r.round++;r.turnIndex=0;for(const p of r.players.values())p.result=null}
 if(!order.length)return;
 r.currentTurn=order[r.turnIndex];r.turnState="choosing";
 broadcast(r);
}
function finishTurn(r){r.turnIndex++;nextTurn(r)}
function removeDisconnectedRoomPlayer(r,p){p.connected=false}
function validProfile(data){const name=cleanName(data.name);const h=data.height===""||data.height==null?null:Number(data.height);const w=data.weight===""||data.weight==null?null:Number(data.weight);return name&&(!h||(Number.isFinite(h)&&h>=1&&h<=250))&&(!w||(Number.isFinite(w)&&w>=1&&w<=300))?{name,height:h,weight:w}:null}
function attach(socket,r,p){socket.join(r.code);socket.data.code=r.code;socket.data.playerId=p.id;socket.emit("reconnectInfo",{code:r.code,playerId:p.id,isHost:p.id===r.hostId});broadcast(r)}
function code(){let c;do{c=String(1000+crypto.randomInt(9000))}while(rooms.has(c));return c}
function applyOutcome(r,p,place){
 const arr=outcomes[place];let [message,delta]=arr[crypto.randomInt(arr.length)];
 if(place==="Central supply area"&&!r.settings.loot){message="The supply area is empty. You move on safely.";delta=0}
 if(place==="Central supply area"&&r.settings.loot&&delta>0)p.supplies++;
 if(r.settings.weather&&Math.random()<.07){message="A sudden weather event forces you to find shelter. You lose energy.";delta=-15}
 p.energy=Math.max(0,Math.min(100,p.energy+delta));p.points+=Math.max(0,delta);p.location=place;p.lastRound=r.round;
 if(p.energy<=0){p.alive=false;message="You ran out of energy and have been eliminated from the game."}
 p.result={title:message,detail:`Energy change: ${delta>0?"+":""}${delta}. Current energy: ${p.energy}${p.alive?"":" · Eliminated."}`};
 r.history.push(`${p.name}: ${message}`);
}
function resolveEncounter(r,e){
 const [aId,bId]=e.players,a=r.players.get(aId),b=r.players.get(bId);
 if(!a||!b)return;
 const ca=e.choices[aId],cb=e.choices[bId];
 const choices=[ca,cb];let message;
 if(choices.includes("fight")){
  // Abstract fictional contest: randomness dominates; profile values have only a tiny influence.
  const score=p=>{const profile=Math.max(-8,Math.min(8,((p.height||170)-170)*.08+((p.weight||70)-70)*.06));return Math.random()*100+profile+Math.random()*20};
  const winner=score(a)>=score(b)?a:b,loser=winner===a?b:a;
  winner.points+=20;winner.energy=Math.max(0,winner.energy-10);loser.energy=Math.max(0,loser.energy-25);loser.alive=false;
  message=`${a.name} and ${b.name} entered a fictional arena contest. ${winner.name} won; ${loser.name} is out.`;
  a.result={title:message,detail:"Contest complete. "+(winner===a?"You won and gained 20 points.":"You were eliminated.")};
  b.result={title:message,detail:"Contest complete. "+(winner===b?"You won and gained 20 points.":"You were eliminated.")};
 } else if(ca==="run"||cb==="run"){
  const runner=ca==="run"?a:b,other=runner===a?b:a;
  if(Math.random()<.7){runner.energy=Math.max(0,runner.energy-5);message=`${runner.name} successfully escaped from ${other.name}.`}
  else{runner.energy=Math.max(0,runner.energy-20);message=`${runner.name} struggled to get away, but both players eventually separated.`}
  a.result={title:message,detail:"The encounter has ended. Your energy: "+a.energy};
  b.result={title:message,detail:"The encounter has ended. Your energy: "+b.energy};
 } else {
  if(ca==="peace"&&cb==="peace"){a.points+=5;b.points+=5;message=`${a.name} and ${b.name} agreed to avoid a confrontation and went their separate ways.`}
  else{message=`${a.name} and ${b.name} moved away from each other without a contest.`}
  a.result={title:message,detail:"You have left the encounter."};b.result={title:message,detail:"You have left the encounter."};
 }
 a.location="Moved away";b.location="Moved away";a.lastRound=r.round;b.lastRound=r.round;
 if(a.energy<=0)a.alive=false;if(b.energy<=0)b.alive=false;
 r.history.push(message);r.encounters.delete(e.id);
 // Complete the active turn if this encounter was created by the current player.
 if(r.currentTurn===aId||r.currentTurn===bId){r.turnState="between";finishTurn(r)}else broadcast(r);
}

io.on("connection",socket=>{
 socket.on("createParty",data=>{
  const profile=validProfile(data);if(!profile)return error(socket,"Enter a valid player name and measurements.");
  const c=code(),id=crypto.randomUUID();
  const r={code:c,hostId:id,status:"lobby",round:1,turnIndex:0,currentTurn:null,turnState:"waiting",order:[],players:new Map(),encounters:new Map(),history:[],settings:{weather:true,loot:true},winnerName:null};
  const p={id,...profile,alive:true,energy:100,supplies:0,points:0,location:"Not explored",connected:true,result:null,lastRound:0};
  r.players.set(id,p);rooms.set(c,r);socket.emit("partyCreated",{code:c,playerId:id});attach(socket,r,p);
 });
 socket.on("joinParty",data=>{
  const c=String(data.code||"").trim(),r=rooms.get(c),profile=validProfile(data);
  if(!/^\d{4}$/.test(c)||!r)return error(socket,"That party code wasn't found. Check the code and try again.");
  if(!profile)return error(socket,"Enter a valid player name and measurements.");
  if(r.status!=="lobby")return error(socket,"This game has already started.");
  if(r.players.size>=24)return error(socket,"This party is full (24 players maximum).");
  if([...r.players.values()].some(p=>p.name.toLowerCase()===profile.name.toLowerCase()))return error(socket,"That name is already being used in this party.");
  const id=crypto.randomUUID(),p={id,...profile,alive:true,energy:100,supplies:0,points:0,location:"Not explored",connected:true,result:null,lastRound:0};
  r.players.set(id,p);socket.emit("partyJoined",{code:c,playerId:id});attach(socket,r,p);
 });
 socket.on("startGame",()=>{
  const r=getRoom(socket);if(!r||socket.data.playerId!==r.hostId)return;
  if(r.players.size<2)return socket.emit("gameError","At least two players are needed.");
  r.status="game";r.order=[...r.players.keys()];r.round=1;r.turnIndex=0;r.history.push("The arena game has begun!");nextTurn(r);
 });
 socket.on("chooseLocation",({place}={})=>{
  const r=getRoom(socket),p=r?.players.get(socket.data.playerId);
  if(!r||r.status!=="game"||!p||!p.alive||r.currentTurn!==p.id||r.turnState!=="choosing"||!places.includes(place))return;
  const other=[...r.players.values()].find(x=>x.id!==p.id&&x.alive&&x.location===place&&x.lastRound===r.round&&x.location!=="Not explored");
  if(other){
   const id=crypto.randomUUID();r.encounters.set(id,{id,players:[p.id,other.id],location:place,choices:{}});
   p.location=place;p.lastRound=r.round;other.location=place;r.turnState="encounter";
   r.history.push(`${p.name} encountered ${other.name} at ${place}. Both players must choose on their own screens.`);
   broadcast(r);return;
  }
  applyOutcome(r,p,place);finishTurn(r);
 });
 socket.on("encounterChoice",({action}={})=>{
  const r=getRoom(socket),id=socket.data.playerId;if(!r||r.status!=="game"||!["fight","run","peace"].includes(action))return;
  const e=[...r.encounters.values()].find(x=>x.players.includes(id));if(!e||e.choices[id])return;
  e.choices[id]=action;const p=r.players.get(id);if(p)p.result={title:"Choice submitted",detail:"Waiting for the other player to choose."};
  if(e.players.every(pid=>e.choices[pid]))resolveEncounter(r,e);else broadcast(r);
 });
 socket.on("updateSettings",settings=>{
  const r=getRoom(socket);if(!r||socket.data.playerId!==r.hostId||r.status!=="game")return;
  r.settings={weather:!!settings.weather,loot:!!settings.loot};broadcast(r);
 });
 socket.on("endGame",()=>{const r=getRoom(socket);if(!r||socket.data.playerId!==r.hostId)return;r.status="finished";r.winnerName="Game ended by the host";broadcast(r)});
 socket.on("leaveParty",()=>{const r=getRoom(socket);if(!r)return;const p=r.players.get(socket.data.playerId);if(p){p.connected=false;if(r.status==="lobby")r.players.delete(p.id);broadcast(r)}socket.leave(r.code);socket.data.code=null;socket.data.playerId=null});
 socket.on("disconnect",()=>{const r=getRoom(socket);if(!r)return;const p=r.players.get(socket.data.playerId);if(p){p.connected=false;broadcast(r)}});
});
const PORT=process.env.PORT||3000;
server.listen(PORT,()=>console.log(`The Arena server is running on port ${PORT}`));
