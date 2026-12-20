// The demo database is isolated from both production and the multiplayer games.
const response=await fetch('http://127.0.0.1:9000/privateConfig/producerEmail.json?ns=demo-dfp-comments-default-rtdb',{
  method:'PUT',headers:{authorization:'Bearer owner','content-type':'application/json'},
  body:JSON.stringify('producer@example.test')
});
if(!response.ok)throw Error('Could not seed the demo producer account.');
